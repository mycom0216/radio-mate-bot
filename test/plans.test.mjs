// 요금제(플랜): 기본은 잠금 꺼짐, PLANS_ENFORCED=1 이면 프로 전용 기능이 잠기고, 부여·만료·운영자 API를 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Store } from '../core.mjs';
import { enforced, planOf, hasFeature, grantPlan, planSummary, planText, lockedText, PRO_FEATURES, MAX_PLAN_DAYS, daysLeft, trialBlock, startTrial, TRIAL_DAYS, operatorRows } from '../plans.mjs';
import { parseArgs, grant, listRooms } from '../tools/grant-plan.mjs';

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
  assert.match(planText(r, NOW), /!플랜 체험/, '체험을 안 썼으면 체험 안내');
  r.trialUsed = NOW;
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

test('무료 체험: 한 번만, 7일, 이미 프로면 불가, 잠금 꺼짐이면 불필요', () => {
  const r = {};
  assert.match(trialBlock(r, NOW), /잠금이 없어서/);
  withEnforced(() => {
    assert.equal(trialBlock(r, NOW), '');
    assert.equal(planSummary(r, NOW).canTrial, true);
    assert.match(planText(r, NOW), /!플랜 체험/);
    const g = startTrial(r, NOW);
    assert.equal(g.until, NOW + TRIAL_DAYS * 86400000);
    assert.equal(planOf(r, NOW), 'pro');
    assert.match(trialBlock(r, NOW), /이미 프로/);
    assert.equal(daysLeft(r, NOW), 7);
    assert.match(planText(r, NOW + 2 * 86400000), /⏰ 5일 남았어요/);
    assert.equal(planSummary(r, NOW).daysLeft, 7);
    assert.equal(planOf(r, NOW + 8 * 86400000), 'free');
    assert.match(trialBlock(r, NOW + 8 * 86400000), /한 번만/);
    assert.equal(planSummary(r, NOW + 8 * 86400000).canTrial, false);
    assert.equal(daysLeft({ plan: 'pro', planUntil: 0 }, NOW), null, '무기한은 남은 일수 없음');
    grantPlan(r, 'pro', 30, NOW + 8 * 86400000);                 // 운영자가 부여하면 체험 후에도 가능
    assert.equal(planText(r, NOW + 8 * 86400000).includes('⏰'), false, '30일 남으면 임박 문구 없음');
  });
});

test('채팅 !플랜 체험: 시작 → 프로 기능 열림 → 두 번째는 거절', () => withEnforced(() => {
  const f = setup();
  assert.match(f.say('!플랜'), /!플랜 체험/);
  assert.match(f.say('!플랜 체험', 'u1'), /DJ 전용/);
  assert.match(f.say('!사용현황'), /🔒/);
  assert.match(f.say('!플랜 체험'), /7일 무료 체험을 시작/);
  assert.match(f.say('!사용현황'), /명령어|아직 기록/);
  assert.match(f.say('!플랜 체험'), /이미 프로/);
  f.store.transaction('a', r => { r.plan = 'free'; r.planUntil = 0; });
  assert.match(f.say('!플랜 체험'), /한 번만/);
  f.store.db.close();
}));

test('운영자 도구: 인자 검사와 호출 형식, 토큰은 오류에 노출되지 않음', async () => {
  assert.deepEqual(parseArgs(['https://x.example/', 'r1', 'pro', '30']), { url: 'https://x.example', room: 'r1', plan: 'pro', days: 30 });
  assert.equal(parseArgs(['https://x.example', 'r1', 'pro']).days, null);
  assert.throws(() => parseArgs(['https://x.example', 'r1', 'gold']), /사용법/);
  assert.throws(() => parseArgs(['ftp://x', 'r1', 'pro']), /http/);
  assert.throws(() => parseArgs(['https://x', 'r1', 'pro', '0']), /일수/);
  const token = 'T'.repeat(30);
  let seen;
  const ok = async (url, init) => { seen = { url, init }; return { ok: true, status: 200, json: async () => ({ ok: true, plan: 'pro', until: Date.parse('2027-01-08T00:00:00Z') }) }; };
  assert.match(await grant({ url: 'https://x', room: 'r1', plan: 'pro', days: 30 }, token, ok), /r1: 프로 2027-01-08까지/);
  assert.equal(seen.url, 'https://x/api/operator/plan');
  assert.equal(JSON.parse(seen.init.body).days, 30);
  const bad = async () => ({ ok: false, status: 401, json: async () => ({ error: '인증이 필요합니다.' }) });
  await assert.rejects(() => grant({ url: 'https://x', room: 'r1', plan: 'pro', days: null }, token, bad), (e) => /실패\(401\)/.test(e.message) && !e.message.includes(token));
  await assert.rejects(() => grant({ url: 'https://x', room: 'r1', plan: 'pro' }, 'short', ok), /OPERATOR_TOKEN/);
});

test('운영자 목록: 만료 임박 → 무기한 → 무료 순, 필요한 정보만', () => {
  const day = 86400000;
  const rooms = [
    { id: 'c', name: '무료방', plan: 'free', trialUsed: NOW, secret: 'x' },
    { id: 'b', name: '무기한', plan: 'pro', planUntil: 0 },
    { id: 'a', name: '곧만료', plan: 'pro', planUntil: NOW + 3 * day },
    { id: 'd', name: '만료됨', plan: 'pro', planUntil: NOW - day },
  ];
  const rows = operatorRows(rooms, NOW);
  assert.deepEqual(rows.map(x => x.room), ['a', 'b', 'd', 'c']);
  assert.equal(rows[0].daysLeft, 3);
  assert.equal(rows[2].plan, 'free', '만료된 프로는 무료로 표시');
  assert.equal(rows[3].trialUsed, true);
  assert.deepEqual(Object.keys(rows[0]).sort(), ['daysLeft', 'name', 'plan', 'room', 'trialUsed', 'until']);
});

test('운영자 도구 list: 인자·표시·토큰 비노출', async () => {
  assert.deepEqual(parseArgs(['list', 'https://x.example/']), { list: true, url: 'https://x.example' });
  assert.throws(() => parseArgs(['list']), /list <서버주소>/);
  const token = 'T'.repeat(30);
  let seen;
  const ok = async (url, init) => { seen = { url, init }; return { ok: true, status: 200, json: async () => ({ ok: true, enforced: false, rooms: [{ room: 'r1', name: '하늘', plan: 'pro', until: Date.parse('2027-01-08T00:00:00Z'), daysLeft: 7, trialUsed: false }, { room: 'r2', name: '', plan: 'free', until: 0, daysLeft: null, trialUsed: true }] }) }; };
  const text = await listRooms({ url: 'https://x' }, token, ok);
  assert.equal(seen.url, 'https://x/api/operator/plans');
  assert.match(text, /잠금 꺼짐 · 방 2개/);
  assert.match(text, /r1 · 하늘 · 프로 2027-01-08까지\(7일 남음\)/);
  assert.match(text, /r2 · \(이름 없음\) · 무료 \(체험 사용함\)/);
  assert.ok(!text.includes(token));
  await assert.rejects(() => listRooms({ url: 'https://x' }, 'short', ok), /OPERATOR_TOKEN/);
  await assert.rejects(() => listRooms({ url: 'https://x' }, token, async () => ({ ok: false, status: 401, json: async () => ({ error: '인증이 필요합니다.' }) })), /실패\(401\)/);
});
