import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  rmSync, statSync, writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../core.mjs';
import { seal, unseal } from '../spoon.mjs';
import { VoiceInbox } from '../voice.mjs';
import { exportDevice, importDevice } from '../tools/device-transfer.mjs';

// 실제 프로필·환경 파일 없이 두 방송과 음성 카드 한 개를 임시 SQLite에 만든다.
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'radio-device-'));
  t.after(() => rmSync(root, {recursive:true, force:true, maxRetries:3}));
  const dataDir = join(root, 'original');
  const source = join(root, 'snapshot.rmdevice');
  const target = join(root, 'device-state');
  const code = randomBytes(16).toString('hex');
  const settings = {
    TOKEN_KEY: randomBytes(32).toString('hex'), SPOON_REGION: 'kr',
    SPOON_CLIENT_ID: 'sample-application', SPOON_CLIENT_SECRET: 'sample-private-client-secret'
  };
  const id = randomUUID();
  const voice = Buffer.from('fake voice bytes');
  mkdirSync(dataDir);
  const store = new Store(join(dataDir, 'studio.sqlite'));
  try {
    new VoiceInbox(store.db, join(dataDir, 'voice'));
    for (const room of ['room-first', 'room-second']) {
      store.create(room, '가짜 방송 ' + room);
      const token = seal({region:'kr', refresh_token:'refresh-' + room}, settings.TOKEN_KEY);
      store.db.prepare('INSERT INTO tokens VALUES (?,?)').run(room, token);
    }
    store.db.prepare('INSERT INTO voice_cards(id,room,nickname,title,mime,bytes,created,request_id) VALUES(?,?,?,?,?,?,?,?)')
      .run(id, 'room-first', '청취자', '시험', 'audio/webm', voice.length, Date.now(), 'example-request');
    writeFileSync(join(dataDir, 'voice', id), voice);
  } finally { store.db.close(); }
  return {dataDir, source, target, settings, code, id, voice,
    send: {dataDir, settings, target:source, code}, receive:{source, target, code}};
}

test('offline device transfer restores two DJ authorizations and voice with only allowed settings', t => {
  const f = fixture(t);
  const extra = {...f.settings, SPOON_API_BASE:'https://invalid.example/', DATA_DIR:'old-path', OTHER_KEY:'ignored-value'};
  assert.deepEqual(exportDevice({...f.send, settings:extra}), {files:2});
  assert.deepEqual(readdirSync(f.source).sort(), ['full.rmbak', 'settings.bin']);
  for (const name of readdirSync(f.source)) {
    const bytes = readFileSync(join(f.source, name));
    for (const privateText of [f.settings.SPOON_CLIENT_SECRET, f.settings.TOKEN_KEY, f.code,
      'refresh-room-first', 'room-second', f.voice, 'ignored-value']) {
      assert.equal(bytes.includes(privateText), false);
    }
  }

  const formatted = f.code.toUpperCase().match(/.{4}/g).join('-');
  assert.deepEqual(importDevice({...f.receive, code:formatted}), {files:2});
  const file = join(f.target, 'settings.json');
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), f.settings);
  if (process.platform !== 'win32') {
    assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.equal(statSync(f.target).mode & 0o777, 0o700);
  }
  assert.deepEqual(readFileSync(join(f.target, 'data', 'voice', f.id)), f.voice);
  const restored = new Store(join(f.target, 'data', 'studio.sqlite'));
  try {
    const rows = restored.db.prepare('SELECT room, data FROM tokens ORDER BY room').all();
    assert.deepEqual(rows.map(row => unseal(row.data, f.settings.TOKEN_KEY).refresh_token),
      ['refresh-room-first', 'refresh-room-second']);
  } finally { restored.db.close(); }
});

test('wrong code, invalid code and ciphertext tampering never leave any restored files', t => {
  const f = fixture(t);
  exportDevice(f.send);
  const wrong = (f.code[0] === '0' ? '1' : '0') + f.code.slice(1);
  for (const code of [wrong, '', 'zz'.repeat(16), null]) {
    assert.throws(() => importDevice({...f.receive, code}), /이전 코드/);
    assert.ok(!existsSync(f.target));
  }
  for (const name of ['settings.bin', 'full.rmbak']) {
    const path = join(f.source, name);
    const before = readFileSync(path);
    const modified = Buffer.from(before);
    modified[modified.length - 1] ^= 1;
    writeFileSync(path, modified);
    assert.throws(() => importDevice(f.receive), /손상/);
    assert.ok(!existsSync(f.target));
    writeFileSync(path, before);
  }
});

test('backup files from separate exports of the same settings are not interchangeable', t => {
  const f = fixture(t);
  exportDevice(f.send);
  const other = f.source + '.other';
  exportDevice({...f.send, target:other});
  copyFileSync(join(other, 'full.rmbak'), join(f.source, 'full.rmbak'));
  assert.throws(() => importDevice(f.receive), /손상/);
  assert.ok(!existsSync(f.target));
});

test('export rejects unusable source settings, running server and missing voice without staging leftovers', t => {
  const f = fixture(t);
  assert.throws(() => exportDevice({...f.send, code:'1234'}), /이전 코드/);
  assert.throws(() => exportDevice({...f.send, settings:{...f.settings, SPOON_CLIENT_SECRET:''}}), /SPOON_CLIENT_SECRET/);
  assert.throws(() => exportDevice({...f.send, settings:{...f.settings, TOKEN_KEY:'aa'.repeat(32)}}), /TOKEN_KEY/);
  const lock = join(f.dataDir, 'server.lock');
  writeFileSync(lock, String(process.pid));
  assert.throws(() => exportDevice(f.send), /종료/);
  rmSync(lock);
  rmSync(join(f.dataDir, 'voice', f.id));
  assert.throws(() => exportDevice(f.send), /음성/);
  assert.ok(!existsSync(f.source));
  assert.ok(!readdirSync(f.dataDir).some(name => name.startsWith('.device-export-')));
});

test('existing destinations are never overwritten, even when empty', t => {
  const f = fixture(t);
  exportDevice(f.send);
  const before = readFileSync(join(f.source, 'settings.bin'));
  assert.throws(() => exportDevice(f.send), /새 폴더/);
  assert.deepEqual(readFileSync(join(f.source, 'settings.bin')), before);
  mkdirSync(f.target);
  assert.throws(() => importDevice(f.receive), /새 폴더/);
  assert.deepEqual(readdirSync(f.target), []);
});
