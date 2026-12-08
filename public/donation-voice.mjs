const INTERVAL_MS = 2000;
const MAX_QUEUE = 30;

export class DonationVoicePlayer {
  constructor({read, onStop, onError, onUnlock}) {
    this.read = read;
    this.onStop = onStop;
    this.onError = onError;
    this.onUnlock = onUnlock;
    this.queue = [];
    this.locked = false;
  }

  get enabled() { return !!this.audio; }

  // auto=true: 화면을 열자마자 자동으로 켭니다. 브라우저는 사용자가 화면을 한 번 누르기 전에는 소리를 막으므로,
  // 그때까지는 후원 소식을 받기만 하고(소리 없이 넘김) 첫 클릭·키 입력에 소리를 엽니다.
  async start(room, {auto = false} = {}) {
    const AudioContext = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioContext || !globalThis.speechSynthesis || !globalThis.SpeechSynthesisUtterance) {
      throw Error('이 브라우저에서는 후원 채팅 낭독을 지원하지 않습니다.');
    }
    if (this.enabled) return;
    const audio = this.audio = new AudioContext();
    this.room = room;
    try {
      // 클릭에서 바로 오디오를 재개해야 브라우저 자동재생 제한을 통과합니다.
      const resumed = audio.resume();
      const [, {cursor}] = await Promise.all([auto ? null : resumed, this.read(null, room)]);
      if (auto) void Promise.resolve(resumed).catch(() => {});
      if (this.audio !== audio) return;
      this.cursor = cursor;
      if (auto && audio.state !== 'running') this.waitForGesture(audio);
      else this.tone(audio);
      this.schedule(audio);
    } catch (error) {
      this.stop();
      throw error;
    }
  }

  waitForGesture(audio) {
    this.locked = true;
    const target = globalThis;
    const events = ['pointerdown', 'keydown', 'touchstart'];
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
    this.releaseGesture = () => {
      for (const name of events) target.removeEventListener?.(name, unlock, true);
      this.releaseGesture = null;
    };
    for (const name of events) target.addEventListener?.(name, unlock, true);
  }

  stop() {
    if (!this.enabled) return;
    this.releaseGesture?.();
    this.locked = false;
    clearTimeout(this.timer);
    const audio = this.audio;
    this.audio = null;
    this.queue.length = 0;
    if (this.finishSpeech) {
      this.finishSpeech();
      globalThis.speechSynthesis.cancel();
    }
    void audio.close().catch(() => {});
    this.onStop();
  }

  schedule(audio) {
    this.timer = setTimeout(() => void this.poll(audio), INTERVAL_MS);
  }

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
      if (error.status === 401 || error.status === 409) {
        this.stop();
        return;
      }
    }
    if (audio === this.audio) this.schedule(audio);
  }

  tone(audio) {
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

  speak(text) {
    const speech = globalThis.speechSynthesis;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'ko-KR';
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
      }, 30_000);
      this.finishSpeech = finish;
      utterance.onend = finish;
      utterance.onerror = () => {
        finish();
        this.onError('채팅을 읽지 못했습니다. 브라우저의 음성 설정을 확인해 주세요.');
      };
      try { speech.speak(utterance); } catch { utterance.onerror(); }
    });
  }

  async play(audio) {
    if (this.playing) return;
    this.playing = true;
    try {
      while (this.audio === audio && this.queue.length) {
        const {kind, text} = this.queue.shift();
        if (kind === 'donation') {
          this.tone(audio);
          await new Promise(resolve => setTimeout(resolve, 270));
        }
        if (text && this.audio === audio) await this.speak(text);
      }
    } catch {
      this.onError('후원 알림음을 재생하지 못했습니다.');
    } finally {
      this.playing = false;
      if (this.audio && this.queue.length) void this.play(this.audio);
    }
  }
}
