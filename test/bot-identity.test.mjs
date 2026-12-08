import test from 'node:test';
import assert from 'node:assert/strict';
import { Store, Engine } from '../core.mjs';
import { fetchSpoonBot, unifyBotName, usableBotName } from '../bot-identity.mjs';

test('스푼 봇 공개 프로필에서 닉네임과 사진 주소를 읽고, 다른 계정이나 실패는 거절합니다', async () => {
  const seen = [];
  const fake = body => async (url, init) => { seen.push([url, init.headers.Accept]); return { ok: true, json: async () => body }; };
  const bot = await fetchSpoonBot('10220867', { fetchImpl: fake({ results: [{ id: 10220867, nickname: '라봇이', profile_url: 'https://kr-cdn.spooncast.net/profiles/a.jpg' }] }) });
  assert.deepEqual(bot, { name: '라봇이', photo: 'https://kr-cdn.spooncast.net/profiles/a.jpg' });
  assert.equal(seen[0][0], 'https://kr-api.spooncast.net/users/10220867/');
  const odd = await fetchSpoonBot('10220867', { base: 'http://127.0.0.1:1/users', fetchImpl: fake({ results: [{ id: '10220867', nickname: ' 별이 ', profile_url: 'https://evil.example/x.jpg' }] }) });
  assert.deepEqual(odd, { name: '별이', photo: '' }, '스푼 주소가 아닌 사진은 쓰지 않음');
  assert.equal(seen[1][0], 'http://127.0.0.1:1/users/10220867/');
  await assert.rejects(fetchSpoonBot('10220867', { fetchImpl: fake({ results: [{ id: 1, nickname: '남' }] }) }), /형식/);
  await assert.rejects(fetchSpoonBot('10220867', { fetchImpl: async () => ({ ok: false }) }), /불러오지/);
});

test('모든 방송의 봇 이름을 스푼 닉네임 하나로 맞추고, 규칙에 안 맞는 이름은 건너뜁니다', () => {
  const store = new Store();
  store.create('a', 'A'); store.create('b', 'B'); store.create('c', 'C');
  store.transaction('c', r => { r.settings.chatName = '라봇이'; });
  const before = store.load('a').settingsRevision || 0;
  assert.equal(unifyBotName(store, '라봇이'), 2);
  assert.deepEqual(['a', 'b', 'c'].map(id => store.load(id).settings.chatName), ['라봇이', '라봇이', '라봇이']);
  assert.equal(store.load('a').settingsRevision, before + 1, '열려 있는 관리 화면이 새 이름을 받도록 설정 버전을 올림');
  assert.equal(unifyBotName(store, '라봇이'), 0, '이미 같으면 그대로');
  assert.equal(unifyBotName(store, '공백 있는 이름'), 0); assert.equal(usableBotName('봇'), null);
  assert.equal(store.load('b').settings.chatName, '라봇이');
});

test('!봇이름: 스푼 프로필 연결이 켜져 있으면 스푼 닉네임 변경을 요청합니다', () => {
  const store = new Store(); let time = Date.parse('2026-12-08T12:00:00Z');
  const engine = new Engine(store, { now: () => time, int: a => a });
  store.create('a', 'A');
  const renamed = []; engine.onBotRename = (room, name) => renamed.push([room, name]);
  time += 21000;
  const text = engine.handle('a', { id: 'm1', user: { id: 'a', nickname: 'DJ' }, message: '!봇이름 별이봇', isDj: true }).text;
  assert.match(text, /이제 제 이름은 별이봇예요! 스푼 닉네임도 1분 안에 별이봇\(으\)로 바뀌어요/);
  assert.deepEqual(renamed, [['a', '별이봇']]);
  assert.equal(store.load('a').settings.chatName, '별이봇');
});
