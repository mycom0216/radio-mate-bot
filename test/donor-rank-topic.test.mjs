// 이번 방송 후원 순위(!후원순위)·내 후원(!내후원)·오늘의 주제(!주제)를 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Store } from '../core.mjs';

function setup() {
  const store = new Store(); let time = Date.parse('2026-12-09T03:00:00Z'), seq = 0;
  const engine = new Engine(store, { now: () => time, int: a => a });
  store.create('a', 'A'); store.transaction('a', r => { r.live = true; });
  const say = (message, user = 'u1', nickname = '청취자') => { time += 21000; return engine.handle('a', { id: 'm' + (++seq), user: { id: user, nickname }, message, isDj: user === 'dj' }).text || ''; };
  const donate = (id, nickname, amount) => engine.processDonation('a', { id: 'd' + (++seq), data: { amount, user: { id, nickname } } });
  return { store, engine, say, donate, advance: ms => { time += ms; } };
}

test('!후원순위: 이번 방송 후원 스푼 순서로 보여 주고, 같은 후원은 한 번만 셉니다', () => {
  const f = setup();
  assert.match(f.say('!후원순위'), /아직 이번 방송 후원이 없어요/);
  f.donate('x', '하늘', 10); f.donate('y', '바다', 50); f.donate('x', '하늘', 100);
  const dup = { id: 'same', data: { amount: 5, user: { id: 'z', nickname: '구름' } } };
  f.engine.processDonation('a', dup); f.engine.processDonation('a', dup);
  const text = f.say('!후원순위');
  assert.match(text, /이번 방송 후원 순위/);
  assert.ok(text.indexOf('🥇 하늘 110스푼') < text.indexOf('🥈 바다 50스푼'), text);
  assert.match(text, /🥉 구름 5스푼/, '같은 후원 알림은 한 번만');
  assert.match(f.say('!후원순위 2'), /후원 순위|없어요|페이지/);
});

test('!내후원: 내 후원 스푼·순위·앞 순위까지 남은 스푼', () => {
  const f = setup();
  assert.match(f.say('!내후원', 'x', '하늘'), /아직 후원 기록이 없어요/);
  f.donate('x', '하늘', 10); f.donate('y', '바다', 50);
  assert.match(f.say('!내후원', 'x', '하늘'), /하늘님 이번 방송 후원 10스푼 · 2위 \(앞 순위까지 41스푼\)/);
  assert.match(f.say('!내후원', 'y', '바다'), /50스푼 · 1위 🥇 1위예요/);
});

test('!주제: DJ만 정하고 누구나 보며, 60자 제한과 지우기가 있습니다', () => {
  const f = setup();
  assert.match(f.say('!주제'), /아직 DJ가 오늘의 주제를 정하지 않았어요/);
  assert.match(f.say('!주제', 'dj', 'DJ'), /정해 둔 주제가 없어요/);
  assert.match(f.say('!주제 오늘은 여행 이야기'), /DJ만/);
  assert.match(f.say('!주제 오늘은 여행   이야기', 'dj', 'DJ'), /"오늘은 여행 이야기"\(으\)로 정했어요/);
  assert.match(f.say('!주제'), /📌 오늘의 주제: 오늘은 여행 이야기 \(방금 설정\)/);
  f.advance(95 * 60000);
  assert.match(f.say('!주제'), /1시간 전 설정/);
  assert.match(f.say('!주제 ' + '가'.repeat(61), 'dj', 'DJ'), /60자/);
  assert.match(f.say('!주제 지우기', 'dj', 'DJ'), /지웠어요/);
  assert.match(f.say('!주제'), /아직 DJ가 오늘의 주제를 정하지 않았어요/);
});
