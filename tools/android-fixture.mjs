// Android 계측 시험용 가짜 이전 파일. 실제 앱과 운영자 배포 ZIP에는 넣지 않는다.
// 사용법: node tools/android-fixture.mjs <새 androidTest 전용 경로/fake.rmphone>
import {randomBytes} from 'node:crypto';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {Store} from '../core.mjs';
import {seal} from '../spoon.mjs';
import {VoiceInbox} from '../voice.mjs';
import {buildZip} from '../zip-store.mjs';
import {exportDevice} from './device-transfer.mjs';

// 고정 이전 코드는 가짜 계정에만 쓴다. 실제 운영 데이터와 설정을 입력받는 경로 자체가 없다.
const code = '0123456789abcdef0123456789abcdef';

function generate(target) {
  const scratch = mkdtempSync(join(tmpdir(), 'radio-android-fixture-'));
  const dataDir = join(scratch, 'data');
  const bundle = join(scratch, 'fixture.rmdevice');
  const settings = {TOKEN_KEY: randomBytes(32).toString('hex'), SPOON_REGION: 'kr',
    SPOON_CLIENT_ID: 'fixture-only', SPOON_CLIENT_SECRET: 'fixture-only'};
  try {
    mkdirSync(dataDir);
    const store = new Store(join(dataDir, 'studio.sqlite'));
    try {
      // 전체 백업이 사용하는 음성 테이블은 실제 음성이나 파일이 없어도 필요하다.
      new VoiceInbox(store.db, join(dataDir, 'voice'));
      for (const room of ['offline-dj-a', 'offline-dj-b']) {
        store.create(room, '계측 시험용 모의 방송');
        // 계측 시험의 날짜에 따라 토큰 갱신이 발생하지 않도록 만료일을 고정한다.
        // 실제 인증 권한은 없다. APK에서 복원·검사만 하고, 실행 시험은 오프라인 selftest를 쓴다.
        const token = {region:'kr', access_token:'fake-access-' + room, refresh_token:'fake-refresh-' + room,
          scope:'events.chat chat.send', expiresAt:Date.UTC(2099, 0, 1)};
        store.db.prepare('INSERT INTO tokens VALUES (?,?)').run(room, seal(token, settings.TOKEN_KEY));
      }
    } finally { store.db.close(); }

    exportDevice({dataDir, settings, code, target:bundle});
    const entries = ['settings.bin', 'full.rmbak'].map(name => ({name, data:readFileSync(join(bundle, name))}));
    mkdirSync(dirname(target), {recursive:true});
    writeFileSync(target, buildZip(entries), {flag:'wx', mode:0o600});
  } finally {
    rmSync(scratch, {recursive:true, force:true, maxRetries:3});
  }
}

const [output, ...extra] = process.argv.slice(2);
if (!output || extra.length || !/\.rmphone$/i.test(output)) {
  throw Error('새 .rmphone 시험 파일 경로 하나만 지정하세요.');
}
generate(resolve(output));
