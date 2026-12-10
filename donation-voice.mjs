// [donation-voice.mjs] 후원(스푼) 직후 청취자 메시지를 "음성 읽어주기(TTS) 확장"이 가져가도록 모아 두는 메모리 큐.
// 주요 export: DonationVoice 클래스 (donation / chat / read / clear / forget / prune).
// 흐름: 후원 이벤트 -> 후원 메시지가 있고 금칙어가 없으면 바로 읽을 문장으로 등록, 없으면 "60초 안에 같은 사람이 채팅하면 그 채팅을 읽는다"는 대기(pending) 등록 -> 확장이 read(room, cursor)로 새 항목만 가져감.
// 연결: server.mjs가 스푼 이벤트(후원·채팅)를 넘기고, 확장은 공개되지 않은 토큰 인증 API로 읽어 갑니다.
// 알아둘 점: 전부 메모리이므로 서버 재시작 시 사라지며(epoch가 바뀌어 옛 커서는 빈 결과), 방당 최대 100건·60초 창으로 제한됩니다.
import {createHash, randomUUID} from 'node:crypto';

// 읽어 줄 최소 후원 스푼 수(그보다 작은 후원은 무시).
// 단위: 스푼(후원 화폐) 개수. 10 미만의 소액 후원은 음성으로 읽지 않습니다(도배·소음 방지).
const MIN_SPOONS = 10;
// 후원 후 채팅을 기다리는 시간이자 항목 보관 시간(60초).
// 이 값은 세 곳에 공통으로 쓰입니다: (1) 후원 후 같은 사람의 채팅을 기다리는 시간, (2) 읽을 항목이 read() 에 노출되는 수명, (3) 중복 이벤트 키(seen)를 기억하는 시간.
// 값을 바꾸면 세 동작이 모두 같이 바뀝니다.
const WINDOW_MS = 60_000;
// 방당 보관할 최대 항목 수(메모리 보호).
// 방 하나가 가질 수 있는 events/pending 의 최대 개수. seen(중복 키 표)은 이것의 2배까지만 보관합니다(mark 참고).
const MAX_EVENTS = 100;
// 문자열만 허용하고 앞뒤 공백 제거 후 300자로 자릅니다.
// 청취자가 쓴 글은 신뢰할 수 없는 입력이므로 문자열이 아니면 빈 문자열로 취급합니다. 300자 제한은 TTS 가 너무 길게 읽는 것을 막기 위한 것입니다.
const clean = value => typeof value === 'string' ? value.trim().slice(0, 300) : '';
// 이벤트 시각(숫자 또는 날짜 문자열)을 ms 숫자로 바꿉니다. 해석 불가면 NaN.
// 스푼 이벤트의 시각 표기는 숫자(ms)일 수도 문자열(ISO 등)일 수도 있어서 둘 다 받습니다. undefined 등은 Date.parse 가 NaN 을 돌려주고, 호출하는 쪽에서 Number.isFinite 로 걸러 냅니다.
const eventTime = value => typeof value === 'number' ? value : Date.parse(value);

// now: 시계(테스트용 교체). epoch는 서버 시작마다 새로 만드는 값으로, 커서가 다른 실행의 것인지 가려내는 데 씁니다. sequence는 전체 항목 일련번호.
// 필드 요약:
//   rooms : Map<방id, {events:[읽을 항목], pending:[채팅 대기], seen:Map<중복키, 본 시각ms>}>
//   events 항목 = {sequence(전체 일련번호), user(청취자 id), payload({kind:'donation'|'chat', text}), at(등록 시각ms)}
//   pending 항목 = {user, at(후원 처리 시각ms), time(후원 이벤트 자체의 시각ms, 알 수 없으면 NaN)}
export class DonationVoice {
  constructor(now = Date.now) {
    this.now = now;
    this.rooms = new Map();
    this.epoch = randomUUID();
    this.sequence = 0;
  }

