import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdtempSync, readdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {Server} from 'node:net';
import {Store, Engine} from '../core.mjs';
import {Outbox} from '../outbox.mjs';
import {seal, unseal} from '../spoon.mjs';
import {checkDevice, startDevice} from '../tools/device-runtime.mjs';

const key = 'ad'.repeat(32);
const settings = {TOKEN_KEY: key, SPOON_REGION: 'kr', SPOON_CLIENT_ID: 'mock-client', SPOON_CLIENT_SECRET: 'fake-secret'};
const token = (id, override) => ({access_token: 'access-' + id, expiresAt: Date.now() + 3600000, region: 'kr', ...override});

function fixture(t, rooms) {
  const dataDir = mkdtempSync(join(tmpdir(), 'radio-device-'));
  t.after(() => rmSync(dataDir, {force: true, recursive: true, maxRetries: 3}));
  if (rooms) {
    const store = new Store(join(dataDir, 'studio.sqlite'));
    try {
      for (const [id, auth] of Object.entries(rooms)) {
        store.create(id, '방송');
        if (auth) store.db.prepare('INSERT INTO tokens VALUES (?, ?)').run(id, seal(auth, key));
      }
    } finally { store.db.close(); }
  }
  return {dataDir, settings};
}

async function until(done) {
  for (let i = 0; i < 200; i++) {
    if (done()) return;
    await wait(10);
  }
  assert.fail('모의 방송 처리 시간 초과');
}

test('device preflight validates every saved account before writes or network', t => {
  const network = t.mock.method(globalThis, 'fetch', async () => { throw Error('unexpected request'); });
  const empty = fixture(t);
  assert.throws(() => startDevice(empty), /studio.sqlite/);
  assert.deepEqual(readdirSync(empty.dataDir), []);
  for (const [options, message] of [
    [fixture(t, {demo: token('demo'), 'preview-temp': token('preview'), unauthorized: null}), /동의한 방송/],
    [fixture(t, {a: token('a'), b: token('b', {region: 'jp'})}), /지역/],
    [fixture(t, {a: token('a'), b: token('b', {app: 'own'})}), /연결을 읽지/],
    [fixture(t, {a: token('a', {access_token:'', refresh_token:'unusable'})}), /인증 정보/],
    [fixture(t, {a: token('a', {expiresAt: 0})}), /인증 정보/]
  ]) {
    assert.throws(() => startDevice(options), message);
    assert.equal(existsSync(join(options.dataDir, 'server.lock')), false);
  }
  const options = fixture(t, {a: token('a')});
  for (const override of [{TOKEN_KEY:'aa'.repeat(32)}, {TOKEN_KEY:'short'}, {SPOON_CLIENT_ID:''},
    {SPOON_CLIENT_SECRET:' '}, {SPOON_REGION:'constructor'}]) {
    assert.throws(() => startDevice({...options, settings: {...settings, ...override}}));
  }
  assert.deepEqual(checkDevice(options), {count:1, region:'kr'});
  assert.equal(existsSync(join(options.dataDir, 'server-lease.sqlite')), false);
  assert.equal(network.mock.callCount(), 0);
});

