// 밸런스 게임(!밸런스)을 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Store } from '../core.mjs';
import { BALANCE_QUESTIONS, pickBalance } from '../balance.mjs';

function setup() {
  const store = new Store(); let time = Date.parse('2026-12-08T12:00:00Z'), seq = 0;
  const engine = new Engine(store, { now: () => time, int: a => a });
  store.create('a', 'A');
  const say = (message, user = 'fan' + (++seq), dj = false) => { time += 21000; return engine.handle('a', { id: 'm' + (++seq), user: { id: dj ? 'a' : user, nickname: dj ? 'DJ' : '하늘' }, message, isDj: dj }).text; };
  return { store, say, dj: m => say(m, 'a', true), advance: ms => { time += ms; } };
}

test('질문은 모두 서로 다른 두 보기이고, 최근 20개는 다시 내지 않습니다', () => {
  for (const [a, b] of BALANCE_QUESTIONS) { assert.ok(a && b && a !== b); assert.ok([...a].length <= 30 && [...b].length <= 30); }
  assert.equal(new Set(BALANCE_QUESTIONS.map(q => q.join('|'))).size, BALANCE_QUESTIONS.length, '중복 질문 없음');
  const r = {}, seen = new Set();
  for (let i = 0; i < 20; i++) { const q = pickBalance(r, a => a).join('|'); assert.ok(!seen.has(q), '20번 안에는 겹치지 않음'); seen.add(q); }
  assert.equal(r.balanceRecent.length, 20);
});

test('DJ가 !밸런스 로 두 보기 투표를 열고, 청취자는 !투표 로 참여하며, !투표 종료로 결과를 발표합니다', () => {
  const f = setup();
  try {
    assert.match(f.say('!밸런스'), /DJ가 !밸런스 로 시작/);
    const opened = f.dj('!밸런스');
    const [a, b] = BALANCE_QUESTIONS[0];
    assert.equal(opened, `⚖️ 밸런스 게임! 둘 중 하나만 고른다면? 1. ${a} vs 2. ${b} · !투표 1 또는 !투표 2 (10분)`);
    assert.match(f.dj('!밸런스'), /이미 진행 중인 투표/);
    assert.match(f.say('!밸런스'), /진행 중 🗳 ⚖️ 밸런스 게임 · 1\./);
    f.say('!투표 1'); f.say('!투표 1'); f.say('!투표 2');
    assert.match(f.say('!투표 결과'), new RegExp(`1\\.${a} 2표 · 2\\.${b} 1표`));
    assert.match(f.dj('!투표 종료'), new RegExp(`🏆 ${a} 선택!`));
    assert.match(f.dj('!밸런스'), new RegExp(`1\\. ${BALANCE_QUESTIONS[1][0]} vs`), '끝나면 다음 질문으로 다시 시작');
    f.advance(10 * 60000);
    assert.match(f.dj('!밸런스'), /밸런스 게임!/, '10분이 지나면 새로 시작 가능');
    assert.match(f.dj('!밸런스 짜장 짬뽕'), /사용법/);
  } finally { f.store.db.close(); }
});
