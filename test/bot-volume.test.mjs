// 봇 말수 관리(!봇통계 · !봇상한 · 선택적 발언 차단 · 킵 초기화 임박 알림)를 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Store } from '../core.mjs';
import { Outbox } from '../outbox.mjs';
import { kindOfKey, isOptionalKey, botStats, sentLastHour, capReached, statsText, daysUntilMonthEnd, keepResetWarning } from '../bot-volume.mjs';

const NOW = Date.parse('2026-12-09T03:00:00Z'); // 한국 시간 12월 9일 12:00
function setup() {
  const store = new Store(); let time = NOW, seq = 0;
  const engine = new Engine(store, { now: () => time, int: (a) => a });
  store.create('a', 'A');
  const say = (message, user = 'dj') => { time += 21000; return engine.handle('a', { id: 'm' + (++seq), user: { id: user, nickname: user === 'dj' ? 'DJ' : '하늘' }, message, isDj: user === 'dj' }).text || ''; };
  return { store, engine, say, outbox: new Outbox(store), now: () => time };
}

test('발언 종류와 선택적 발언 구분', () => {
  assert.equal(kindOfKey('chat-opener:123'), 'opener');
  assert.equal(kindOfKey('presence:abc'), 'notice');
  assert.equal(kindOfKey('chat-race:1:2'), 'notice');
  assert.equal(kindOfKey('timer:7'), 'notice');
  assert.equal(kindOfKey('m12'), 'reply');
  assert.equal(isOptionalKey('chat-opener:1'), true);
  assert.equal(isOptionalKey('m12'), false);
  assert.equal(isOptionalKey('battle-end:1'), false, '대결 종료 같은 중요한 안내는 막지 않음');
});

test('통계: 1시간·24시간 개수를 종류별로 센다', () => {
  const f = setup();
  f.outbox.enqueue('a', 'm1', '답이에요', f.now());
  f.outbox.enqueue('a', 'chat-opener:1', '먼저 말해요', f.now());
  f.outbox.enqueue('a', 'presence:1', '환영해요', f.now());
  f.outbox.enqueue('a', 'm-old', '어제 답', f.now() - 5 * 3600000);        // 24시간 안, 1시간 밖
  const st = botStats(f.store.db, 'a', f.now());
  assert.deepEqual(st.hour, { total: 3, reply: 1, opener: 1, notice: 1 });
  assert.equal(st.day.total, 4);
  assert.match(statsText(st, 0), /최근 1시간 3개\(답변 1·먼저 말 걸기 1·안내 1\) · 24시간 4개 · 시간당 상한 없음/);
  assert.match(statsText(st, 20), /시간당 상한 20개/);
  f.store.db.close();
});

test('상한이 차면 선택적 발언만 멈추고 명령어 답변은 계속 나간다', () => {
  const f = setup();
  f.store.transaction('a', r => { r.botCap = 3; });
  for (let i = 0; i < 3; i++) f.outbox.enqueue('a', 'm' + i, '답 ' + i, f.now());
  assert.equal(sentLastHour(f.store.db, 'a', f.now()), 3);
  assert.equal(capReached(f.store.db, f.store.load('a'), f.now()), true);
  f.outbox.enqueue('a', 'chat-opener:9', '먼저 말 걸기', f.now());
  f.outbox.enqueue('a', 'presence:9', '입장 환영', f.now());
  f.outbox.enqueue('a', 'm-cmd', '명령어 답변', f.now());
  f.outbox.enqueue('a', 'battle-end:1', '대결 종료 안내', f.now());
  const keys = f.store.db.prepare('SELECT event_key FROM outbox WHERE room=?').all('a').map(x => x.event_key);
  assert.ok(!keys.includes('chat-opener:9') && !keys.includes('presence:9'), '선택적 발언은 쌓지 않음');
  assert.ok(keys.includes('m-cmd') && keys.includes('battle-end:1'), '명령어 답변·중요 안내는 그대로');
  f.store.transaction('a', r => { r.botCap = 0; });                                // 상한 끄면 다시 나감
  f.outbox.enqueue('a', 'chat-opener:10', '다시 먼저 말 걸기', f.now());
  assert.ok(f.store.db.prepare('SELECT 1 FROM outbox WHERE room=? AND event_key=?').get('a', 'chat-opener:10'));
  f.store.db.close();
});

test('채팅 명령: !봇상한 설정·상태·끄기·범위 오류, !봇통계, DJ 전용', () => {
  const f = setup();
  assert.match(f.say('!봇상한'), /상한이 없어요/);
  assert.match(f.say('!봇상한 20'), /시간당 20개로 정했어요/);
  assert.equal(f.store.load('a').botCap, 20);
  assert.match(f.say('!봇상한 상태'), /시간당 20개/);
  assert.match(f.say('!봇상한 2'), /사용법.*5~500/);
  assert.match(f.say('!봇상한 9999'), /사용법/);
  assert.match(f.say('!봇통계'), /📊 봇 발언.*시간당 상한 20개/);
  assert.match(f.say('!봇상한 끄기'), /껐어요/);
  assert.equal(f.store.load('a').botCap, 0);
  assert.match(f.say('!봇상한 20', 'u1'), /DJ 전용/);
  assert.match(f.say('!봇통계', 'u1'), /DJ 전용/);
  assert.match(f.say('!도움말 DJ', 'u2'), /!봇상한/);
  f.store.db.close();
});

test('킵 초기화 임박 알림: 말일 3일 전부터만 경고', () => {
  const kst = (m, d) => Date.parse(`2026-${m}-${d}T03:00:00Z`);      // 한국 시간 12시
  assert.equal(daysUntilMonthEnd(kst('12', '31')), 0);
  assert.equal(daysUntilMonthEnd(kst('12', '29')), 2);
  assert.equal(daysUntilMonthEnd(kst('02', '28')), 0);                 // 2026년 2월은 28일까지
  assert.equal(keepResetWarning(kst('12', '09')), '');
  assert.equal(keepResetWarning(kst('12', '27')), '');                 // 4일 전
  assert.match(keepResetWarning(kst('12', '28')), /3일 뒤/);
  assert.match(keepResetWarning(kst('12', '31')), /오늘 밤 12시/);
});

test('!킵: 말일이 가까우면 초기화 경고가 맨 앞에 붙는다', () => {
  const store = new Store(); let time = Date.parse('2026-12-30T03:00:00Z'), seq = 0;
  const engine = new Engine(store, { now: () => time, int: (a) => a });
  store.create('a', 'A');
  const say = (message, user = 'u1') => { time += 21000; return engine.handle('a', { id: 'k' + (++seq), user: { id: user, nickname: '하늘' }, message, isDj: false }).text || ''; };
  say('!출석');
  assert.match(say('!킵'), /⏰ 1일 뒤 말일 밤 12시에 킵이 모두 초기화돼요/);
  store.db.close();
});
