// 사연함(!사연, !익명사연)을 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Store } from '../core.mjs';
import { deleteListener } from '../privacy.mjs';

function setup() {
  const store = new Store(); let time = Date.parse('2026-12-08T12:00:00Z'), seq = 0;
  const engine = new Engine(store, { now: () => time, int: a => a });
  store.create('a', 'A');
  const say = (message, user = 'fan', nickname = '하늘', dj = false) => { time += 21000; return engine.handle('a', { id: 'm' + (++seq), user: { id: user, nickname }, message, isDj: dj }).text; };
  const dj = message => say(message, 'a', 'DJ', true);
  return { store, say, dj };
}

test('청취자가 사연을 보내면 DJ가 오래된 것부터 하나씩 읽고, 익명은 이름을 숨깁니다', () => {
  const f = setup();
  try {
    assert.match(f.say('!사연'), /사연함이 비어 있어요/);
    assert.match(f.say('!사연 오늘 시험 끝났어요! 축하해 주세요'), /사연이 접수됐어요! \(대기 1번째\)/);
    assert.match(f.say('!익명사연 사실 짝사랑 중이에요', 'b', '바다'), /익명 사연이 접수됐어요! \(대기 2번째\)/);
    assert.match(f.say('!사연', 'c', '구름'), /2개가 기다리고 있어요/);
    assert.match(f.dj('!사연 목록'), /대기 사연 2개\n1\. 하늘님 · 오늘 시험 끝났어요! 축하해…\n2\. 익명 · 사실 짝사랑 중이에요/);
    assert.equal(f.dj('!사연'), '📮 사연 (하늘님): 오늘 시험 끝났어요! 축하해 주세요 · 남은 사연 1개');
    const anon = f.dj('!사연');
    assert.equal(anon, '📮 사연 (익명): 사실 짝사랑 중이에요');
    assert.doesNotMatch(anon, /바다/);
    assert.match(f.dj('!사연'), /대기 중인 사연이 없어요/);
  } finally { f.store.db.close(); }
});

test('길이·개수 제한, 취소, DJ 전용 명령을 지킵니다', () => {
  const f = setup();
  try {
    assert.match(f.say('!사연 짧아'), /5자 이상/);
    assert.match(f.say('!사연 ' + '가'.repeat(151)), /150자까지/);
    f.say('!사연 첫 번째 사연입니다');
    f.say('!사연 두 번째 사연입니다');
    assert.match(f.say('!사연 세 번째 사연입니다'), /한 사람당 2개까지/);
    assert.match(f.say('!사연 취소'), /취소했어요/);
    assert.match(f.dj('!사연 목록'), /대기 사연 1개\n1\. 하늘님 · 첫 번째 사연입니다/);
    assert.match(f.say('!사연 비우기'), /5자 이상/, '청취자에게 비우기는 사연 내용으로 봄');
    assert.match(f.dj('!사연 아무 말이나 써 봄'), /DJ는 !사연 으로 다음 사연을 읽어요/);
    assert.match(f.dj('!사연 비우기'), /사연 1개를 비웠어요/);
    assert.match(f.say('!사연 취소'), /취소할 사연이 없어요/);
  } finally { f.store.db.close(); }
});

test('청취자를 삭제하면 그 사람의 사연도 지웁니다', () => {
  const f = setup();
  try {
    f.say('!내정보 생성');
    f.say('!사연 지워질 사연입니다');
    f.say('!사연 남을 사연입니다', 'b', '바다');
    deleteListener(f.store, 'a', 'fan');
    assert.deepEqual(f.store.load('a').stories.map(story => story.user), ['b']);
  } finally { f.store.db.close(); }
});
