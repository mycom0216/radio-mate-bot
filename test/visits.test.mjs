// 방문 기록과 상황에 맞는 입장 인사(첫 방문 · 오랜만 · N번째 방문), !방문을 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Store, defaults, validateSettings } from '../core.mjs';
import { recordVisit, welcomeText, LEARN_DAYS } from '../visits.mjs';

const D = 86400000;
const start = Date.parse('2026-12-08T03:00:00Z');

test('하루에 한 번만 세고, 14일 이상 만이면 오랜만, 10번째 방문일이면 기념 인사', () => {
  const r = { users: {}, seen: {} }, user = { id: 'fan' };
  assert.equal(recordVisit(r, user, start).kind, 'normal', '기록을 막 시작했을 때는 첫 방문으로 보지 않음');
  assert.equal(recordVisit(r, user, start + 3600000).days, 1, '같은 날은 한 번');
  let now = start;
  for (let day = 2; day <= 9; day++) { now += D; assert.equal(recordVisit(r, user, now).kind, 'normal'); }
  now += D;
  assert.deepEqual(recordVisit(r, user, now), { kind: 'milestone', days: 10, gap: 1 });
  now += 20 * D;
  assert.deepEqual(recordVisit(r, user, now), { kind: 'return', days: 11, gap: 20 });
});

test('기록을 시작하고 일주일이 지난 뒤 처음 보는 청취자만 첫 방문으로 환영합니다', () => {
  const r = { users: { old: {} }, seen: { seenBefore: {} } };
  recordVisit(r, { id: 'someone' }, start);
  const later = start + LEARN_DAYS * D;
  assert.equal(recordVisit(r, { id: 'new' }, later).kind, 'first');
  assert.equal(recordVisit(r, { id: 'old' }, later).kind, 'normal', '프로필이 있으면 첫 방문 아님');
  assert.equal(recordVisit(r, { id: 'seenBefore' }, later).kind, 'normal', '전에 본 적 있으면 첫 방문 아님');
});

test('입장 인사 문구: 상황별 인사, 끄면 기본 인사, 기본 인사가 비어 있으면 인사 안 함', () => {
  const s = { welcome: '{name}님, 어서 오세요!', smartWelcome: true };
  assert.match(welcomeText(s, { kind: 'first' }, '하늘'), /하늘님, 처음 오셨네요/);
  assert.match(welcomeText(s, { kind: 'return', gap: 20 }, '하늘'), /하늘님, 오랜만이에요! 20일 만이네요/);
  assert.match(welcomeText(s, { kind: 'milestone', days: 30 }, '하늘'), /오늘로 30번째 방문/);
  assert.equal(welcomeText(s, { kind: 'normal' }, '하늘'), '하늘님, 어서 오세요!');
  assert.equal(welcomeText({ ...s, smartWelcome: false }, { kind: 'first' }, '하늘'), '하늘님, 어서 오세요!');
  assert.equal(welcomeText({ ...s, welcome: '' }, { kind: 'first' }, '하늘'), '');
});

test('설정 기본값은 켬이고, 예전 설정에도 자동으로 들어갑니다', () => {
  assert.equal(defaults().smartWelcome, true);
  const old = defaults(); delete old.smartWelcome;
  validateSettings(old);
  assert.equal(old.smartWelcome, true);
  assert.throws(() => validateSettings({ ...defaults(), smartWelcome: 'yes' }), /smartWelcome/);
});

test('Engine: 입장하면 방문을 기록해 인사를 돌려주고, DJ는 기록하지 않으며 !방문으로 확인합니다', () => {
  const store = new Store(); let time = start, seq = 0;
  try {
    const engine = new Engine(store, { now: () => time, int: a => a });
    store.create('a', 'A');
    const say = message => { time += 21000; return engine.handle('a', { id: 'm' + (++seq), user: { id: 'fan', nickname: '하늘' }, message }).text; };
    assert.match(say('!방문'), /방문 기록이 아직 없어요/);
    assert.equal(engine.visit('a', { id: 'fan', nickname: '하늘' }, time), '하늘님, 어서 오세요!');
    assert.equal(engine.visit('a', { id: 'a', nickname: 'DJ' }, time), '', 'DJ 본인은 기록·인사하지 않음');
    assert.equal(store.load('a').visits.a, undefined);
    assert.match(say('!방문'), /하늘님은 지금까지 1일 방문했어요 .*10번째 방문까지 9일/);
    time += 15 * D;
    assert.match(engine.visit('a', { id: 'fan', nickname: '하늘' }, time), /오랜만이에요! 15일 만이네요/);
  } finally { store.db.close(); }
});