  // 후원 이벤트 처리. 방송 DJ 본인·잘못된 금액·최소 스푼 미만은 무시하고, id(없으면 내용 해시)로 중복 이벤트를 걸러냅니다. 금칙어가 들어 있는 메시지는 읽지 않고 닉네임만 안내하도록 text를 비웁니다.
  // 처리 순서: (1) 대상 검증 -> (2) 중복 검사(mark) -> (3) 메시지가 있고 금칙어가 없으면 '닉네임님, 메시지'를 바로 등록
  // (4) 그렇지 않으면 닉네임만 읽는 항목(text 가 빈 문자열)을 등록하고, 60초 안에 같은 사람이 채팅하면 그 채팅도 읽도록 pending 에 넣습니다.
  // 주의: text 가 빈 문자열인 'donation' 항목은 의도된 것입니다 - 확장 쪽에서 닉네임 안내 등 기본 문구로 처리하라는 신호입니다(확장 코드 확인 필요).
  // 주의: 금칙어 검사는 trim 하기 전의 원본 data.message 에 대해 합니다(공백 때문에 우회되지 않게 하려면 원본 기준이 더 안전).
  donation(room, {id, data}, bannedWords = []) {
    // 후원한 청취자의 id. 후원 데이터에 user 가 없을 수 있어 옵셔널 체이닝을 씁니다.
    const user = data.user?.id;
    const amount = data.amount;
    // 무시 조건: 사용자 없음 / 방송 DJ 본인(user === room, 방 id 가 DJ id 와 같음) / 금액이 안전한 정수가 아님 / 최소 스푼 미만.
    if (!user || user === room || !Number.isSafeInteger(amount) || amount < MIN_SPOONS) return;

    const now = this.now();
    const state = this.rooms.get(room) ?? {events: [], pending: [], seen: new Map()};
    this.rooms.set(room, state);
    // 중복 키: 스푼 이벤트 id 가 있으면 그것을, 없으면 이벤트 내용 전체의 SHA-256 해시를 씁니다(같은 후원이 두 번 전달돼도 한 번만 읽도록).
    const key = 'donation:' + (id || createHash('sha256').update(JSON.stringify(data)).digest('hex'));
    if (!this.mark(state, key, now)) return;

    // 닉네임은 50자까지만, 비어 있으면 '청취자'로 대체합니다.
    const nickname = clean(data.user.nickname).slice(0, 50) || '청취자';
    const message = clean(data.message);
    // allowed: 읽어도 되는 후원 메시지가 있는가(메시지 비어있지 않음 + 금칙어 없음).
    const allowed = message && !bannedWords.some(word => data.message.includes(word));
    this.enqueue(state, user, {kind: 'donation', text: allowed ? `${nickname}님, ${message}` : ''}, now);
    if (allowed) return;

    // 대기 목록 정리: 60초 지난 것을 버리고, 새 항목이 들어갈 자리를 위해 최대 MAX_EVENTS-1 개만 남깁니다(slice 의 음수 인덱스).
    state.pending = state.pending.filter(entry => now - entry.at < WINDOW_MS).slice(1 - MAX_EVENTS);
    state.pending.push({user, at: now, time: eventTime(data.time)});
  }

  // 후원 뒤 같은 사람의 일반 채팅(명령 "!" 제외)이 오면, 후원보다 이전 시각의 채팅이 아닌 경우에 한해 한 번만 읽을 항목으로 바꿉니다.
  // 매칭 조건: 같은 사용자 id + 60초 이내 + (둘 다 시각을 알 때) 채팅 시각이 후원 시각보다 이르지 않을 것(후원 전에 쓴 채팅은 후원 메시지가 아니므로 제외).
  // '!' 로 시작하는 명령은 읽지 않고, 채팅 id 로 중복 검사를 하며, 한 번 읽으면 pending 에서 제거해 같은 후원으로 두 번 읽지 않게 합니다.
  chat(room, {id, user, message, sentTime}) {
    const state = this.rooms.get(room);
    if (!state?.pending.length) return;
    const text = clean(message);
    if (!text || text.startsWith('!')) return;

    const now = this.now();
    const time = eventTime(sentTime);
    const index = state.pending.findIndex(entry =>
      entry.user === user?.id && now - entry.at < WINDOW_MS &&
      !(Number.isFinite(time) && Number.isFinite(entry.time) && time < entry.time));
    if (index < 0 || !this.mark(state, 'chat:' + id, now)) return;

    state.pending.splice(index, 1);
    const nickname = clean(user.nickname).slice(0, 50) || '청취자';
    this.enqueue(state, user.id, {kind: 'chat', text: `${nickname}님, ${text}`}, now);
  }

