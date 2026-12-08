// 인사 없이 바로 나간 청취자 기록을 검사합니다. (DJ가 켰을 때만, 대시보드 목록에만)
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Store } from '../core.mjs';
import { validateExtras, extraDefaults } from '../extras.mjs';
import { trackJoin, checkLeavers, forgetHitRun, HIT_RUN_GRACE_MS } from '../hit-run.mjs';

const MIN = 60000;
function setup(enabled = true) {
  const store = new Store(); let time = Date.parse('2026-12-08T12:00:00Z'), seq = 0;
  const engine = new Engine(store, { now: () => time, int: a => a });
  store.create('a', 'A');
  store.transaction('a', r => { r.live = true; r.settings.hitRunEnabled = enabled; });
  const join = (id, nickname = id, extra = {}) => engine.trackJoin('a', { id, nickname, ...extra }, time);
  const chat = (id, message = '안녕하세요') => engine.handle('a', { id: 'm' + (++seq), user: { id, nickname: id }, message });
  const poll = ids => engine.listenerSnapshot('a', ids.map(id => ({ id, nickname: id })), time);
  const list = () => (store.load('a').hitRun?.list || []).map(x => x.name);
  return { store, join, chat, poll, list, advance: ms => { time += ms; } };
}

test('기본값은 꺼짐이고, 1~30분만 저장할 수 있습니다', () => {
  assert.equal(extraDefaults().hitRunEnabled, false);
  assert.equal(extraDefaults().hitRunMinutes, 3);
  assert.throws(() => validateExtras({ ...extraDefaults(), hitRunMinutes: 0 }), /1~30분/);
  assert.throws(() => validateExtras({ ...extraDefaults(), hitRunEnabled: 'yes' }), /1~30분/);
});

test('꺼져 있으면 아무것도 기록하지 않습니다', () => {
  const f = setup(false);
  try {
    assert.equal(f.join('u1'), false);
    f.advance(MIN); f.poll([]);
    assert.deepEqual(f.list(), []);
  } finally { f.store.db.close(); }
});

test('입장 후 채팅 없이 정해진 시간 안에 나간 청취자만 기록합니다', () => {
  const f = setup();
  try {
    f.join('quick', '눈팅러'); f.join('greeter', '인사러'); f.join('stayer', '오래있음'); f.join('mgr', '매니저', { isManager: true });
    f.chat('greeter');
    f.advance(5000); f.poll(['greeter', 'stayer']);
    assert.deepEqual(f.list(), [], '입장 20초 안에는 목록에 안 보여도 기다림');
    f.advance(MIN); f.poll(['stayer']);
    assert.deepEqual(f.list(), ['눈팅러'], '채팅한 인사러와 매니저는 제외');
    f.advance(3 * MIN); f.poll(['stayer']);
    f.advance(MIN); f.poll([]);
    assert.deepEqual(f.list(), ['눈팅러'], '3분 넘게 머문 뒤 나가면 기록 안 함');
    f.join('second', '두번째'); f.advance(HIT_RUN_GRACE_MS + 1000); f.poll([]);
    assert.deepEqual(f.list(), ['두번째', '눈팅러'], '최근 기록이 먼저');
    f.join('late', '늦게확인'); f.advance(10 * MIN); f.poll([]);
    assert.deepEqual(f.list(), ['두번째', '눈팅러'], '오래 확인 못 했으면 짧게 머물렀는지 알 수 없어 기록 안 함');
  } finally { f.store.db.close(); }
});

test('목록은 7일·100명까지 보관하고 개인정보 삭제 때 지웁니다', () => {
  const r = { live: true, settings: { hitRunEnabled: true, hitRunMinutes: 3 } };
  for (let i = 0; i < 120; i++) trackJoin(r, { id: 'u' + i, nickname: 'n' + i }, 0);
  checkLeavers(r, [], HIT_RUN_GRACE_MS);
  assert.equal(r.hitRun.list.length, 100);
  forgetHitRun(r, 'u119');
  assert.ok(!r.hitRun.list.some(x => x.id === 'u119'));
  checkLeavers(r, [], 8 * 86400000);
  assert.equal(r.hitRun.list.length, 0, '7일 지난 기록은 지움');
  r.settings.hitRunEnabled = false; trackJoin({ ...r, settings: { hitRunEnabled: true, hitRunMinutes: 3 } }, { id: 'x' }, 0);
  r.hitRun.pending = { x: { name: 'x', joinedAt: 0 } };
  checkLeavers(r, [], 60000);
  assert.deepEqual(r.hitRun.pending, {}, '끄면 기다리던 목록도 비움');
});
