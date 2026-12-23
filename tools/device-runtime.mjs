// Android 등 한 대의 기기에 복원한 기존 방송을 실행한다. server.mjs를 불러오지 않으므로
// HTTP 포트, 로그인, 공개 데모, 신규 OAuth 동의, 외부 AI 서비스가 열리지 않는다.
import {lstatSync} from 'node:fs';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {setTimeout as wait} from 'node:timers/promises';
import {Store, Engine} from '../core.mjs';
import {Spoon, unseal} from '../spoon.mjs';
import {acquireServerLock} from '../server-lock.mjs';

const present = value => typeof value === 'string' && value.trim().length > 0 && !/[\r\n\0]/.test(value);

// 외부에서 넣은 API 주소나 개발 모드를 받아들이지 않는다. 공용 자격 증명은 토큰을
// 갱신할 때만 쓰며, 앱 승인이 여전히 유효한지는 실제 통신 전까지 알 수 없다.
function configuration(settings) {
  const {TOKEN_KEY, SPOON_CLIENT_ID, SPOON_CLIENT_SECRET, SPOON_REGION = 'kr'} = settings ?? {};
  if (!present(TOKEN_KEY) || !/^[a-f0-9]{64}$/i.test(TOKEN_KEY))
    throw Error('기존 서버의 TOKEN_KEY 64자리 설정을 확인하세요.');
  if (!present(SPOON_CLIENT_ID) || !present(SPOON_CLIENT_SECRET))
    throw Error('기존 Spoon 앱의 Client ID와 Secret이 필요합니다.');
  if (!present(SPOON_REGION) || !/^(kr|jp)$/i.test(SPOON_REGION))
    throw Error('Spoon 지역은 kr 또는 jp여야 합니다.');
  return {NODE_ENV: 'production', TOKEN_KEY, SPOON_CLIENT_ID, SPOON_CLIENT_SECRET,
    SPOON_REGION: SPOON_REGION.toLowerCase()};
}

// Store 생성자는 새 DB를 만들고 스키마를 갱신할 수 있다. 먼저 읽기 전용으로 검사해
// 데이터가 없거나 잘못된 키를 받은 경우에는 빈 서버를 만들지 않는다.
function inspect(dataDir, env) {
  const file = join(dataDir, 'studio.sqlite');
  if (!lstatSync(file, {throwIfNoEntry: false})?.isFile())
    throw Error('기존 서버 백업에서 복원한 studio.sqlite가 필요합니다.');
  const db = new DatabaseSync(file, {readOnly: true});
  try {
    const rooms = [];
    const rows = db.prepare("SELECT t.room, t.data FROM tokens t JOIN rooms r ON r.id=t.room WHERE r.id<>'demo' AND r.id NOT GLOB 'preview-*'");
    for (const {room, data} of rows.iterate()) {
      let token;
      try {
        token = unseal(data, env.TOKEN_KEY);
        // 자신의 앱을 연결한 DJ는 공용 앱의 Secret으로 갱신할 수 없다.
        if (token.app === 'own') {
          const row = db.prepare('SELECT data FROM bot_apps WHERE room=?').get(room);
          const app = unseal(row.data, env.TOKEN_KEY);
          if (!present(app.clientId) || !present(app.clientSecret)) throw Error();
        }
      } catch {
        throw Error('저장된 Spoon 연결을 읽지 못했습니다. 원래 TOKEN_KEY와 백업을 확인하세요.');
      }
      if ((token.region || 'kr') !== env.SPOON_REGION)
        throw Error('저장된 Spoon 연결과 설정 지역이 다릅니다.');
      // Spoon.access는 만료 5분 전부터 갱신한다. 첫 접속조차 불가능한 행은 미리 거절한다.
      const useAccess = Date.now() < token.expiresAt - 300000;
      if (!present(useAccess ? token.access_token : token.refresh_token))
        throw Error('사용 가능한 Spoon 인증 정보가 없습니다. 원래 서버에서 다시 동의하세요.');
      rooms.push(room);
    }
    if (!rooms.length) throw Error('기존에 Spoon 연결에 동의한 방송이 없습니다.');
    return {file, rooms};
  } finally {
    db.close();
  }
}

// 설치기가 네트워크나 봇 기동 없이 복원 결과를 검사할 수 있다. 계정 ID는 내보내지 않는다.
export function checkDevice({dataDir, settings}) {
  const env = configuration(settings);
  return {count: inspect(dataDir, env).rooms.length, region: env.SPOON_REGION};
}

// Spoon.tick의 대상도 승인된 방으로 한정한다. 연결을 끊은 DJ나 체험 방의 상태를
// 복원 시점의 live 값만 보고 예약 공지·청취자 조회에 사용하지 않는다.
class DeviceStore extends Store {
  constructor(file, rooms) {
    super(file);
    this.rooms = rooms;
  }
  ids() { return this.rooms; }
}

