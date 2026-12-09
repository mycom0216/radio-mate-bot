// 요금제(플랜): 기본은 잠금 꺼짐, PLANS_ENFORCED=1 이면 프로 전용 기능이 잠기고, 부여·만료·운영자 API를 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Store } from '../core.mjs';
import { enforced, planOf, hasFeature, grantPlan, planSummary, planText, lockedText, PRO_FEATURES, MAX_PLAN_DAYS } from '../plans.mjs';

const NOW = Date.parse('2026-12-09T03:00:00Z');
function setup() {
  const store = new Store(); let time = NOW, seq = 0;
  const engine = new Engine(store, { now: () => time, int: (a) => a });
  store.create('a', 'A');
  const say = (message, user = 'dj') => { time += 21000; return engine.handle('a', { id: 'p' + (++seq), user: { id: user, nickname: user === 'dj' ? 'DJ' : '하늘' }, message, isDj: user === 'dj' }).text; };
  return { store, say, now: () => time };
}
const withEnforced = (fn) => { const old = process.env.PLANS_ENFORCED; process.env.PLANS_ENFORCED = '1'; try { return fn(); } finally { if (old === undefined) delete process.env.PLANS_ENFORCED; else process.env.PLANS_ENFORCED = old; } };

test('기본은 잠금 꺼짐: 모든 방이 모든 기능을 쓴다', () => {
  assert.equal(enforced(), false);
  assert.equal(hasFeature({}, 'usage', NOW), true);
  assert.match(planText({}, NOW), /지금은 모든 기능을 무료로/);
  assert.equal(planSummary({}, NOW).features.every(f => !f.locked), true);
});

test('잠금 켜짐: 무료는 막히고 프로는 열리며 만료되면 다시 막힌다', () => withEnforced(() => {
  const r = {};
  assert.equal(hasFeature(r, 'undo', NOW), false);
  assert.match(lockedText('undo'), /프로 플랜 기능/);
  assert.deepEqual(grantPlan(r, 'pro', 30, NOW), { plan: 'pro', until: NOW + 30 * 86400000 });
  assert.equal(hasFeature(r, 'undo', NOW + 86400000), true);
  assert.equal(planOf(r, NOW + 31 * 86400000), 'free', '만료 후 무료');
  assert.equal(hasFeature(r, 'undo', NOW + 31 * 86400000), false);
  grantPlan(r, 'pro', 10, NOW + 10 * 86400000);                 // 아직 20일 남은 상태에서 10일 연장 → 만료일에서 이어짐
  assert.equal(r.planUntil, NOW + 40 * 86400000);
  grantPlan(r, 'pro', null, NOW);
  assert.equal(r.planUntil, 0);
  assert.equal(planOf(r, NOW + 9999 * 86400000), 'pro', '무기한');
  grantPlan(r, 'free', null, NOW);
  assert.equal(planOf(r, NOW), 'free');
  assert.throws(() => grantPlan(r, 'gold', 1, NOW), /free 또는 pro/);
  assert.throws(() => grantPlan(r, 'pro', MAX_PLAN_DAYS + 1, NOW), /기간은/);
  assert.throws(() => grantPlan(r, 'pro', 1.5, NOW), /기간은/);
  assert.throws(() => hasFeature(r, '없는기능', NOW), /알 수 없는/);
  assert.match(planText(r, NOW), /무료.*운영자에게 문의/);
}));

test('채팅: 잠금 켜짐이면 프로 명령이 막히고 무료 명령은 그대로, 프로를 주면 열린다', () => withEnforced(() => {
  const f = setup();
  assert.match(f.say('!플랜'), /현재 플랜: 무료/);
  assert.match(f.say('!플랜', 'u1'), /DJ 전용/);
  assert.match(f.say('!사용현황'), /🔒.*명령어 사용 현황/);
  assert.match(f.say('!신규안내 켜기'), /🔒.*신규 청취자 안내/);
  assert.match(f.say('!신규안내'), /꺼져 있어요/, '상태 조회는 무료');
  assert.match(f.say('!봇상한 추천'), /🔒.*상한 추천/);
  assert.match(f.say('!봇상한 20'), /20개로 정했어요/, '숫자로 상한 정하기는 무료');
  f.say('!빠른설정');
  assert.match(f.say('!설정이력'), /빠른 설정 직전/, '이력 보기는 무료');
  assert.match(f.say('!설정되돌리기'), /🔒.*설정 되돌리기/);
  f.store.transaction('a', r => { grantPlan(r, 'pro', 30, f.now()); });
  assert.match(f.say('!플랜'), /현재 플랜: 프로 \(2027-01-0\d까지\)/);
  assert.match(f.say('!사용현황'), /명령어|아직 기록/);
  assert.match(f.say('!신규안내 켜기'), /켜져 있어요/);
  assert.match(f.say('!설정되돌리기'), /시점으로 되돌리면/);
  f.store.db.close();
}));

test('프로 기능 키는 4개이고 이름이 비어 있지 않다', () => {
  assert.deepEqual(Object.keys(PRO_FEATURES).sort(), ['capAdvice', 'newcomer', 'undo', 'usage']);
  assert.ok(Object.values(PRO_FEATURES).every(Boolean));
});
