// PC와 APK 사이의 파일 형식을 모의 방송 두 개로 검증한다. 운영 설정이나 네트워크를 쓰지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {crc32} from 'node:zlib';
import {Store} from '../core.mjs';
import {seal} from '../spoon.mjs';
import {VoiceInbox} from '../voice.mjs';
import {exportDevice, importDevice} from '../tools/device-transfer.mjs';

const wizard = fileURLToPath(new URL('../tools/phone-export.mjs', import.meta.url));

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'radio-phone-test-'));
  t.after(() => rmSync(root, {recursive:true, force:true, maxRetries:3}));
  const pc = join(root, '기존 PC & 폴더');
  const dataDir = join(pc, 'data');
  const target = join(root, 'RadioMate.rmphone');
  const settings = {TOKEN_KEY:randomBytes(32).toString('hex'), SPOON_REGION:'kr',
    SPOON_CLIENT_ID:'test-app', SPOON_CLIENT_SECRET:'test-only-secret'};
  mkdirSync(dataDir, {recursive:true});
  mkdirSync(join(pc, 'deploy'));
  writeFileSync(join(pc, 'deploy', 'temporary.env'),
    Object.entries(settings).map(([key, value]) => key + '=' + value).join('\n'));
  const db = new Store(join(dataDir, 'studio.sqlite'));
  try {
    new VoiceInbox(db.db, join(dataDir, 'voice'));
    for (const id of ['private-room-a', 'private-room-b']) {
      db.create(id, id);
      db.db.prepare('INSERT INTO tokens VALUES(?,?)').run(id, seal({refresh_token:'test-' + id}, settings.TOKEN_KEY));
    }
  } finally { db.db.close(); }
  return {root, pc, target, dataDir, settings};
}

function run(folder, target, input = 'YES\n') {
  const child = spawnSync(process.execPath, [wizard, folder, target], {
    encoding:'utf8', input, timeout:30000, env:{...process.env, OneDrive:join(target, 'no-fallback')}
  });
  if (child.error) throw child.error;
  return child;
}

// Android ZipInputStream과 동일하게 앞의 로컬 헤더부터 읽는다. 두 이름과 크기, CRC를 확인한 후만 기록한다.
function extract(bytes, dir) {
  mkdirSync(dir);
  let at = 0;
  for (const name of ['settings.bin', 'full.rmbak']) {
    assert.equal(bytes.readUInt32LE(at), 0x04034b50);
    assert.equal(bytes.readUInt16LE(at + 8), 0);
    const size = bytes.readUInt32LE(at + 18);
    assert.equal(bytes.readUInt32LE(at + 22), size);
    const nameEnd = at + 30 + bytes.readUInt16LE(at + 26);
    assert.equal(bytes.subarray(at + 30, nameEnd).toString('utf8'), name);
    const start = nameEnd + bytes.readUInt16LE(at + 28);
    const data = bytes.subarray(start, start + size);
    assert.equal(crc32(data), bytes.readUInt32LE(at + 14));
    writeFileSync(join(dir, name), data, {flag:'wx'});
    at = start + size;
  }
  assert.equal(bytes.readUInt32LE(at), 0x02014b50);
  assert.equal(bytes.readUInt32LE(bytes.length - 22), 0x06054b50);
  assert.equal(bytes.readUInt16LE(bytes.length - 12), 2);
}

