import test from 'node:test';
import assert from 'node:assert/strict';
import { Store, Engine } from '../core.mjs';
import { parseShield, parseGift, GIFT_DAILY } from '../shield-gift.mjs';

function room() {
  const store = new Store(); let time = Date.parse('2026-12-08T12:00:00Z'), seq = 0;
  const engine = new Engine(store, { now: () => time, int: a => a });
  store.create('a', 'A');
  const say = (message, user = 'fan', nickname = '하늘') => { time += 21000; return engine.handle('a', { id: 'm' + (++seq), user: { id: user, nickname: user === 'a' ? 'DJ' : nickname }, message, isDj: user === 'a' }).text; };
  return { store, say, later: ms => { time += ms; } };
}

test('!실드: 누구나 보기, DJ만 늘리고 줄이고 초기화', () => {
  const { store, say } = room();
  assert.match(say('!실드'), /실드 0개/);
  assert.match(say('!실드 +3'), /DJ가/);
  assert.match(say('!실드 +3', 'a'), /\+3 → 지금 3개/);
  assert.match(say('!쉴드 2', 'a'), /\+2 → 지금 5개/, '부호 없는 숫자는 더하기 · 쉴드도 같음');
  assert.match(say('!실드 -1', 'a'), /-1 → 지금 4개/);
  assert.match(say('!실드'), /실드 4개 \(최근 -1\)/);
  assert.match(say('!실드 -9', 'a'), /-4 → 지금 0개/, '0개 아래로는 안 내려감');
  assert.match(say('!실드 -1', 'a'), /남은 실드가 없어요/);
  assert.match(say('!실드 +2', 'a'), /지금 2개/);
  assert.match(say('!실드 초기화', 'a'), /-2 → 지금 0개/);
  assert.match(say('!실드 많이', 'a'), /사용법/);
  assert.equal(store.load('a').shield.history.length, 6);
  assert.throws(() => parseShield('0'), /사용법/);
});

test('!선물: 내 PT를 다른 청취자에게, 부족·자기 자신·하루 한도는 거절', () => {
  const { store, say, later } = room();
  say('!내정보 생성', 'u1', '하늘'); say('!내정보 생성', 'u2', '바다');
  store.transaction('a', r => { r.users.u1.pt = 25000; });
  assert.match(say('!선물 바다 1,000', 'u1', '하늘'), /하늘님이 바다님에게 1,000PT 선물! \(내 PT 24,000\)/);
  assert.equal(store.load('a').users.u2.pt, 1000);
  assert.match(say('!선물 바다님 500PT', 'u1', '하늘'), /500PT 선물/);
  assert.match(say('!선물 하늘 10', 'u1', '하늘'), /나에게는/);
  assert.match(say('!선물 하늘 999999', 'u2', '바다'), /1~10,000PT/);
  assert.match(say('!선물 하늘 5000', 'u2', '바다'), /PT가 부족해요/);
  assert.match(say('!선물 바다 9000', 'u1', '하늘'), /오늘은 8,500PT까지만/);
  assert.match(say('!선물', 'u1', '하늘'), /사용법/);
  later(24 * 3600000);
  assert.match(say('!선물 바다 9000', 'u1', '하늘'), /9,000PT 선물/, '다음 날 한도 초기화');
  assert.deepEqual(parseGift('별 님 20'), { target: '별', amount: 20 });
  assert.equal(GIFT_DAILY, 10000);
});

test('!명령어 는 !도움말 과 같아요', () => {
  const { say } = room();
  assert.equal(say('!명령어'), say('!도움말'));
});
