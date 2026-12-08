// 스푼 목표 게이지(!목표)를 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Store } from '../core.mjs';
import { parseGoal, goalText } from '../goal.mjs';

function setup() {
  const store = new Store(); let time = Date.parse('2026-12-08T12:00:00Z'), seq = 0;
  const engine = new Engine(store, { now: () => time, int: a => a });
  store.create('a', 'A');
  const say = (message, user = 'fan') => { time += 21000; return engine.handle('a', { id: 'm' + (++seq), user: { id: user, nickname: user === 'a' ? 'DJ' : '하늘' }, message, isDj: user === 'a' }).text; };
  const gift = (id, amount, nickname = '별님') => engine.processDonation('a', { id, data: { amount, user: { id: 'g-' + nickname, nickname } } }).messages.filter(m => m.key.startsWith('goal:')).map(m => m.text);
  return { store, say, dj: m => say(m, 'a'), gift };
}

test('!목표 입력 해석', () => {
  assert.deepEqual(parseGoal('1000'), { target: 1000, title: '' });
  assert.deepEqual(parseGoal('1,500스푼 생일 케이크'), { target: 1500, title: '생일 케이크' });
  assert.throws(() => parseGoal('0'), /1~10,000,000/);
  assert.throws(() => parseGoal('케이크'), /사용법/);
  assert.throws(() => parseGoal('10 ' + '가'.repeat(31)), /30자/);
  assert.match(goalText(null), /진행 중인 스푼 목표가 없어요/);
});

test('DJ가 목표를 정하면 후원을 모아 50%·100%에서 한 번씩 알리고, 같은 후원은 한 번만 셉니다', () => {
  const f = setup();
  try {
    assert.deepEqual(f.gift('before', 500), [], '목표가 없으면 알림 없음');
    assert.match(f.say('!목표'), /진행 중인 스푼 목표가 없어요/);
    assert.match(f.say('!목표 100'), /DJ가 정해요/);
    assert.equal(f.dj('!목표 1000 생일 케이크'), "🎯 목표 '생일 케이크' ░░░░░░░░░░ 0/1,000 스푼 (0%) · 1,000 스푼 남았어요 · 지금부터 들어오는 후원을 모을게요!");
    assert.deepEqual(f.gift('d1', 300), []);
    assert.deepEqual(f.gift('d1', 300), [], '같은 후원 다시 들어와도 한 번만');
    assert.deepEqual(f.gift('d2', 250), ["🎯 목표 '생일 케이크' 절반 돌파! ▓▓▓▓▓░░░░░ 550/1,000 스푼 (55%)"]);
    assert.deepEqual(f.gift('d3', 100), []);
    assert.match(f.say('!목표'), /▓▓▓▓▓▓░░░░ 650\/1,000 스푼 \(65%\) · 350 스푼 남았어요/);
    assert.deepEqual(f.gift('d4', 400, '달님'), ["🎉 목표 '생일 케이크' 달성! 1,050/1,000 스푼 · 마지막 한 걸음은 달님님! 모두 감사합니다 ♡"]);
    assert.deepEqual(f.gift('d5', 100), [], '달성 후에는 다시 알리지 않음');
    assert.match(f.say('!목표'), /▓▓▓▓▓▓▓▓▓▓ 1,150\/1,000 스푼 \(100%\) · 달성 완료! 🎉/);
    assert.match(f.dj('!목표 끝'), /스푼 목표를 마쳤어요\. 최종 목표 '생일 케이크'/);
    assert.match(f.dj('!목표 끝'), /진행 중인 스푼 목표가 없어요/);
    f.dj('!목표 100');
    assert.equal(f.gift('d6', 100).length, 1, '한 번에 절반·달성을 모두 넘으면 달성 알림 하나만');
  } finally { f.store.db.close(); }
});