test('PC wizard exports a single APK-compatible file and both DJ grants restore', t => {
  const {root, pc, target, settings} = fixture(t);
  const child = run(pc, target);
  assert.equal(child.status, 0, child.stderr);
  const code = child.stdout.match(/\b(?:[a-f0-9]{4}-){7}[a-f0-9]{4}\b/)?.[0];
  assert.ok(code);
  const bytes = readFileSync(target);
  for (const secret of [settings.TOKEN_KEY, settings.SPOON_CLIENT_SECRET, 'private-room-a']) {
    assert.ok(!bytes.includes(secret));
    assert.ok(!child.stdout.includes(secret) && !child.stderr.includes(secret));
  }
  assert.ok(!bytes.includes(code) && !bytes.includes(code.replaceAll('-', '')));
  assert.deepEqual(readdirSync(root).sort(), ['RadioMate.rmphone', '기존 PC & 폴더']);
  const input = join(root, 'incoming');
  extract(bytes, input);
  const restored = join(root, 'phone');
  importDevice({source:input, target:restored, code});
  const db = new Store(join(restored, 'data', 'studio.sqlite'));
  try { assert.equal(db.db.prepare('SELECT COUNT(*) AS n FROM tokens').get().n, 2); }
  finally { db.db.close(); }
  assert.equal(run(pc, target).status, 1);
  assert.ok(readFileSync(target).equals(bytes));
});

test('double-click flow accepts the suggested PC folder and a separate YES prompt', async t => {
  const {root, pc, target} = fixture(t);
  const base = join(root, 'Documents', 'ChatGPT', 'radiomate');
  mkdirSync(base, {recursive:true});
  // 긴 Windows 테스트 경로에서도 임시 SQLite 복원 파일이 경로 제한을 넘지 않게 한다.
  renameSync(join(pc, 'data'), join(root, 'data'));
  writeFileSync(join(pc, 'deploy', 'temporary.env'), '\nDATA_DIR=../../../../data\n', {flag:'a'});
  renameSync(pc, join(base, 'radio-mate-bot'));
  const child = spawn(process.execPath, [wizard, '', target], {
    timeout:20000, env:{...process.env, OneDrive:root}
  });
  // 실제 콘솔처럼 경로 확인과 내보내기 동의를 각각의 요청 뒤에 입력한다.
  let answer = 0, pending = '';
  child.stderr.on('data', chunk => {
    pending += chunk;
    if (pending.includes(' > ')) {
      child.stdin.write(answer++ === 0 ? '\n' : 'YES\n');
      pending = '';
    }
  });
  child.stdout.resume();
  const [status] = await once(child, 'close');
  assert.equal(status, 0, pending);
  assert.equal(answer, 2);
  assert.ok(existsSync(target));
});

test('existing transfer is wrapped unchanged with no code or unrelated files', t => {
  const {root, target, settings, dataDir} = fixture(t);
  const bundle = join(root, 'old.rmdevice');
  const code = randomBytes(16).toString('hex');
  exportDevice({dataDir, settings, target:bundle, code});
  writeFileSync(join(bundle, 'operator.txt'), 'never-copy-this');
  const wrapped = run(bundle, target, '');
  assert.equal(wrapped.status, 0, wrapped.stderr);
  assert.doesNotMatch(wrapped.stdout, /(?:[a-f0-9]{4}-){7}/);
  const bytes = readFileSync(target);
  assert.ok(!bytes.includes('operator.txt') && !bytes.includes('never-copy-this'));
  const input = join(root, 'incoming');
  extract(bytes, input);
  for (const name of ['settings.bin', 'full.rmbak'])
    assert.ok(readFileSync(join(bundle,name)).equals(readFileSync(join(input,name))));
  importDevice({source:input, target:join(root, 'phone'), code});
});

test('declined exports, enabled automation, incomplete bundles and non-phone paths produce no files', t => {
  const {root, pc, target} = fixture(t);
  assert.equal(run(pc, target, 'NO\n').status, 1);
  assert.ok(!existsSync(target));
  writeFileSync(join(pc,'deploy','automation.json'), '{"enabled":true}');
  assert.equal(run(pc, target).status, 1);
  assert.ok(!existsSync(target));
  const bad = join(root, 'broken.rmdevice');
  mkdirSync(bad);
  assert.equal(run(bad, target).status, 1);
  assert.ok(!existsSync(target));
  assert.equal(run(bad, target + '.zip').status, 1);
  assert.ok(!existsSync(target + '.zip'));
});
