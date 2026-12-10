// public/donation-voice.mjs — 10스푼 이상 후원 알림음과 채팅 낭독 재생기(DonationVoicePlayer)
// 브라우저의 Web Audio(알림음)와 SpeechSynthesis(낭독)만 사용하며, 서버 호출은 생성자로 받은 read 콜백이 합니다(/api/donation-voice).
// 쓰이는 곳: app.js(대시보드 탭 안에서 켜기), voice-alert.mjs(별도 낭독 창). 브라우저는 사용자가 화면을 누르기 전에는 소리를 막으므로 '잠금(locked)' 상태를 따로 다룹니다.
// [유지보수 메모] 소리가 안 날 때 확인 순서: (1) 브라우저 자동재생 잠금(locked 상태, 화면 클릭 필요) (2) 한국어 음성 설치 여부(speak 의 getVoices)
// (3) /api/donation-voice 응답(401/409 이면 poll 이 조용히 stop() 합니다). 상태 흐름: start -> (잠금이면 waitForGesture) -> schedule -> poll -> play -> speak/tone.
// Node 에서는 동작하지 않습니다(AudioContext/speechSynthesis 는 브라우저 전용). 단위 테스트는 globalThis 에 가짜 객체를 주입해야 합니다.
// 
// 후원 소식을 서버에 물어보는 간격(2초).
const INTERVAL_MS = 2000;
// 읽기 대기열 최대 길이. 소리 재생이 밀릴 때 오래된 후원이 끝없이 쌓이는 것을 막습니다.
const MAX_QUEUE = 30;

// 후원 알림음+채팅 낭독 재생기. read(after,roomId) 콜백으로 새 이벤트를 받아 대기열에 쌓고 하나씩 소리/음성(SpeechSynthesis)으로 재생합니다.
// 생성 인자: read(서버 조회), onStop(멈췄을 때), onError(오류 알림), onUnlock(브라우저 소리 잠금이 풀렸을 때)
export class DonationVoicePlayer {
  // 필드: queue=재생 대기 이벤트 [{kind,text}], locked=브라우저 소리 잠금 중 여부, audio=Web Audio 컨텍스트(없으면 꺼진 상태),
  //       cursor=서버에서 마지막으로 받은 위치, room=방 식별자, timer=다음 조회 타이머, playing=재생 루프 실행 중 플래그,
  //       finishSpeech=진행 중인 낭독을 강제로 끝내는 함수, releaseGesture=잠금 해제용 이벤트 리스너 제거 함수.
  constructor({read, onStop, onError, onUnlock}) {
    // 받은 콜백을 객체에 저장해 두었다가 필요할 때 부릅니다(의존성 주입: 이 클래스는 서버·화면을 직접 알지 못합니다. 그래서 테스트하기도 쉽습니다).
    // audio/cursor/room/timer/playing 등은 start() 가 실행될 때 채워지므로 여기서는 queue 와 locked 만 초기화합니다.
    this.read = read;
    this.onStop = onStop;
    this.onError = onError;
    this.onUnlock = onUnlock;
    this.queue = [];
    this.locked = false;
  }

  // 켜져 있는지 여부: AudioContext 가 만들어져 있으면 true (stop() 에서 null 로 돌아갑니다).
  // `get` 은 getter: player.enabled 처럼 괄호 없이 속성처럼 읽습니다. `!!` 는 값을 true/false 로 바꾸는 관용구입니다.
  get enabled() { return !!this.audio; }

