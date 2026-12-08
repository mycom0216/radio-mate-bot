// 채팅왕 경쟁(!채팅순위 · !내채팅 · !채팅왕)과 돌파 룰렛 찬스를 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Store } from '../core.mjs';
import { countChat, rankText, myChatText, ranking, forgetChatRace, CHAT_MIN_GAP_MS } from '../chat-race.mjs';

function setup() {
  const store = new Store(); let time = Date.parse('2026-12-08T12:00:00Z'), seq = 0;
  const engine = new Engine(store, { now: () => time, int: a => a });
  store.create('a', 'A');
  const names = { a: 'DJ', fan: '하늘', star: '별님' };
  const say = (message, user = 'fan', gap = 21000) => { time += gap; return engine.handle('a', { id: 'm' + (++seq), user: { id: user, nickname: names[user] || user }, message, isDj: user === 'a' }).text; };
  const outbox = () => store.db.prepare("SELECT text FROM outbox WHERE room='a' AND (event_key LIKE 'chat-race:%' OR event_key LIKE 'chat-leader:%') ORDER BY created").all().map(x => x.text);
  return { store, say, dj: m => say(m, 'a'), outbox, room: () => store.load('a') };
}

test('채팅 수 세기: 2초 안 연속·같은 말 반복은 세지 않고, 방송이 바뀌면 새로 셉니다', () => {
  const r = { liveSession: { start: 1 } };
  assert.equal(countChat(r, { id: 'u', name: '하늘' }, '안녕', 0).count, 1);
  assert.equal(countChat(r, { id: 'u', name: '하늘' }, '반가워', CHAT_MIN_GAP_MS - 1), null, '2초 안');
  assert.equal(countChat(r, { id: 'u', name: '하늘' }, '반가워', 10000), null, '바로 앞과 같은 말');
  assert.equal(countChat(r, { id: 'u', name: '하늘' }, '노래 좋다', 20000).count, 2);
  assert.equal(countChat(r, { id: '', name: 'x' }, 'hi', 30000), null);
  assert.match(rankText(r), /🥇 하늘 2/);
  r.liveSession.start = 2;
  assert.match(rankText(r), /아직 없어요/);
  assert.match(myChatText(r, 'u', '하늘'), /아직 없어요/);
});

test('50개 돌파 축하와 1위 변경 알림, 내 순위 안내', () => {
  const r = { liveSession: { start: 1 } }; let t = 0, res;
  for (let i = 0; i < 12; i++) countChat(r, { id: 'a', name: '하늘' }, 'a' + i, t += 3000);
  for (let i = 0; i < 49; i++) res = countChat(r, { id: 'b', name: '별님' }, 'b' + i, t += 3000);
  assert.equal(res.milestone, null);
  res = countChat(r, { id: 'b', name: '별님' }, 'b-last', t += 3000);
  assert.equal(res.milestone, 50);
  assert.equal(ranking(r)[0].id, 'b');
  assert.match(myChatText(r, 'b', '별님'), /👑 별님님 채팅 50개로 1위! 2위 하늘님과 38개 차이/);
  assert.match(myChatText(r, 'a', '하늘'), /12개 · 2위 \(2명 중\) · 1위 별님님까지 39개!/);
  forgetChatRace(r, 'b');
  assert.equal(ranking(r)[0].id, 'a');
});

test('!채팅순위 · !내채팅 · DJ !채팅왕 · 돌파 룰렛 찬스 · 초기화', () => {
  const f = setup();
  f.store.transaction('a', r => Object.assign(r.settings, { roulette: true, rouletteRewards: [{ id: 'win', name: '노래 신청권', weight: 1, miss: false }] }));
  for (let i = 0; i < 3; i++) f.say('하이 ' + i, 'star');
  f.say('안녕', 'fan');
  f.dj('DJ 채팅은 세지 않아요');
  assert.match(f.say('!채팅순위'), /🥇 별님 3 · 🥈 하늘 (1|2)/);
  assert.match(f.say('!내채팅', 'star'), /👑 별님님 채팅 \d+개로 1위!/);
  assert.match(f.say('!채팅왕'), /채팅왕 순위/, 'DJ가 아니면 순위만');
  assert.match(f.dj('!채팅왕'), /👑 이번 방송 채팅왕은 별님님! .*🎰 룰렛 찬스: 노래 신청권 당첨! 킵에 등록했어요/);
  assert.deepEqual(f.room().users.star.keeps, ['노래 신청권']);
  for (let i = 0; i < 47; i++) f.say('채팅 ' + i, 'star', 3000);
  assert.ok(f.outbox().some(t => /🎉 별님님 채팅 50개 돌파! \(지금 1위\) · 🎰 룰렛 찬스: 노래 신청권 당첨/.test(t)), f.outbox().join('\n'));
  assert.equal(f.room().users.star.keeps.length, 2);
  assert.match(f.say('!채팅순위 초기화'), /DJ만/);
  assert.match(f.dj('!채팅순위 초기화'), /처음부터 다시/);
  assert.match(f.say('!채팅순위', 'star'), /아직 없어요|🥇 별님 1/);
});

test('설정을 끄면 세지도, 알리지도, 룰렛을 돌리지도 않습니다', () => {
  const f = setup();
  f.store.transaction('a', r => Object.assign(r.settings, { roulette: true, rouletteRewards: [{ id: 'win', name: '노래', weight: 1, miss: false }], chatRaceRoulette: false }));
  for (let i = 0; i < 50; i++) f.say('채팅 ' + i, 'star', 3000);
  assert.ok(f.outbox().some(t => /50개 돌파! \(지금 1위\)$/.test(t)), '룰렛 끄면 축하만');
  assert.equal(f.room().users.star?.keeps?.length || 0, 0);
  f.store.transaction('a', r => { r.settings.chatRaceEnabled = false; });
  assert.match(f.say('!채팅순위'), /꺼져 있어요/);
});
