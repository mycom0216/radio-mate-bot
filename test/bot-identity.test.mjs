import test from 'node:test';
import assert from 'node:assert/strict';
import { Store, Engine } from '../core.mjs';
import { fetchSpoonBot, adoptSpoonName, usableBotName } from '../bot-identity.mjs';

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

test('기본 이름(메이트) 그대로인 방송만 한 번 스푼 닉네임으로 맞추고, DJ가 정한 이름은 그대로 둡니다', () => {
  const store = new Store();
  store.create('a', 'A'); store.create('b', 'B');
  store.transaction('b', r => { r.settings.chatName = '별이봇'; r.settings.botNameTag = true; });
  assert.equal(adoptSpoonName(store, '라봇이'), 1);
  assert.equal(store.load('a').settings.chatName, '라봇이'); assert.equal(store.load('a').settings.botNameTag, false);
  assert.equal(store.load('b').settings.chatName, '별이봇', 'DJ가 정한 이름은 그대로');
  store.transaction('a', r => { r.settings.chatName = '메이트'; });
  assert.equal(adoptSpoonName(store, '새닉네임'), 0, '한 번만 — 그 뒤 DJ가 메이트로 바꿔도 유지');
  assert.equal(store.load('a').settings.chatName, '메이트');
  store.create('c', 'C');
  assert.equal(adoptSpoonName(store, '공백 있는 이름'), 0); assert.equal(usableBotName('봇'), null);
  assert.equal(adoptSpoonName(store, '라봇이'), 1, '새 방송도 처음 한 번 맞춤');
});

test('!봇이름: 이 방송에만 적용되고, 스푼 닉네임과 다르면 채팅 앞 이름표를 자동으로 켭니다', () => {
  const store = new Store(); let time = Date.parse('2026-12-08T12:00:00Z'), seq = 0;
  const engine = new Engine(store, { now: () => time, int: a => a });
  store.create('a', 'A'); store.create('b', 'B'); engine.spoonBotName = '라봇이';
  const say = message => { time += 21000; return engine.handle('a', { id: 'm' + (++seq), user: { id: 'a', nickname: 'DJ' }, message, isDj: true }).text; };
  assert.match(say('!봇이름 별이봇'), /이 방송에서 제 이름은 이제 별이봇예요! 채팅 앞에 \[별이봇\]을 붙여서/);
  assert.equal(store.load('a').settings.botNameTag, true);
  assert.equal(store.load('b').settings.chatName, '메이트', '다른 방송은 그대로');
  assert.match(say('!봇이름 라봇이'), /스푼 닉네임과 같아서 이름표는 뗄게요/);
  assert.equal(store.load('a').settings.botNameTag, false);
});
