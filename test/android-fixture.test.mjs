import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Store} from '../core.mjs';
import {unseal} from '../spoon.mjs';
import {importDevice} from '../tools/device-transfer.mjs';
import {checkDevice} from '../tools/device-runtime.mjs';

test('androidTest sample restores two offline DJ tokens without overwriting a prior file', t => {
  const root = mkdtempSync(join(tmpdir(), 'radio-fixture-test-'));
  t.after(() => rmSync(root, {recursive:true, force:true, maxRetries:3}));
  const tool = fileURLToPath(new URL('../tools/android-fixture.mjs', import.meta.url));
  const sample = join(root, 'testAssets', 'fake.rmphone');
  const offline = 'data:text/javascript,' + encodeURIComponent('globalThis.fetch=()=>process.exit(99)');
  const generate = () => spawnSync(process.execPath, ['--import', offline, tool, sample],
    {timeout:15000, encoding:'utf8', windowsHide:true});
  const first = generate();
  assert.equal(first.status, 0, first.stderr);
  const bytes = readFileSync(sample);
  assert.notEqual(generate().status, 0);
  assert.deepEqual(readFileSync(sample), bytes);

  // ZIP 안에서 미리 알고 있는 두 이름만 읽는다. 임의의 ZIP 경로를 파일명으로 사용하지 않는다.
  const source = join(root, 'incoming');
  mkdirSync(source);
  let pos = 0;
  for (const name of ['settings.bin', 'full.rmbak']) {
    assert.equal(bytes.readUInt32LE(pos), 0x04034b50);
    assert.equal(bytes.readUInt16LE(pos + 8), 0);
    const end = pos + 30 + bytes.readUInt16LE(pos + 26);
    assert.equal(bytes.subarray(pos + 30, end).toString(), name);
    const start = end + bytes.readUInt16LE(pos + 28);
    pos = start + bytes.readUInt32LE(pos + 18);
    writeFileSync(join(source, name), bytes.subarray(start, pos));
  }
  assert.equal(bytes.readUInt32LE(pos), 0x02014b50);
  const target = join(root, 'device-state');
  importDevice({source, target, code:'0123456789abcdef0123456789abcdef'});
  const dataDir = join(target, 'data');
  const settings = JSON.parse(readFileSync(join(target,'settings.json'), 'utf8'));
  assert.deepEqual(checkDevice({dataDir, settings}), {count:2, region:'kr'});
  const store = new Store(join(dataDir, 'studio.sqlite'));
  try {
    for (const row of store.db.prepare('SELECT room, data FROM tokens').all()) {
      const token = unseal(row.data, settings.TOKEN_KEY);
      assert.equal(token.access_token, 'fake-access-' + row.room);
      assert.equal(token.refresh_token, 'fake-refresh-' + row.room);
      assert.ok(token.expiresAt > Date.now() + 300000);
    }
  } finally { store.db.close(); }
});
