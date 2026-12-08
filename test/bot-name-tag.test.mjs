// DJ마다 봇 이름 달기(!봇이름, 채팅 앞 [봇이름] 표시)를 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Store, validateSettings, defaults } from '../core.mjs';
import { Spoon } from '../spoon.mjs';
import { taggedMessage, parseBotName } from '../bot-tag.mjs';

test('채팅 앞 봇 이름: 켰을 때만, 두 번 붙이지 않음, 이름 규칙 검사', () => {
  assert.equal(taggedMessage({ botNameTag: false, chatName: '별이봇' }, '안녕'), '안녕');
  assert.equal(taggedMessage({ botNameTag: true, chatName: '별이봇' }, '안녕'), '[별이봇] 안녕');
  assert.equal(taggedMessage({ botNameTag: true, chatName: '별이봇' }, '[별이봇] 안녕'), '[별이봇] 안녕');
  assert.equal(taggedMessage({ botNameTag: true, chatName: '별이봇' }, ''), '');
  assert.equal(parseBotName('[달봇]'), '달봇');
  for (const bad of ['', 'a', '공백 이름', '@봇', '가'.repeat(13), 'a]b']) assert.throws(() => parseBotName(bad), /2~12자/);
  const s = defaults(); assert.equal(s.botNameTag, false);
  s.botNameTag = 'yes'; assert.throws(() => validateSettings(s), /봇 이름 표시/);
});

test('!봇이름: 누구나 보기, DJ만 이름 바꾸기와 표시 켜기·끄기', () => {
  const store = new Store(); let time = Date.parse('2026-12-08T12:00:00Z'), seq = 0;
  const engine = new Engine(store, { now: () => time, int: a => a });
  store.create('a', 'A');
  const say = (message, user = 'fan') => { time += 21000; return engine.handle('a', { id: 'm' + (++seq), user: { id: user, nickname: user === 'a' ? 'DJ' : '하늘' }, message, isDj: user === 'a' }).text; };
  assert.match(say('!봇이름'), /봇 이름은 메이트예요\. \(채팅 앞 이름 표시 꺼짐\)$/);
  assert.match(say('!봇이름 해킹봇'), /DJ만/);
  assert.match(say('!봇이름 공 백', 'a'), /2~12자/);
  assert.match(say('!봇이름 별이봇', 'a'), /이 방송에서 제 이름은 이제 별이봇예요! 채팅 앞에 \[별이봇\]을 붙여서 말할게요/);
  assert.match(say('!봇이름 표시 on', 'a'), /\[별이봇\]을 붙일게요/);
  const r = store.load('a');
  assert.equal(r.settings.chatName, '별이봇'); assert.equal(r.settings.botNameTag, true);
  validateSettings(structuredClone(r.settings));
  assert.match(say('!봇이름'), /별이봇예요\. \(채팅 앞에 \[별이봇\] 표시 중\)$/);
  assert.match(say('!봇이름 표시 켜', 'a'), /사용법/);
  assert.match(say('!봇이름 표시 off', 'a'), /껐어요/);
});

test('스푼으로 보내는 채팅에 [봇이름]이 붙고 200자를 넘지 않습니다', async t => {
  const store = new Store(), engine = new Engine(store, {});
  store.create('a', 'A');
  store.transaction('a', r => { r.live = true; Object.assign(r.settings, { chatName: '별이봇', botNameTag: true, responseGap: 0 }); });
  const spoon = new Spoon(store, engine, {}), sent = [];
  spoon.access = async () => 'token';
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => { sent.push(JSON.parse(init.body).message); return { ok: true, status: 204 }; };
  t.after(() => { globalThis.fetch = realFetch; });
  assert.equal((await spoon.sendDetailed('a', '안녕하세요')).kind, 'sent');
  await spoon.sendDetailed('a', '가'.repeat(200));
  store.transaction('a', r => { r.settings.botNameTag = false; });
  await spoon.sendDetailed('a', '끄면 그대로');
  assert.equal(sent[0], '[별이봇] 안녕하세요');
  assert.ok(sent[1].startsWith('[별이봇] 가') && sent[1].length === 197 && sent[1].endsWith('…'));
  assert.equal(sent[2], '끄면 그대로');
});

test('!봇이름: 내 봇 계정이 연결된 방송은 이름표 없이 스푼 닉네임 변경을 안내', () => {
  const store = new Store(); let time = Date.parse('2026-12-08T12:00:00Z'), seq = 0;
  const engine = new Engine(store, { now: () => time, int: a => a });
  store.create('a', 'A'); store.transaction('a', r => { r.ownBot = true; r.settings.botNameTag = true; });
  time += 21000;
  const text = engine.handle('a', { id: 'm' + (++seq), user: { id: 'a', nickname: 'DJ' }, message: '!봇이름 별이봇', isDj: true }).text;
  assert.match(text, /스푼에서 내 봇 계정 닉네임을 별이봇/);
  const r = store.load('a'); assert.equal(r.settings.chatName, '별이봇'); assert.equal(r.settings.botNameTag, false);
});
