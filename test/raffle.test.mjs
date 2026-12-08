// !추첨 (최근 채팅한 청취자 중 당첨자 뽑기)과 !뭐먹지 (메뉴 추천)를 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Store } from '../core.mjs';
import { noteChatter, forgetChatter, parseRaffle, drawRaffle, pickMenu, RAFFLE_KEEP_MINUTES } from '../raffle.mjs';

function setup() {
  const store = new Store(); let time = Date.parse('2026-12-08T12:00:00Z'), seq = 0;
  const engine = new Engine(store, { now: () => time, int: a => a });
  store.create('a', 'A');
  const say = (message, user, nickname = user) => { time += 21000; return engine.handle('a', { id: 'm' + (++seq), user: { id: user, nickname }, message, isDj: user === 'a' }).text; };
  return { store, say, dj: m => say(m, 'a', 'DJ'), advance: ms => { time += ms; } };
}

test('!추첨 사용법 해석', () => {
  assert.deepEqual(parseRaffle(''), { count: 1, minutes: 30 });
  assert.deepEqual(parseRaffle('3'), { count: 3, minutes: 30 });
  assert.deepEqual(parseRaffle('2명 10분'), { count: 2, minutes: 10 });
  assert.deepEqual(parseRaffle('15분'), { count: 1, minutes: 15 });
  assert.throws(() => parseRaffle('6'), /1~5명/);
  assert.throws(() => parseRaffle('1 500분'), /1~120분/);
  assert.throws(() => parseRaffle('아무나'), /사용법/);
});

test('DJ만 추첨하고, 최근 채팅한 청취자(DJ 제외) 중에서 겹치지 않게 뽑습니다', () => {
  const f = setup();
  try {
    assert.match(f.dj('!추첨'), /채팅한 청취자가 없어요/);
    f.say('안녕하세요', 'u1', '별님'); f.say('반가워요', 'u2', '달님'); f.dj('어서오세요'); f.say('하이', 'u3', '해님');
    assert.match(f.say('!추첨', 'u1', '별님'), /DJ만/);
    const one = f.dj('!추첨');
    assert.match(one, /🎉 추첨 결과! 최근 30분 채팅한 3명 중 당첨: 별님님 축하드려요!/);
    assert.doesNotMatch(one, /DJ님/);
    const all = f.dj('!추첨 5');
    assert.match(all, /3명 중 당첨: 별님님, 달님님, 해님님/);
    assert.match(all, /참여자가 3명뿐이라 3명만/);
    f.advance(20 * 60000); f.say('또 왔어요', 'u2', '달님');
    assert.match(f.dj('!추첨 2 10분'), /최근 10분 채팅한 1명 중 당첨: 달님님/, '기간 안에 채팅한 사람만');
    assert.match(f.dj('!추첨 아무나'), /사용법/);
  } finally { f.store.db.close(); }
});

test('추첨 후보는 2시간 지나면 지우고, 개인정보 삭제 때도 지웁니다', () => {
  const r = {};
  noteChatter(r, { id: 'x', name: '가' }, 0);
  noteChatter(r, { id: 'y', name: '나' }, (RAFFLE_KEEP_MINUTES + 1) * 60000);
  assert.deepEqual(Object.keys(r.chatRecent), ['y']);
  forgetChatter(r, 'y');
  assert.throws(() => drawRaffle(r, { count: 1, minutes: 30 }, 0, a => a), /없어요/);
});

test('!뭐먹지 는 메뉴를 골라 주고 최근 5개는 다시 고르지 않습니다', () => {
  const r = {}, seen = new Set();
  for (let i = 0; i < 5; i++) { const text = pickMenu(r, '', a => a); const food = r.menuRecent.at(-1); assert.ok(!seen.has(food)); seen.add(food); assert.match(text, new RegExp(`!맛집 지역 ${food}$`)); }
  assert.match(pickMenu({}, '야식', a => a), /^야식 메뉴 추천: 오늘은 치킨 어때요\?/);
  assert.throws(() => pickMenu({}, '라면', a => a), /사용법/);
  const f = setup();
  try {
    assert.match(f.say('!뭐먹지', 'u1'), /오늘은 한식 어때요\?/);
    assert.match(f.say('!메뉴추천 간식', 'u2'), /간식 메뉴 추천: /);
  } finally { f.store.db.close(); }
});