test('two DJs receive commands with no HTTP listener and no configurable API, then stop and resume', async t => {
  const opts = fixture(t, {a:token('a'), b:token('b'), noConsent:null, demo:token('demo')});
  const old = new Store(join(opts.dataDir, 'studio.sqlite'));
  try {
    old.transaction('a', r => { r.voiceInboxUrl = 'https://old.example.com/v/previous'; });
    const pending = new Outbox(old);
    pending.enqueue('a', 'previous', '음성 접수 https://old.example.com/v/previous');
    pending.enqueue('b', 'player', '플레이어: https://old.example.com/player');
  } finally { old.db.close(); }
  opts.settings = {...settings, SPOON_API_BASE:'https://wrong.invalid', NODE_ENV:'development',
    PUBLIC_URL:'https://wrong.invalid', OPENAI_API_KEY:'unused'};
  const listen = t.mock.method(Server.prototype, 'listen', () => { throw Error('unexpected listener'); });
  const requests = [], messages = [], summaries = [];
  let streams = 0;
  // HTTP 요청 자체를 인터셉트한다. 서버나 인터넷 없이 SSE 수신과 응답 대상을 확인한다.
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push(String(url));
    const auth = init.headers.Authorization;
    if (url === 'https://kr-openapi.spooncast.net/v1/live/chat') {
      messages.push([auth, JSON.parse(init.body).message]);
      return new Response(null, {status:204});
    }
    if (url !== 'https://kr-openapi.spooncast.net/v1/live/events') throw Error('unexpected URL');
    const event = {user:{id:'listener',nickname:'청취자'},message:'!내정보 생성',sentTime:Date.now()};
    return new Response(new ReadableStream({start(controller) {
      streams++;
      init.signal.addEventListener('abort', () => {streams--; controller.close();}, {once:true});
      controller.enqueue(new TextEncoder().encode('id: event1\nevent: chat\ndata: ' + JSON.stringify(event) + '\n\n'));
    }}));
  });
  const runtime = startDevice({...opts, onStatus:m => summaries.push(m)});
  try {
    assert.equal(runtime.count, 2);
    assert.throws(() => startDevice(opts), /이미 실행 중/);
    await until(() => messages.length >= 2);
    assert.equal(runtime.status(), '방송 연결 2개');
    assert.deepEqual(messages.map(([auth]) => auth).sort(), ['Bearer access-a','Bearer access-b']);
    assert.ok(messages.every(([,message]) => message.includes('청취자')));
    assert.equal(streams, 2);
  } finally { await Promise.all([runtime.stop(), runtime.stop()]); }
  assert.equal(streams, 0);
  assert.doesNotMatch(summaries.join(), /mock-client|fake-secret|access-|청취자|listener/);
  assert.equal(existsSync(join(opts.dataDir, 'server.lock')), false);
  const again = startDevice(opts);
  try { await until(() => streams === 2); } finally { await again.stop(); }
  assert.equal(streams, 0);
  assert.equal(requests.filter(url => url.endsWith('/events')).length, 4);
  assert.ok(requests.every(url => /^https:\/\/kr-openapi\.spooncast\.net\/v1\/live\/(events|chat)$/.test(url)));
  assert.equal(listen.mock.callCount(), 0);
  const store = new Store(join(opts.dataDir, 'studio.sqlite'));
  try {
    assert.equal(store.load('a').live, false);
    assert.equal(store.load('b').users.listener.name, '청취자');
    assert.ok(store.db.prepare('SELECT 1 FROM tokens WHERE room=?').get('a'));
    assert.equal(store.db.prepare("SELECT count(*) AS n FROM outbox WHERE status='cancelled'").get().n, 2);
  } finally { store.db.close(); }
});

test('stop during token rotation preserves the new token without opening another connection', async t => {
  const opts = fixture(t, {a:token('a', {expiresAt:0,refresh_token:'old-refresh',region:'jp'})});
  opts.settings = {...settings, SPOON_REGION:'JP'};
  const {promise, resolve} = Promise.withResolvers();
  const network = t.mock.method(globalThis, 'fetch', () => promise);
  const runtime = startDevice(opts);
  const stop = runtime.stop();
  resolve(Response.json({access_token:'rotated', refresh_token:'new-refresh', expires_in:3600}));
  await stop;
  assert.equal(network.mock.callCount(), 1);
  const [url, init] = network.mock.calls[0].arguments;
  assert.equal(url, 'https://jp-openapi.spooncast.net/v1/oauth/token');
  assert.equal(init.body.get('grant_type'), 'refresh_token');
  assert.equal(init.body.has('scope'), false);
  const store = new Store(join(opts.dataDir, 'studio.sqlite'));
  try {
    const row = store.db.prepare('SELECT data FROM tokens WHERE room=?').get('a');
    assert.equal(unseal(row.data, key).refresh_token, 'new-refresh');
  } finally { store.db.close(); }
});

test('headless mode avoids dead links or player changes without disabling the web server version', () => {
  const store = new Store();
  try {
    store.create('a','방송');
    store.transaction('a', r => {
      r.chat = {enabled:true,token:'saved-chat'};
      r.voiceInboxUrl = 'https://web.example.com/saved-voice';
      r.songs = [{title:'신청곡',id:'song'}];
    });
    let now = Date.now();
    const engine = new Engine(store, {now:() => now});
    const say = message => engine.handle('a', {id:String(now+=30000), user:{id:'a',nickname:'DJ'}, isDj:true, message}).text;
    engine.deviceOnly = true;
    for (const cmd of ['!채팅방', '!보이스카드', '!재생', '!멈춤', '!봇호출']) {
      assert.match(say(cmd), /기기 단독/);
    }
    assert.equal(store.load('a').playbackControl, undefined);
    assert.equal(store.load('a').songs.length, 1);
    engine.deviceOnly = false;
    engine.publicUrl = 'https://web.example.com';
    assert.match(say('!채팅방'), /saved-chat/);
    assert.match(say('!보이스카드'), /saved-voice/);
  } finally { store.db.close(); }
});
