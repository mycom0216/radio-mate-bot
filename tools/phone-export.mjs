// 운영자 PC에서만 실행한다. 원래 DB·설정과 이전 코드는 APK 및 Git 저장소에 넣지 않는다.
// node tools/phone-export.mjs [기존 PC 폴더 또는 .rmdevice 폴더] [새 .rmphone 파일]
import {spawnSync} from 'node:child_process';
import {
  closeSync, existsSync, lstatSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync
} from 'node:fs';
import {homedir, tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {createInterface} from 'node:readline/promises';
import {fileURLToPath} from 'node:url';
import {buildZip} from '../zip-store.mjs';

const tools = dirname(fileURLToPath(import.meta.url));
const defaultOutput = resolve(tools, '..', 'RadioMate.rmphone');
const invalidBundle = '완전한 RadioMate.rmdevice 폴더가 필요합니다.';

// 대상에 딸려 있는 다른 파일은 어떤 경우에도 추가하지 않는다. 임의 경로나 링크도 거절한다.
// 크기 한도는 device-transfer.mjs의 importDevice와 같다. 복호화와 인증은 기기에서 수행한다.
function pack(source, target) {
  if (!lstatSync(source).isDirectory()) throw Error(invalidBundle);
  const entries = [['settings.bin', 64 * 1024], ['full.rmbak', 514 * 1024 * 1024]].map(([name, limit]) => {
    const path = join(source, name);
    const file = lstatSync(path, {throwIfNoEntry:false});
    if (!file?.isFile() || file.size < 29 || file.size > limit) throw Error(invalidBundle);
    const data = readFileSync(path);
    if (name === 'full.rmbak' && (data.length < 38 || !data.subarray(0, 9).equals(Buffer.from('RMBACKUP1'))))
      throw Error(invalidBundle);
    return {name, data};
  });
  // 두 항목은 이미 암호화돼 있다. 저장 방식 ZIP으로 묶어 Android에서 한 파일만 선택하면 된다.
  const zip = buildZip(entries);
  const fd = openSync(target, 'wx', 0o600);
  let complete = false;
  try {
    writeFileSync(fd, zip);
    complete = true;
  } finally {
    closeSync(fd);
    if (!complete) rmSync(target, {force:true});
  }
}

async function selectSource() {
  // 경로만 제안하고 Enter를 누르기 전에는 설정이나 DB를 읽지 않는다.
  const candidate = join(process.env.OneDrive || join(homedir(), 'OneDrive'), 'Documents', 'ChatGPT',
    'radiomate', 'radio-mate-bot');
  const suggested = existsSync(join(candidate, 'deploy', 'temporary.env')) ? candidate : '';
  if (suggested) console.log('이 경로를 사용하려면 Enter를 누르세요.\n' + suggested);
  const lines = createInterface({input:process.stdin, output:process.stderr, historySize:0});
  try {
    const answer = await lines.question('기존 radio-mate-bot 또는 .rmdevice 폴더를 끌어 놓고 Enter > ');
    return answer.trim().replace(/^"(.*)"$/, '$1') || suggested;
  } finally { lines.close(); }
}

async function main() {
  process.umask(0o077);
  if (Number(process.versions.node.split('.')[0]) < 24) throw Error('PC에 Node.js 24 이상이 필요합니다.');
  const [folder, output, ...extra] = process.argv.slice(2);
  const target = resolve(output || defaultOutput);
  if (extra.length || !/\.rmphone$/i.test(target)) throw Error('새 파일 이름은 .rmphone으로 끝나야 합니다.');
  if (lstatSync(target, {throwIfNoEntry:false})) throw Error('기존 파일을 덮어쓰지 않습니다. 새 이름이나 빈 폴더를 사용하세요.');
  console.log('RadioMate 운영자용 이전 도구\n내보내기 전에 PC 봇을 중지하세요. 파일과 이전 코드를 타인에게 보내지 마세요.');
  const selected = folder || await selectSource();
  if (!selected) throw Error('원래 PC 폴더 경로를 입력하세요.');
  const source = resolve(selected);
  if (/\.rmdevice$/i.test(source)) {
    // 기존 묶음은 동일한 키로 열 수 있다. 코드를 새로 발급하거나 복호화하지 않는다.
    pack(source, target);
    console.log('기존 이전 폴더를 묶었습니다. 최초 내보내기 때 받은 코드를 사용하세요.');
  } else {
    // 기존 도구가 데이터 경로·자동 실행·서버 잠금·DJ 연결을 확인하고 명시적 YES 후 내보낸다.
    // 화면에 표시되는 코드는 이 프로세스의 인자, 변수, ZIP 어느 곳에도 기록하지 않는다.
    const temp = mkdtempSync(join(tmpdir(), 'radiomate-phone-'));
    try {
      const bundle = join(temp, 'RadioMate.rmdevice');
      const result = spawnSync(process.execPath, [join(tools,'device.mjs'), 'export', source, bundle],
        {stdio:'inherit', shell:false});
      if (result.status !== 0) throw Error('이전이 중단됐습니다. 원래 PC의 자동 실행 및 방송 상태를 확인하세요.');
      pack(bundle, target);
    } finally { rmSync(temp, {recursive:true, force:true, maxRetries:3}); }
  }
  console.log('파일 생성 완료\n' + target);
  console.log('이 파일을 본인 폰으로만 옮겨 APK에서 선택한 뒤 PC의 32자리 이전 코드를 입력하세요.');
}

main().catch(error => {
  // 파일 시스템 경로, 계정 값이나 원본 예외 전체를 기록하지 않는다.
  const safe = error.constructor === Error && !error.code && /[가-힣]/.test(error.message);
  console.error(safe ? error.message : '이전 실패. 원본 폴더와 새 파일의 저장 위치 및 여유 공간을 확인하세요.');
  process.exitCode = 1;
});
