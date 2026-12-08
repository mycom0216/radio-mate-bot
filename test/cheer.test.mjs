// !칭찬 과 !아재개그 를 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Store } from '../core.mjs';
import { COMPLIMENTS, JOKES, compliment, joke } from '../cheer.mjs';

function setup() {
  const store = new Store(); let time = Date.parse('2026-12-08T12:00:00Z'), seq = 0;
  const engine = new Engine(store, { now: () => time, int: a => a });
  store.create('a', 'A');
  const say = (message, user = 'u1', nickname = '하늘') => { time += 21000; return engine.handle('a', { id: 'm' + (++seq), user: { id: user, nickname }, message }).text; };
  return { store, say };
}

test('문구 목록은 중복이 없고 채팅 길이에 맞습니다', () => {
  assert.equal(new Set(COMPLIMENTS).size, COMPLIMENTS.length);
  assert.ok(COMPLIMENTS.every(c => c.includes('{n}') && [...c].length <= 60));
  assert.equal(new Set(JOKES.map(j => j[0])).size, JOKES.length);
  assert.ok(JOKES.every(([q, a]) => q.endsWith('?') && a && [...q].length + [...a].length <= 80));
});

test('!칭찬 은 이름이 있으면 그 사람, 없으면 본인을 칭찬하고 최근 10개는 피합니다', () => {
  const r = {}, seen = new Set();
  for (let i = 0; i < 10; i++) { const { text } = compliment(r, '', a => a); assert.ok(!seen.has(text)); seen.add(text); }
  assert.equal(compliment({}, '@별님', a => a).name, '별님', '앞의 @는 떼어 냄');
  assert.throws(() => compliment({}, '가'.repeat(21), a => a), /20자/);
  const f = setup();
  try {
    assert.equal(f.say('!칭찬'), COMPLIMENTS[0].replace('{n}', '하늘'));
    assert.equal(f.say('!칭찬 달님'), COMPLIMENTS[1].replace('{n}', '달님'));
  } finally { f.store.db.close(); }
});

test('!아재개그 는 문제를 내고 !아재개그 정답 으로 답을 보여 줍니다', () => {
  assert.throws(() => joke({}, '정답', a => a, 0), /아직 낸 문제가 없어요/);
  assert.throws(() => joke({}, '아무거나', a => a, 0), /사용법/);
  const r = {}, seen = new Set();
  for (let i = 0; i < 15; i++) { joke(r, '', a => a, 0); assert.ok(!seen.has(r.lastJoke.index)); seen.add(r.lastJoke.index); }
  const f = setup();
  try {
    assert.equal(f.say('!아재개그'), `🤣 아재개그! ${JOKES[0][0]} · 정답은 !아재개그 정답`);
    assert.equal(f.say('!아재개그 정답', 'u2'), `😆 정답: ${JOKES[0][1]} (문제: ${JOKES[0][0]})`);
  } finally { f.store.db.close(); }
});
