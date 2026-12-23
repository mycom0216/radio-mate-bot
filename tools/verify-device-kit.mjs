// 압축을 풀어 놓은 배포본만 검사한다. 원래 PC와 기기는 별개의 임시 폴더로 흉내 낸다.
// 실제 계정, 설정, 원격 방송, 이전 코드 출력이 없는 비대화형 검사다.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

if (!process.argv[2]) throw Error('압축을 푼 프로그램 폴더 경로가 필요합니다.');
const source = resolve(process.argv[2]);
const names = readdirSync(source, {recursive:true});
for (const name of names) {
  assert.doesNotMatch(name, /(\.env|\.bin|\.rmdevice|\.sqlite|\.key|\.pem|\.rmbak|settings\.json|device-state|server\.mjs|deploy|gateway|tunnel)/i);
}
const scratch = mkdtempSync(join(tmpdir(), 'radio-kit-'));
const kit = join(scratch, 'phone');
const pc = join(scratch, '기존 PC');
const bundle = join(scratch, 'RadioMate.rmdevice');

function run(args, input = '', success = true) {
  const child = spawnSync(process.execPath, ['tools/device.mjs', ...args], {
    cwd: kit, input:input + '\n', encoding:'utf8', timeout:30000
  });
  // 표준 출력에는 테스트용 이전 코드가 있을 수 있으므로 자동 검사 로그에 남기지 않는다.
  if (child.error) throw child.error;
  assert.equal(child.status, success ? 0 : 1, args[0] + ' ' + child.stderr);
  return child.stdout;
}

try {
  cpSync(source, kit, {recursive:true});
  run(['--check']);
  run(['check'], '', false);
  const {Store} = await import(pathToFileURL(join(kit, 'core.mjs')));
  const {seal} = await import(pathToFileURL(join(kit, 'spoon.mjs')));
  // 원래 PC의 서버 측 음성 테이블 생성 코드는 기기용 ZIP에 포함할 필요가 없다.
  const {VoiceInbox} = await import('../voice.mjs');
  const key = randomBytes(32).toString('hex');
  mkdirSync(join(pc, 'deploy'), {recursive:true});
  mkdirSync(join(pc, 'data'));
  writeFileSync(join(pc, 'deploy', 'temporary.env'),
    'SPOON_CLIENT_ID=example\nSPOON_CLIENT_SECRET=test-only\nTOKEN_KEY=' + key + '\n');
  const store = new Store(join(pc, 'data', 'studio.sqlite'));
  try {
    new VoiceInbox(store.db, join(pc, 'data', 'voice'));
    for (const id of ['testA','testB']) {
      store.create(id, id);
      store.db.prepare('INSERT INTO tokens VALUES(?,?)').run(id, seal({refresh_token:'mock-' + id}, key));
    }
  } finally { store.db.close(); }

  const automatic = join(pc, 'deploy', 'automation.json');
  writeFileSync(automatic, '{"enabled":true}');
  run(['export', pc, bundle], 'YES', false);
  assert.ok(!existsSync(bundle));
  writeFileSync(automatic, '{"enabled":false}');
  run(['export', pc, bundle], 'NO', false);
  assert.ok(!existsSync(bundle));
  const output = run(['export', pc, bundle], 'YES');
  assert.ok(!output.includes(key) && !output.includes('test-only'));
  const code = output.match(/\b(?:[0-9a-f]{4}-){7}[0-9a-f]{4}\b/)?.[0];
  assert.ok(code);
  assert.deepEqual(readdirSync(bundle).sort(), ['full.rmbak','settings.bin']);
  run(['import', bundle], 'x', false);
  assert.ok(!existsSync(join(kit,'device-state')));
  run(['import', bundle], code);
  run(['import', bundle], code, false);
  assert.match(run(['check']), /2개/);
  assert.ok(!readFileSync(join(kit,'device-state','settings.json'),'utf8').includes('DATA_DIR'));
  run(['export-local', join(scratch, 'second.rmdevice')], 'YES');
  console.log('Local kit OK: offline export, private restore, two test DJ accounts and re-export.');
} finally {
  rmSync(scratch, {recursive:true,force:true,maxRetries:3});
}
