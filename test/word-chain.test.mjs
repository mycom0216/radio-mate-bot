// 끝말잇기(!끝말잇기 / !잇기)를 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Store } from '../core.mjs';
import { startChars, CHAIN_IDLE_MS } from '../word-chain.mjs';

function setup() {
  const store = new Store(); let time = Date.parse('2026-12-08T12:00:00Z'), seq = 0;
  const engine = new Engine(store, { now: () => time, int: a => a });
  store.create('a', 'A');
  const say = (message, user = 'u1', nickname = user) => { time += 21000; return engine.handle('a', { id: 'm' + (++seq), user: { id: user, nickname }, message, isDj: user === 'a' }).text; };
  return { store, say, dj: m => say(m, 'a', 'DJ'), advance: ms => { time += ms; } };
}

test('두음법칙: 리→이, 라→나, 녀→여 로도 시작할 수 있습니다', () => {
  assert.deepEqual(startChars('리'), ['리', '이']);
  assert.deepEqual(startChars('라'), ['라', '나']);
  assert.deepEqual(startChars('력'), ['력', '역']);
  assert.deepEqual(startChars('녀'), ['녀', '여']);
  assert.deepEqual(startChars('노'), ['노']);
  assert.deepEqual(startChars('차'), ['차']);
});

test('끝말잇기 시작·잇기·규칙 검사·현황·종료', () => {
  const f = setup();
  try {
    assert.match(f.say('!잇기 기차'), /진행 중인 끝말잇기가 없어요/);
    assert.equal(f.say('!끝말잇기'), "🔤 끝말잇기 시작! 첫 단어는 '기차' · '차'(으)로 시작하는 단어를 !잇기 단어 로 이어 주세요 (3분 동안 아무도 못 이으면 마지막 사람이 승리)");
    assert.match(f.say('!끝말잇기', 'u2'), /끝말잇기 0번째 · 지금 단어: 기차/, '진행 중이면 현황');
    assert.equal(f.say('!잇기 차표', 'u1', '별님'), "⭕ 별님님 '차표' (1번째) · 다음은 '표'(으)로 시작!");
    assert.match(f.say('!잇기 표정', 'u1', '별님'), /같은 사람이 연달아/);
    assert.match(f.say('!잇기 사과', 'u2', '달님'), /'표'\(으\)로 시작해야 해요/);
    assert.match(f.say('!잇기 표', 'u2', '달님'), /한글 2~6글자/);
    assert.match(f.say('!잇기 apple', 'u2', '달님'), /한글 2~6글자/);
    f.say('!잇기 표정', 'u2', '달님');
    assert.match(f.say('!잇기 정리', 'u1', '별님'), /다음은 '리'\/'이'\(으\)로 시작!/);
    assert.match(f.say('!잇기 이불', 'u2', '달님'), /'이불' \(4번째\)/, '두음법칙');
    assert.match(f.say('!잇기 불기차', 'u1', '별님'), /'불기차' \(5번째\)/);
    assert.match(f.say('!잇기 차표', 'u2', '달님'), /이미 나온 단어/);
    assert.match(f.say('!끝말잇기 종료', 'u2'), /DJ만/);
    assert.equal(f.dj('!끝말잇기 종료'), '🔤 끝말잇기 끝! 5번 이어졌어요. 마지막 승자: 별님님 🏆');
    assert.match(f.dj('!끝말잇기 종료'), /진행 중인 끝말잇기가 없어요/);
  } finally { f.store.db.close(); }
});

test('3분 동안 아무도 못 이으면 마지막 사람이 이기고, 다음 시작 때 결과를 알려 줍니다', () => {
  const f = setup();
  try {
    f.say('!끝말잇기'); f.say('!잇기 차표', 'u1', '별님');
    f.advance(CHAIN_IDLE_MS + 1000);
    assert.match(f.say('!잇기 표정', 'u2'), /지난 끝말잇기는 1번 이어졌어요! 마지막 승자: 별님님 🏆 · 새로 하려면 !끝말잇기/);
    f.say('!끝말잇기'); f.say('!잇기 차표', 'u1', '별님');
    f.advance(CHAIN_IDLE_MS + 1000);
    assert.match(f.say('!끝말잇기', 'u2'), /^⏰ 지난 끝말잇기는 1번 이어졌어요! 마지막 승자: 별님님 🏆 · 🔤 끝말잇기 시작!/);
  } finally { f.store.db.close(); }
});
