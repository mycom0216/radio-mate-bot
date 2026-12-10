// 조용 모드(!조용 on)인데도 봇이 말하던 문제(쌓아 둔 환영·후원 인사가 직접 답변과 함께 새어 나감) 회귀 테스트.
//
// 원인: 조용 모드에서 환영·후원 감사는 "대기열에 쌓아 두기만" 하고 즉시 전송 호출만 건너뛰었습니다. 그런데 나중에 누가 봇을 불러
//       답변이 나갈 때 kickOutbox 가 대기열을 최대 8개까지 한꺼번에 비워서, 쌓여 있던 환영·후원 인사까지 함께 나갔습니다.
// 수정: Outbox.flush 에 allow 조건을 추가하고, 조용 모드에서는 isQuietHeldKey(환영·먼저 말 걸기·후원 감사 등)를 보류합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Store } from '../core.mjs';
import { Outbox } from '../outbox.mjs';
import { Spoon } from '../spoon.mjs';
import { isQuietHeldKey } from '../bot-volume.mjs';

test('isQuietHeldKey: 먼저 하는 말·후원 감사는 보류, 직접 답변·타이머는 보류하지 않는다', () => {
  for (const key of ['presence:abc', 'chat-opener:1', 'chat-race:1:u:100', 'chat-leader:1', 'affinity-notice:1', 'guide:u1',
    'donation:h', 'donation-reward:h', 'donation-tickets:h', 'goal:h', 'battle-end:b1']) assert.equal(isQuietHeldKey(key), true, key);
  for (const key of ['m123', 'event-77', 'timer:t1', 'bot-power:e1', 'birthday:u1:2026-12-09', '', null, undefined]) assert.equal(isQuietHeldKey(key), false, String(key));
});

test('Outbox.flush allow: 조건에 걸린 메시지는 pending 으로 남기고, 뒤의 허용된 메시지는 막히지 않는다', async t => {
  const store = new Store(); t.after(() => store.db.close());
  store.create('r', 'R');
  const outbox = new Outbox(store), sent = [];
  const now = Date.now();
  outbox.enqueue('r', 'presence:1', '어서 오세요', now);     // 가장 오래된 보류 대상
  outbox.enqueue('r', 'donation:1', '후원 감사합니다', now + 1);
  outbox.enqueue('r', 'm1', '네, 불렀어요', now + 2);       // 직접 답변
  await outbox.flush('r', async text => { sent.push(text); return { kind: 'sent' }; }, now + 3, { max: 8, allow: row => !isQuietHeldKey(row.event_key) });
  assert.equal(sent.length, 1); assert.match(sent[0], /불렀어요/);
  const left = store.db.prepare("SELECT event_key,status FROM outbox WHERE room='r' ORDER BY created").all();
  assert.deepEqual(left.map(x => [x.event_key, x.status]), [['presence:1', 'pending'], ['donation:1', 'pending'], ['m1', 'sent']]);
  // 조건 없이 다시 비우면(조용 모드를 끈 경우) 보류돼 있던 것이 순서대로 나간다
  sent.length = 0;
  await outbox.flush('r', async text => { sent.push(text); return { kind: 'sent' }; }, now + 4, { max: 8 });
  assert.equal(sent.length, 2); assert.match(sent[0], /어서 오세요/); assert.match(sent[1], /후원 감사/);
});

test('Spoon.kickOutbox: 조용 모드에서 답변이 나갈 때 쌓인 환영·후원 인사는 나가지 않고, 조용 모드를 끄면 나간다', async t => {
  const store = new Store(); t.after(() => store.db.close());
  let now = Date.UTC(2026, 11, 9);
  t.mock.method(Date, 'now', () => now);
  const engine = new Engine(store, { now: () => now, int: min => min }), spoon = new Spoon(store, engine, {});
  const sent = [];
  spoon.sendDetailed = async (id, text) => { sent.push(text); return { kind: 'sent' }; };
  store.create('dj', '방송');
  store.transaction('dj', r => { r.settings.quiet = true; r.settings.cuteOff = true; r.cuteOff = true; });
  const outbox = new Outbox(store);
  outbox.enqueue('dj', 'presence:a', '하늘님 어서 오세요', now);
  outbox.enqueue('dj', 'donation:a', '바다님 후원 감사해요', now);
  outbox.enqueue('dj', 'm-call', '네, 여기 있어요', now);
  spoon.kickOutbox('dj');
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(sent.length, 1, '조용 모드: 직접 답변 1개만 나간다: ' + JSON.stringify(sent));
  assert.match(sent[0], /여기 있어요/);
  // 조용 모드 해제 → 보류됐던 두 개가 이어서 나간다(10분이 지나지 않았으므로)
  store.transaction('dj', r => { r.settings.quiet = false; });
  now += 1000;
  spoon.kickOutbox('dj');
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(sent.length, 3, JSON.stringify(sent));
});
