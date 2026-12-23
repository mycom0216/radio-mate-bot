import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Store} from '../core.mjs';
import {seal} from '../spoon.mjs';
import {VoiceInbox} from '../voice.mjs';
import {exportDevice} from '../tools/device-transfer.mjs';

const runner = fileURLToPath(new URL('../tools/android-runner.mjs', import.meta.url));

// APK가 여는 파이프를 실제 Node 자식 프로세스로 재현한다. 일반 실험은 모든 네트워크
// 요청을 실패시키고, 실행 검사에서만 명시적으로 가짜 이벤트 스트림을 제공한다.
const offline = 'globalThis.fetch = () => { process.exit(99); }';
function args(action, preload = offline, extra = []) {
  return ['--import', 'data:text/javascript,' + encodeURIComponent(preload), runner, action, ...extra];
}
function options(home) {
  return {env: {...process.env, NODE_NO_WARNINGS:'1', RADIOMATE_HOME:home}, timeout:20000};
}
function command(home, action, input = '', extra = []) {
  const result = spawnSync(process.execPath, args(action, offline, extra),
    {...options(home), input, encoding:'utf8', windowsHide:true});
  assert.ifError(result.error);
  assert.equal(result.stderr, '');
  assert.equal(result.signal, null);
  assert.equal(result.status, result.stdout.startsWith('ERROR ') ? 1 : 0);
  return result.stdout;
}

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'radio-apk-'));
  t.after(() => rmSync(home, {recursive:true, force:true, maxRetries:3}));
  return home;
}

function packageFor(home) {
  const dataDir = join(home, 'source');
  const settings = {TOKEN_KEY: randomBytes(32).toString('hex'), SPOON_CLIENT_ID:'private-id',
    SPOON_CLIENT_SECRET:'private-secret', SPOON_REGION:'kr'};
  mkdirSync(dataDir);
  const store = new Store(join(dataDir, 'studio.sqlite'));
  try {
    new VoiceInbox(store.db, join(dataDir, 'voice'));
    for (const room of ['private-room-1', 'private-room-2']) {
      store.create(room, 'private-name');
      const token = {access_token:room, region:'kr', expiresAt:Date.now()+3600000};
      store.db.prepare('INSERT INTO tokens VALUES (?,?)').run(room, seal(token, settings.TOKEN_KEY));
    }
  } finally { store.db.close(); }
  const code = randomBytes(16).toString('hex');
  exportDevice({dataDir, settings, target:join(home,'incoming'), code});
  return code;
}

test('APK import takes one code over stdin, then checks two rooms offline without exposing identifiers', t => {
  const home = fixture(t);
  const code = packageFor(home);
  const state = join(home, 'device-state');
  assert.match(command(home, 'import', '', [code]), /^ERROR [가-힣 .]+\n$/);
  for (const bad of ['', code + '\nsecond\n', code.slice(1), 'z'.repeat(32), '0'.repeat(32)]) {
    const line = command(home, 'import', bad);
    assert.match(line, /^ERROR [가-힣 .,]+\n$/);
    assert.equal(existsSync(state), false);
  }
  assert.equal(command(home, 'import', code.toUpperCase() + '\r\n'), 'IMPORTED 2\n');
  const before = readFileSync(join(state,'settings.json'));
  assert.equal(command(home, 'check'), 'CHECKED 2\n');
  assert.match(command(home, 'import', code), /^ERROR [가-힣 .]+\n$/);
  assert.deepEqual(readFileSync(join(state,'settings.json')), before);
});

test('APK errors contain no paths, malformed settings or extra protocol lines', t => {
  const home = fixture(t);
  assert.match(command('relative/private-room', 'check'), /^ERROR [가-힣 .]+\n$/);
  assert.match(command(home, 'run'), /^ERROR [가-힣 .]+\n$/);
  const state = join(home,'device-state');
  mkdirSync(join(state, 'data'), {recursive:true});
  writeFileSync(join(state,'settings.json'), 'private-secret\nIMPORTED 4000');
  for (const action of ['check', 'run', 'unrecognized']) {
    assert.match(command(home, action), /^ERROR [가-힣 .]+\n$/);
  }
});

test('APK selftest exercises two synthetic DJs and token renewal in an isolated disposable folder', t => {
  const home = fixture(t);
  // 이미 존재하는 운영 DB가 읽을 수 없는 상태여도 오프라인 진단은 별도로 동작해야 한다.
  mkdirSync(join(home,'device-state'));
  const marker = join(home,'device-state','settings.json');
  writeFileSync(marker,'private-original');
  assert.equal(command(home, 'selftest'), 'SELFTEST OK\n');
  assert.deepEqual(readdirSync(home), ['device-state']);
  assert.equal(readFileSync(marker,'utf8'), 'private-original');
});

// Windows에서는 child.kill('SIGTERM')이 프로세스를 강제로 종료한다. 같은 이벤트를 앱 안에서
// 발생시켜 처리기를 시험하고, SIGTERM을 지원하는 플랫폼에서는 실제 신호를 보낸다.
for (const mode of ['stop', 'EOF', 'SIGTERM']) {
  test('APK run closes both streams and releases the DB on ' + mode, async t => {
    const home = fixture(t);
    assert.equal(command(home, 'import', packageFor(home)), 'IMPORTED 2\n');
    const simulate = mode === 'SIGTERM' && process.platform === 'win32';
    const preload = `
      let running = 0;
      globalThis.fetch = async (url, options) => {
        if (url !== 'https://kr-openapi.spooncast.net/v1/live/events') process.exit(98);
        return new Response(new ReadableStream({start(controller) {
          running++;
          options.signal.addEventListener('abort', () => {running--; controller.close();}, {once:true});
          if (running === 2 && ${simulate}) setImmediate(() => process.emit('SIGTERM'));
        }}));
      };
      process.on('exit', () => { if (running) process.exitCode = 97; });
    `;
    const proc = spawn(process.execPath, args('run', preload), {
      ...options(home), windowsHide:true, stdio:['pipe','pipe','pipe'], killSignal:'SIGKILL'
    });
    const exit = once(proc, 'close');
    let output = '', errors = '', sent = false;
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', chunk => {
      output += chunk;
      if (sent || !output.includes('STATUS 방송 연결 2개\n')) return;
      sent = true;
      if (mode === 'stop') proc.stdin.write('stop\n');
      else if (mode === 'EOF') proc.stdin.end();
      else if (!simulate) proc.kill('SIGTERM');
    });
    proc.stderr.on('data', c => {errors += c;});
    assert.deepEqual(await exit, [0,null]);
    assert.equal(errors,'');
    assert.ok(sent);
    assert.match(output, /^(?:STATUS [가-힣 0-9·]+\n)+STOPPED\n$/);
    assert.equal(existsSync(join(home,'device-state','data','server.lock')), false);
    assert.equal(command(home, 'check'), 'CHECKED 2\n');
  });
}