  // 같은 키의 이벤트가 60초 안에 다시 오면 false(중복). Map의 삽입 순서를 이용해 오래된 키부터 지워 크기를 제한합니다.
  // 반환값: true = 처음 본(또는 창이 지난) 이벤트라 처리해야 함 / false = 이미 처리함. delete 후 set 하는 이유: Map 의 삽입 순서를 '최근에 본 순서'로 갱신하기 위해서입니다.
  mark(state, key, now) {
    if (state.seen.has(key) && now - state.seen.get(key) < WINDOW_MS) return false;
    state.seen.delete(key);
    state.seen.set(key, now);
    if (state.seen.size > MAX_EVENTS * 2) state.seen.delete(state.seen.keys().next().value);
    return true;
  }

  // 읽을 항목을 큐에 추가합니다(최대 개수 초과 시 가장 오래된 것 삭제).
  // sequence 는 방과 무관하게 전체에서 증가하는 번호라서, read() 의 커서가 방별이 아니라 서버 전체 기준입니다.
  enqueue(state, user, payload, at) {
    state.events.push({sequence: ++this.sequence, user, payload, at});
    if (state.events.length > MAX_EVENTS) state.events.shift();
  }

  // after 커서("epoch:sequence")보다 새로운 항목만 돌려줍니다. 커서가 없거나 다른 실행의 것이면 빈 목록과 새 커서만 줘서, 확장이 재시작 후 옛 항목을 한꺼번에 읽는 일을 막습니다.
  // 반환: {cursor(다음에 넘길 커서), events(payload 배열)}. 60초 지난 항목은 sequence 가 커도 내보내지 않습니다.
  // 커서 형식은 'epoch:sequence' 입니다. epoch 불일치(서버 재시작)·형식 오류·미래 값은 모두 '빈 목록 + 최신 커서'로 처리해 확장이 처음부터 다시 따라오게 합니다.
  read(room, after) {
    const [epoch, raw] = (after || '').split(':');
    const sequence = Number(raw);
    const cursor = `${this.epoch}:${this.sequence}`;
    if (epoch !== this.epoch || !Number.isSafeInteger(sequence) || sequence < 0 || sequence > this.sequence) {
      return {cursor, events: []};
    }
    const now = this.now();
    const events = this.rooms.get(room)?.events ?? [];
    return {cursor, events: events.filter(event => event.sequence > sequence && now - event.at < WINDOW_MS).map(event => event.payload)};
  }

  // 방의 대기·항목을 비웁니다.
  // 방송 종료 등으로 방 상태를 초기화할 때 호출합니다. seen(중복 키)은 남겨 두므로 같은 이벤트가 다시 와도 되살아나지 않습니다.
  clear(room) {
    const state = this.rooms.get(room);
    if (state) {
      state.events = [];
      state.pending = [];
    }
  }

  // 특정 청취자의 항목을 지웁니다(개인정보 삭제 요청 대응).
  forget(room, user) {
    const state = this.rooms.get(room);
    if (!state) return;
    state.events = state.events.filter(event => event.user !== user);
    state.pending = state.pending.filter(entry => entry.user !== user);
  }

  // 만료된 항목·키를 정리하고 빈 방은 Map에서 제거합니다(주기적으로 호출).
  // 호출 주기는 server.mjs 쪽 타이머에 달려 있습니다. 이 메서드를 부르지 않아도 read/chat 이 시각을 비교해 걸러내지만, 메모리(rooms Map)가 계속 커지는 것은 막지 못합니다.
  prune() {
    const now = this.now();
    for (const [room, state] of this.rooms) {
      state.events = state.events.filter(event => now - event.at < WINDOW_MS);
      state.pending = state.pending.filter(entry => now - entry.at < WINDOW_MS);
      for (const [key, at] of state.seen) if (now - at >= WINDOW_MS) state.seen.delete(key);
      if (!state.events.length && !state.pending.length && !state.seen.size) this.rooms.delete(room);
    }
  }
}
