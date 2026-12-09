// [donation-voice.mjs] 후원(스푼) 직후 청취자 메시지를 "음성 읽어주기(TTS) 확장"이 가져가도록 모아 두는 메모리 큐.
// 주요 export: DonationVoice 클래스 (donation / chat / read / clear / forget / prune).
// 흐름: 후원 이벤트 -> 후원 메시지가 있고 금칙어가 없으면 바로 읽을 문장으로 등록, 없으면 "60초 안에 같은 사람이 채팅하면 그 채팅을 읽는다"는 대기(pending) 등록 -> 확장이 read(room, cursor)로 새 항목만 가져감.
// 연결: server.mjs가 스푼 이벤트(후원·채팅)를 넘기고, 확장은 공개되지 않은 토큰 인증 API로 읽어 갑니다.
// 알아둘 점: 전부 메모리이므로 서버 재시작 시 사라지며(epoch가 바뀌어 옛 커서는 빈 결과), 방당 최대 100건·60초 창으로 제한됩니다.
import {createHash, randomUUID} from 'node:crypto';

// 읽어 줄 최소 후원 스푼 수(그보다 작은 후원은 무시).
const MIN_SPOONS = 10;
// 후원 후 채팅을 기다리는 시간이자 항목 보관 시간(60초).
const WINDOW_MS = 60_000;
// 방당 보관할 최대 항목 수(메모리 보호).
const MAX_EVENTS = 100;
// 문자열만 허용하고 앞뒤 공백 제거 후 300자로 자릅니다.
const clean = value => typeof value === 'string' ? value.trim().slice(0, 300) : '';
// 이벤트 시각(숫자 또는 날짜 문자열)을 ms 숫자로 바꿉니다. 해석 불가면 NaN.
const eventTime = value => typeof value === 'number' ? value : Date.parse(value);

// now: 시계(테스트용 교체). epoch는 서버 시작마다 새로 만드는 값으로, 커서가 다른 실행의 것인지 가려내는 데 씁니다. sequence는 전체 항목 일련번호.
export class DonationVoice {
  constructor(now = Date.now) {
    this.now = now;
    this.rooms = new Map();
    this.epoch = randomUUID();
    this.sequence = 0;
  }

  // 후원 이벤트 처리. 방송 DJ 본인·잘못된 금액·최소 스푼 미만은 무시하고, id(없으면 내용 해시)로 중복 이벤트를 걸러냅니다. 금칙어가 들어 있는 메시지는 읽지 않고 닉네임만 안내하도록 text를 비웁니다.
  donation(room, {id, data}, bannedWords = []) {
    const user = data.user?.id;
    const amount = data.amount;
    if (!user || user === room || !Number.isSafeInteger(amount) || amount < MIN_SPOONS) return;

    const now = this.now();
    const state = this.rooms.get(room) ?? {events: [], pending: [], seen: new Map()};
    this.rooms.set(room, state);
    const key = 'donation:' + (id || createHash('sha256').update(JSON.stringify(data)).digest('hex'));
    if (!this.mark(state, key, now)) return;

    const nickname = clean(data.user.nickname).slice(0, 50) || '청취자';
    const message = clean(data.message);
    const allowed = message && !bannedWords.some(word => data.message.includes(word));
    this.enqueue(state, user, {kind: 'donation', text: allowed ? `${nickname}님, ${message}` : ''}, now);
    if (allowed) return;

    state.pending = state.pending.filter(entry => now - entry.at < WINDOW_MS).slice(1 - MAX_EVENTS);
    state.pending.push({user, at: now, time: eventTime(data.time)});
  }

  // 후원 뒤 같은 사람의 일반 채팅(명령 "!" 제외)이 오면, 후원보다 이전 시각의 채팅이 아닌 경우에 한해 한 번만 읽을 항목으로 바꿉니다.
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
  mark(state, key, now) {
    if (state.seen.has(key) && now - state.seen.get(key) < WINDOW_MS) return false;
    state.seen.delete(key);
    state.seen.set(key, now);
    if (state.seen.size > MAX_EVENTS * 2) state.seen.delete(state.seen.keys().next().value);
    return true;
  }

  // 읽을 항목을 큐에 추가합니다(최대 개수 초과 시 가장 오래된 것 삭제).
  enqueue(state, user, payload, at) {
    state.events.push({sequence: ++this.sequence, user, payload, at});
    if (state.events.length > MAX_EVENTS) state.events.shift();
  }

  // after 커서("epoch:sequence")보다 새로운 항목만 돌려줍니다. 커서가 없거나 다른 실행의 것이면 빈 목록과 새 커서만 줘서, 확장이 재시작 후 옛 항목을 한꺼번에 읽는 일을 막습니다.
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