const labels = {
  starting: '연결 시도', connected: '방송 연결', waiting: '방송 대기', retrying: '재시도',
  reconsent: '재동의 필요', blocked: '봇 차단', replaced: '다른 서버에 연결됨'
};

// 기존 이벤트 처리·토큰 갱신·재시도 로직을 그대로 사용한다. 비동기 연결과 팔로우
// 확인은 별도 작업으로 실행되므로 종료할 때까지 DB를 열어 두도록 추적한다.
class DeviceSpoon extends Spoon {
  pending = new Set();
  closing = false;

  track(task) {
    this.pending.add(task);
    const done = () => this.pending.delete(task);
    task.then(done, done);
    return task;
  }

  loop(room, controller) { return this.track(super.loop(room, controller)); }
  ensureFollow(room) { return this.track(super.ensureFollow(room)); }
  kickOutbox(room) { if (!this.closing) super.kickOutbox(room); }

  async deliverOutbox(room, text, row) {
    // 백업 전에 만들어진 답장은 명령어 처리를 다시 거치지 않는다. 그 안에 남아 있는
    // 해당 방송의 웹 전용 주소도 보내지 않는다. 일반 신청곡 등 다른 대기 메시지는 유지한다.
    const saved = this.store.load(room);
    if ((saved?.chat?.token && text.includes('/chat/' + saved.chat.token)) ||
        (saved?.voiceInboxUrl && text.includes(saved.voiceInboxUrl)) ||
        /플레이어:\s*https?:\/\/[^/\s]+\/player\b/.test(text)) return {kind:'cancelled'};
    return super.deliverOutbox(room, text, row);
  }

  setPhase(room, phase) {
    super.setPhase(room, phase);
    if (!this.closing) this.report();
  }

  summary() {
    const totals = new Map();
    for (const room of this.store.ids()) {
      const label = labels[this.connectionInfo(room)?.phase] || labels.starting;
      totals.set(label, (totals.get(label) || 0) + 1);
    }
    return Array.from(totals, ([label, n]) => label + ' ' + n + '개').join(' · ');
  }

  async shutdown() {
    this.closing = true;
    // disconnect는 동의 자체를 폐기한다. stop으로 수신과 예약 전송만 멈춘다.
    for (const room of [...this.running.keys()]) this.stop(room);
    await Promise.allSettled(this.pending);
    for (const tasks of this.inflight?.values() ?? []) await Promise.allSettled(tasks);
    // flush는 내부에서 비동기로 시작되며 모든 종료 경로에서 locks를 해제한다.
    while (this.outbox.locks.size) await wait(25);
  }
}

export function startDevice({dataDir, settings, onStatus = () => {}}) {
  const env = configuration(settings);
  // 방 하나의 설정이 잘못되어도 다른 방을 먼저 가동하지 않도록 전부 검사한다.
  const {file, rooms} = inspect(dataDir, env);
  const release = acquireServerLock(dataDir);
  let store;
  const close = () => {
    try { store?.db.close(); } finally { release(); }
  };
  let spoon;
  try {
    store = new DeviceStore(file, rooms);
    const engine = new Engine(store, {region: env.SPOON_REGION, identityKey: env.TOKEN_KEY});
    engine.deviceOnly = true;
    spoon = new DeviceSpoon(store, engine, env);
    for (const room of rooms) {
      store.transaction(room, r => {
        r.live = false;
        r.listenerSnapshot = {};
        engine.syncBuffs(r);
      });
    }
  } catch (error) {
    close();
    throw error;
  }

  let last = '';
  function notify(message) {
    if (last === message) return;
    last = message;
    // 표시 장치 오류로 방송 처리가 중단되지 않게 한다. 로그에는 ID·토큰·원문 오류를 담지 않는다.
    try { onStatus(message); } catch {}
  }
  spoon.report = () => notify(spoon.summary());
  spoon.report();
  for (const room of rooms) spoon.start(room);

  // 일반 서버와 같은 5초 주기로 예약된 응답을 처리하고, 정리 작업은 저빈도로 수행한다.
  const timer = setInterval(() => {
    spoon.track(spoon.tick()).catch(() => notify('예약 처리 오류. 다음 주기에 재시도합니다.'));
  }, 5000);
  const cleanup = setInterval(() => spoon.donationVoice.prune(), 60000);
  const maintenance = setInterval(() => {
    try { store.prune(); } catch { notify('저장소 정리 실패. 기기 여유 공간을 확인하세요.'); }
  }, 6 * 3600000);

  let stopping;
  function stop() {
    if (!stopping) {
      clearInterval(timer);
      clearInterval(cleanup);
      clearInterval(maintenance);
      stopping = spoon.shutdown().finally(() => {
        close();
        notify('기기 봇 종료');
      });
    }
    return stopping;
  }
  return {count: rooms.length, status: () => last, stop};
}
