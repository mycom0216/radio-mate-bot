import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { acquireServerLock } from '../server-lock.mjs';
import { verifyCloud } from '../deploy/verify-cloud.mjs';
import { Store } from '../core.mjs';
import { seal } from '../spoon.mjs';

const key = 'ab'.repeat(32);
const site = 'https://radio.example.com';
function temporaryData(t) {
  const path = mkdtempSync(join(tmpdir(), 'radio-cloud-'));
  t.after(() => rmSync(path, {recursive: true, force: true, maxRetries: 4}));
  return path;
}

async function eventually(condition, label) {
  for (let n = 0; n < 300; n++) {
    if (condition()) return;
    await pause(50);
  }
  assert.fail(label);
}

// 실제로 별도 프로세스를 띄우고 SIGKILL로 내린다. 정상 종료 콜백에 의존하지 않는지 검증한다.
async function runServer(data, env, check) {
  const proc = spawn(process.execPath, ['server.mjs'], {
    cwd: new URL('..', import.meta.url),
    env: {
      ...process.env, NODE_ENV: 'production', PUBLIC_DEMO: '0', PUBLIC_URL: site,
      HOST: '127.0.0.1', PORT: '0', DATA_DIR: data, TOKEN_KEY: key,
      SPOON_REGION: 'kr', SPOON_CLIENT_ID: 'sample-id', SPOON_CLIENT_SECRET: 'sample-secret',
      ...env
    }, stdio: ['ignore', 'pipe', 'inherit']
  });
  const stopped = once(proc, 'exit');
  let output = '';
  proc.stdout.on('data', chunk => { output += chunk; });
  const address = () => output.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
  try {
    await eventually(() => address() || proc.exitCode !== null, 'server startup timed out');
    assert.ok(address(), 'server exited during startup');
    await check(address());
  } finally {
    if (proc.exitCode === null && !proc.signalCode) proc.kill('SIGKILL');
    await stopped;
  }
}

test('a recycled PID can restart but cannot claim an active volume', t => {
  const data = temporaryData(t);
  const marker = join(data, 'server.lock');
  writeFileSync(marker, String(process.pid));
  const release = acquireServerLock(data);
  try {
    assert.throws(() => acquireServerLock(data), /이미 실행 중/);
  } finally {
    release();
  }
  const next = acquireServerLock(data);
  release(); // 이전 종료 처리의 중복 호출이 새 표식을 지우면 안 된다.
  assert.ok(existsSync(marker));
  next();
  assert.equal(existsSync(marker), false);
});

test('cloud origin requires the gateway secret and retains the fixed OAuth callback',async t=>{
  const proxy='ac'.repeat(32);
  await runServer(temporaryData(t),{RADIOMATE_PROXY_KEY:proxy},async address=>{
    assert.equal((await fetch(address+'/health')).status,200);
    assert.equal((await fetch(address+'/ready')).status,200);
    assert.equal((await fetch(address+'/start')).status,403);
    const summary=address+'/api/public/member-summary';
    assert.equal((await fetch(summary)).status,403);
    const authorized=await fetch(summary,{headers:{'x-radiomate-proxy':proxy}});
    assert.equal(authorized.status,200);
    assert.equal((await authorized.json()).registeredDjs,0);
    for(const asset of ['portal.mjs','music-library.mjs','demo-dashboard.webp','demo-mobile.webp','demo-command.webp','evening-glow.mp3','sunlit-walk.mp3','bach-prelude.mp3','auld-lang-syne.mp3']){
      const response=await fetch(address+'/'+asset,{headers:{'x-radiomate-proxy':proxy}});
      assert.equal(response.status,200,asset);
      assert.ok((await response.arrayBuffer()).byteLength>1000,asset);
    }
    for(const value of ['spoof','aa'.repeat(32)])
      assert.equal((await fetch(address+'/api/session',{headers:{'x-radiomate-proxy':value}})).status,403);
    const response=await fetch(address+'/oauth/start',{redirect:'manual',headers:{'x-radiomate-proxy':proxy}});
    assert.equal(response.status,302);
    const target=new URL(response.headers.get('location'));
    assert.equal(target.searchParams.get('redirect_uri'),site+'/oauth/callback');
    assert(!target.href.includes(proxy));
  });
});

test('production checks include both extensions and a closed demo, fail without credentials', async t => {
  const data = temporaryData(t);
  await runServer(data, {}, async address => {
    await verifyCloud(address, site);
    assert.notEqual((await fetch(address + '/api/demo', {method: 'POST'})).status, 200);
  });
  for (const settings of [{SPOON_CLIENT_SECRET: ''}, {PUBLIC_DEMO: '1'}]) {
    await runServer(data, settings, async address => {
      assert.equal((await fetch(address + '/health')).status, 200);
      const status = await fetch(address + '/ready');
      assert.equal(status.status, 503);
      assert.deepEqual(await status.json(), {ready: false});
    });
  }
});

test('two authorized DJs resume separate event streams and reply after a crash without a browser', async t => {
  const data = temporaryData(t);
  const rooms = ['dj-a', 'dj-b'];
  const store = new Store(join(data, 'studio.sqlite'));
  try {
    for (const id of rooms) {
      store.create(id, id);
      const token = {access_token: id, region: 'kr', expiresAt: Date.now() + 3600000};
      store.db.prepare('INSERT INTO tokens VALUES(?,?)').run(id, seal(token, key));
    }
  } finally { store.db.close(); }

  // 가짜 API 이외에는 네트워크를 사용하지 않는다. 서버에 로그인하거나 화면을 새로 고치지 않는다.
  const streams = new Map();
  const replies = [];
  const mock = createServer((req, res) => {
    const auth = req.headers.authorization;
    if (req.url === '/v1/live/events') {
      streams.set(auth, res);
      res.writeHead(200, {'Content-Type': 'text/event-stream'});
      res.write(': ready\n\n');
    } else if (req.url === '/v1/live/chat' && req.method === 'POST') {
      req.resume();
      replies.push(auth);
      res.writeHead(204).end();
    } else { res.writeHead(404).end(); }
  });
  mock.listen(0, '127.0.0.1');
  await once(mock, 'listening');
  const api = 'http://127.0.0.1:' + mock.address().port;
  const env = {NODE_ENV: 'development', PUBLIC_URL: 'http://localhost:4310',
    SPOON_API_BASE: api, SPOON_USER_API: api + '/users/'};
  const auths = rooms.map(r => 'Bearer ' + r);
  try {
    for (let round = 0; round < 2; round++) {
      streams.clear();
      await runServer(data, env, async () => {
        await eventually(() => auths.every(a => streams.has(a)), 'missing DJ stream');
        if (!round) return;
        for (const [index, auth] of auths.entries()) {
          const event = {user: {id: 'u' + index, nickname: '청취자' + index},
            message: '!내정보 생성', sentTime: Date.now()};
          streams.get(auth).write('id: e' + index + '\nevent: chat\ndata: ' + JSON.stringify(event) + '\n\n');
        }
        await eventually(() => replies.length >= 2, 'missing DJ reply');
        assert.deepEqual(replies.sort(), auths);
      });
    }
  } finally {
    mock.closeAllConnections();
    mock.close();
  }
});