  // auto=true: 화면을 열자마자 자동으로 켭니다. 브라우저는 사용자가 화면을 한 번 누르기 전에는 소리를 막으므로,
  // 그때까지는 후원 소식을 받기만 하고(소리 없이 넘김) 첫 클릭·키 입력에 소리를 엽니다.
  // 동작: 지원 여부 검사 -> AudioContext 생성 -> 서버에서 현재 cursor 만 확보(과거 후원은 읽지 않음) -> 알림음/잠금대기 -> 주기 조회 시작.
  // 실패하면 stop() 으로 정리한 뒤 오류를 호출자에게 다시 던집니다. 이미 켜져 있으면 아무 것도 하지 않습니다.
  async start(room, {auto = false} = {}) {
    // globalThis 는 브라우저에서는 window 와 같은 전역 객체입니다. 구형 Safari 는 이름이 webkitAudioContext 라 둘 다 확인합니다.
    // 필요한 기능(소리 생성, 음성 합성, 발화 객체) 중 하나라도 없으면 지원하지 않는 브라우저로 보고 오류를 던집니다.
    const AudioContext = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioContext || !globalThis.speechSynthesis || !globalThis.SpeechSynthesisUtterance) {
      throw Error('이 브라우저에서는 후원 채팅 낭독을 지원하지 않습니다.');
    }
    if (this.enabled) return;
    // 여기서부터 stop() 이 호출되면 this.audio 가 바뀌므로, 아래 await 이후에는 항상 'this.audio !== audio' 로 중간 취소 여부를 확인합니다.
    const audio = this.audio = new AudioContext();
    this.room = room;
    try {
      // 클릭에서 바로 오디오를 재개해야 브라우저 자동재생 제한을 통과합니다.
      const resumed = audio.resume();
      // audio.resume() 과 첫 서버 조회를 동시에 기다립니다. auto 모드에서는 잠금 때문에 resume 이 끝나지 않을 수 있어 기다리지 않습니다.
      // 구조 분해 `[, {cursor}]`: Promise.all 결과 배열의 첫 값은 버리고(쉼표만 둠), 둘째 값 객체에서 cursor 만 꺼냅니다.
      // this.read(null, room) 의 첫 인자 null 은 "이전 위치 없음" 이라는 뜻이라 서버가 현재 위치만 알려 줍니다.
      const [, {cursor}] = await Promise.all([auto ? null : resumed, this.read(null, room)]);
      // auto 모드에서는 resume 결과를 기다리지 않으므로, 나중에 실패해도 '처리되지 않은 Promise 오류'가 뜨지 않게 빈 catch 를 붙여 둡니다.
      if (auto) void Promise.resolve(resumed).catch(() => {});
      // await 중에 사용자가 끄기(stop)를 눌렀다면 여기서 조용히 종료합니다.
      if (this.audio !== audio) return;
      this.cursor = cursor;
      // 자동 시작인데 아직 소리가 막혀 있으면 첫 사용자 동작을 기다리고, 아니면 '켜졌어요' 확인용 알림음을 한 번 울립니다.
      if (auto && audio.state !== 'running') this.waitForGesture(audio);
      else this.tone(audio);
      this.schedule(audio);
    } catch (error) {
      this.stop();
      throw error;
    }
  }

  // 브라우저 자동재생 정책 때문에 막힌 소리를 첫 사용자 동작(클릭/키/터치)에서 풀어 주는 함수. locked=true 로 두고 리스너를 등록합니다.
  // 캡처(true) 단계로 등록해 다른 핸들러가 이벤트를 막아도 받습니다. 풀리면 리스너 제거 + locked=false + 알림음 + onUnlock 호출.
  waitForGesture(audio) {
    this.locked = true;
    const target = globalThis;
    // 사용자 동작으로 인정되는 이벤트: 마우스/펜/터치 누름(pointerdown), 키 입력(keydown), 터치 시작(touchstart).
    const events = ['pointerdown', 'keydown', 'touchstart'];
    // resume() 이 성공했는데도 상태가 suspended 이면 아직 풀리지 않은 것이므로 다음 동작을 계속 기다립니다.
    const unlock = () => {
      if (this.audio !== audio) return this.releaseGesture?.();
      void Promise.resolve(audio.resume()).then(() => {
        if (this.audio !== audio || audio.state === 'suspended') return;
        this.releaseGesture?.();
        this.locked = false;
        this.tone(audio);
        this.onUnlock?.();
      }).catch(() => {});
    };
    // 리스너 제거 함수. removeEventListener 는 등록 때와 '같은 함수·같은 capture 값(true)'을 줘야 제거되므로 unlock 을 변수로 보관합니다.
    this.releaseGesture = () => {
      for (const name of events) target.removeEventListener?.(name, unlock, true);
      this.releaseGesture = null;
    };
    for (const name of events) target.addEventListener?.(name, unlock, true);
  }

  // 끄기: 타이머/리스너/대기열/진행 중 낭독을 모두 정리하고 AudioContext 를 닫은 뒤 onStop 콜백을 부릅니다. 이미 꺼져 있으면 아무 것도 안 합니다.
  // poll 이 401/409(로그인 끊김, 방 불일치)를 받으면 호출자 개입 없이 이 함수로 스스로 멈춥니다.
  stop() {
    if (!this.enabled) return;
    this.releaseGesture?.();
    this.locked = false;
    clearTimeout(this.timer);
    const audio = this.audio;
    this.audio = null;
    this.queue.length = 0;
    // 낭독 중이었다면 speak() 의 Promise 를 먼저 풀어 주고(finishSpeech) 브라우저 음성 큐를 비웁니다. 안 그러면 play() 루프가 멈추지 않을 수 있습니다.
    if (this.finishSpeech) {
      this.finishSpeech();
      globalThis.speechSynthesis.cancel();
    }
    void audio.close().catch(() => {});
    this.onStop();
  }

  // 다음 조회를 INTERVAL_MS 뒤로 예약합니다. setInterval 대신 setTimeout 을 매번 다시 걸어, 응답이 늦어도 요청이 겹치지 않습니다.
  schedule(audio) {
    this.timer = setTimeout(() => void this.poll(audio), INTERVAL_MS);
  }

  // 주기적 조회: 마지막 위치(cursor) 이후 새 이벤트를 받아 대기열에 넣습니다. 소리가 아직 잠겨 있으면 지난 소식을 버립니다.
  async poll(audio) {
    try {
      const {cursor, events} = await this.read(this.cursor, this.room);
      if (audio !== this.audio) return;
      this.cursor = cursor;
      // 아직 화면을 누르지 않아 소리가 막혀 있으면 지난 후원을 쌓아 두지 않고 넘깁니다. (나중에 한꺼번에 읽지 않도록)
      if (this.locked) events.length = 0;
      this.queue.push(...events.slice(0, Math.max(0, MAX_QUEUE - this.queue.length)));
      void this.play(audio);
    } catch (error) {
      if (audio !== this.audio) return;
      // 그 밖의 오류(네트워크 끊김 등)는 알리지 않고 다음 주기에 다시 시도합니다.
      if (error.status === 401 || error.status === 409) {
        this.stop();
        return;
      }
    }
    if (audio === this.audio) this.schedule(audio);
  }

  // 알림음: 660Hz -> 880Hz 두 음을 0.11초 간격으로 울립니다(각 0.15초, 볼륨 최대 0.16). 지수 램프는 0 을 받을 수 없어 0.001 을 바닥값으로 씁니다.
  // 재생이 끝난 노드는 onended 에서 연결을 끊어 메모리를 정리합니다.
  tone(audio) {
    // Web Audio 구조: 발진기(Oscillator, 일정 주파수의 소리 생성) -> 게인(Gain, 볼륨 조절) -> destination(스피커) 로 연결합니다.
    // currentTime 은 오디오 컨텍스트 기준 시간(초)이며 모든 예약 시각은 초 단위입니다.
    // 볼륨 곡선: 0.001 에서 0.018초 만에 0.16 까지 빠르게 올라가고(어택), 0.15초 지점까지 다시 0.001 로 줄어듭니다(클릭 잡음 방지).
    const start = audio.currentTime;
    for (const [frequency, offset] of [[660, 0], [880, 0.11]]) {
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.001, start + offset);
      gain.gain.exponentialRampToValueAtTime(0.16, start + offset + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.001, start + offset + 0.15);
      oscillator.connect(gain);
      gain.connect(audio.destination);
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
      oscillator.start(start + offset);
      oscillator.stop(start + offset + 0.15);
    }
  }

  // 채팅 문장을 한국어 음성으로 읽고 끝나면 resolve 되는 Promise 를 돌려줍니다(절대 reject 하지 않음: 실패는 onError 로만 알림).
  // 기기에 설치된(localService) 한국어 음성이 있으면 우선 사용하고, 없으면 브라우저 기본 음성에 lang=ko-KR 만 지정합니다.
  // 30초 안에 끝나지 않으면(음성 엔진이 멈춘 경우) 강제로 끝내고 취소해 대기열이 막히지 않게 합니다.
  speak(text) {
    const speech = globalThis.speechSynthesis;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'ko-KR';
    // 정규식 /^ko(?:-|$)/i : 대소문자 무시(i)하고 'ko' 로 시작하며 바로 뒤가 '-'(ko-KR 등)이거나 문자열 끝(ko)인 언어 코드만 통과시킵니다. 'kok' 같은 다른 언어는 걸러집니다.
    // 참고: getVoices() 는 브라우저에 따라 처음엔 빈 배열일 수 있어, 그 경우 음성 지정 없이 lang 만으로 읽습니다.
    const voice = speech.getVoices().find(item => item.localService && /^ko(?:-|$)/i.test(item.lang));
    if (voice) utterance.voice = voice;
    return new Promise(resolve => {
      const finish = () => {
        clearTimeout(timeout);
        utterance.onend = utterance.onerror = null;
        this.finishSpeech = null;
        resolve();
      };
      const timeout = setTimeout(() => {
        finish();
        speech.cancel();
        this.onError('낭독 응답 시간이 초과되었습니다.');
      // 30_000 의 밑줄은 숫자 구분 기호일 뿐 값은 30000ms(30초)입니다.
      }, 30_000);
      this.finishSpeech = finish;
      utterance.onend = finish;
      utterance.onerror = () => {
        finish();
        this.onError('채팅을 읽지 못했습니다. 브라우저의 음성 설정을 확인해 주세요.');
      };
      // speak() 자체가 예외를 던지면 onerror 와 같은 경로로 처리합니다.
      try { speech.speak(utterance); } catch { utterance.onerror(); }
    });
  }

  // 대기열 맨 앞 이벤트 하나를 재생합니다(한 번에 하나만).
  async play(audio) {
    if (this.playing) return;
    this.playing = true;
    try {
      while (this.audio === audio && this.queue.length) {
        const {kind, text} = this.queue.shift();
        // 후원 이벤트는 알림음을 먼저 울리고, 소리가 겹치지 않도록 270ms 기다린 뒤 낭독합니다. (kind 가 donation 이 아니면 낭독만)
        if (kind === 'donation') {
          this.tone(audio);
          await new Promise(resolve => setTimeout(resolve, 270));
        }
        if (text && this.audio === audio) await this.speak(text);
      }
    } catch {
      this.onError('후원 알림음을 재생하지 못했습니다.');
    // 재생 중 새 이벤트가 쌓였다면 루프를 다시 돌립니다(play 가 끝나는 순간 도착한 이벤트 누락 방지).
    } finally {
      this.playing = false;
      if (this.audio && this.queue.length) void this.play(this.audio);
    }
  }
}
