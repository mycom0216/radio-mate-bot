// 공용 웹 서버·터널 없이, 운영자 본인 기기에서만 방송 이벤트를 처리한다.
// 실행 파일과 별도로 보관하는 device-state에는 원본 DJ의 로그인 권한이 있으므로 외부에 공유하지 않는다.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const state = join(root, 'device-state');

// Android의 공용 다운로드 폴더는 여러 앱에 노출될 수 있다. DB 복원과 실행은 Termux 내부에서만 허용한다.
function privateStorage() {
  if (process.platform !== 'android' && !process.env.PREFIX?.includes('com.termux')) return;
  const rel = relative(realpathSync(homedir()), realpathSync(root));
  if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)) {
    throw Error('압축을 Termux의 홈 폴더 아래에 풀어서 실행하세요. 공유 저장소에서 실행할 수 없습니다.');
  }
}

function loadLocal() {
  privateStorage();
  if (!existsSync(join(state, 'settings.json'))) throw Error('이 기기에 복원된 데이터가 없습니다. import를 먼저 실행하세요.');
  return {dataDir: join(state, 'data'), settings: JSON.parse(readFileSync(join(state, 'settings.json'), 'utf8'))};
}

function fromPC(path) {
  // 설정 파일을 명령으로 실행하거나 환경 전체를 복사하지 않는다. DATA_DIR의 상대 기준은 원래 저장소다.
  const pc = resolve(path);
  const file = join(pc, 'deploy', 'temporary.env');
  if (!existsSync(file)) throw Error('원래 RadioMate 폴더에 deploy/temporary.env가 없습니다.');
  const env = parseEnv(readFileSync(file, 'utf8'));
  const status = join(resolve(pc, env.RADIOMATE_STATE_DIR || 'deploy'), 'automation.json');
  if (existsSync(status) && JSON.parse(readFileSync(status, 'utf8')).enabled !== false) {
    throw Error('기존 PC의 자동 실행이 설정되어 있습니다. 먼저 운영 중인 방송을 확인하고 자동 실행을 중지하세요.');
  }
  const settings = {TOKEN_KEY: env.TOKEN_KEY, SPOON_REGION: env.SPOON_REGION || 'kr',
    SPOON_CLIENT_ID: env.SPOON_CLIENT_ID, SPOON_CLIENT_SECRET: env.SPOON_CLIENT_SECRET};
  return {dataDir: resolve(pc, env.DATA_DIR || 'data'), settings};
}

// 이전 코드를 명령행 인자나 셸 기록에 남기지 않는다. 화면에 표시할 필요가 없는 입력은 에코도 차단한다.
async function prompt(message, hide = false) {
  process.stderr.write(message);
  const output = hide ? new Writable({write(_chunk, _encoding, done) { done(); }}) : process.stderr;
  const lines = createInterface({input:process.stdin, output, terminal:!!process.stdin.isTTY, historySize:0});
  try {
    const answer = await new Promise((accept, reject) => {
      lines.once('line', accept);
      lines.once('close', () => reject(Error('입력이 취소되었습니다.')));
      lines.once('SIGINT', () => lines.close());
    });
    return answer.trim();
  } finally {
    lines.close();
    if (hide) process.stderr.write('\n');
  }
}

async function main() {
  process.umask(0o077);
  const [action, source, destination, ...extra] = process.argv.slice(2);
  if (+process.versions.node.split('.')[0] < 24) throw Error('Node.js 24 이상이 필요합니다.');
  try { await import('node:sqlite'); } catch { throw Error('node:sqlite가 있는 Node.js 24 이상을 설치하세요.'); }
  const {checkDevice, startDevice} = await import('./device-runtime.mjs');
  const {importDevice, exportDevice} = await import('./device-transfer.mjs');

  if (action === '--check' && !source) {
    console.log('기본 실행 환경 확인 완료. 계정 및 네트워크는 검사하지 않았습니다.');
    return;
  }
  if (!extra.length && ((action === 'pc' && !source) || (action === 'export' && source && destination) ||
                        (action === 'export-local' && source && !destination))) {
    // 더블클릭 실행 시 셸에서 경로를 해석하지 않고 여기서 직접 입력받는다.
    let path = source;
    if (action === 'pc') {
      path = (await prompt('기존 radio-mate-bot 폴더 경로 (끌어 놓기 가능) > ')).replace(/^"(.*)"$/, '$1');
      if (!path) throw Error('원래 PC 폴더가 필요합니다.');
    }
    const local = action === 'export-local' ? loadLocal() : fromPC(path);
    const target = action === 'pc' ? join(root, 'RadioMate.rmdevice') : resolve(destination || source);
    if (!target.endsWith('.rmdevice')) throw Error('새 전송 폴더 이름은 .rmdevice로 끝나야 합니다.');
    const {count} = checkDevice(local);
    console.log('승인된 방송 ' + count + '개의 DB·음성·앱 인증 정보를 본인 소유 기기로 이전합니다.');
    console.log('기존 서버를 먼저 멈추세요. 전송 폴더와 이전 코드는 따로 보관하고 타인과 공유하지 마세요.');
    if (await prompt('본인 기기로 옮기려면 YES 입력 > ') !== 'YES') throw Error('이전 파일을 만들지 않았습니다.');
    const code = randomBytes(16).toString('hex');
    exportDevice({...local, target, code});
    console.log('암호화된 폴더가 생성되었습니다. 다음 코드는 이 화면에서만 표시됩니다.');
    if (action === 'pc') console.log('설치 파일 옆의 RadioMate.rmdevice 폴더만 본인 기기로 옮기세요.');
    console.log(code.match(/.{4}/g).join('-'));
    return;
  }
  if (action === 'import' && source && !destination) {
    privateStorage();
    if (existsSync(state)) throw Error('기존 device-state를 덮어쓰지 않습니다. 새 폴더에 프로그램을 풀어 실행하세요.');
    const code = (await prompt('이전 코드 입력 (화면에 표시되지 않음) > ', true)).replace(/[-\s]/g, '').toLowerCase();
    if (!/^[a-f0-9]{32}$/.test(code)) throw Error('이전 코드 형식을 확인하세요.');
    importDevice({source: resolve(source), target: state, code});
    console.log('복원 완료. 원래 서버를 끈 뒤 start를 실행하세요. 현재 방송에 연결하지 않았습니다.');
    return;
  }
  if (action === 'check' && !source) {
    const info = checkDevice(loadLocal());
    console.log('저장된 방송 ' + info.count + '개, 지역 ' + info.region + '. 실제 Spoon 동의 상태는 실행 후 확인하세요.');
    return;
  }
  if (action === 'start' && !source) {
    const runtime = startDevice({...loadLocal(), onStatus: message => console.log(message)});
    console.log('기기에서 방송 연결을 시도합니다. 종료하려면 Ctrl+C를 누르세요.');
    let stopping = false;
    const shutdown = async () => {
      if (stopping) return;
      stopping = true;
      // 중지 후 재시작할 수 있도록 토큰 폐기 없이 연결과 DB만 닫는다.
      try { await runtime.stop(); console.log('기기 실행을 종료했습니다.'); }
      catch { console.error('종료 중 오류가 발생했습니다. 재실행 전 DB 상태를 확인하세요.'); process.exitCode = 1; }
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
    return;
  }
  throw Error('사용법: node tools/device.mjs --check | pc | export <기존PC폴더> <새폴더.rmdevice> | import <전송폴더> | check | start | export-local <새폴더.rmdevice>');
}

// 원본 JSON이나 인증값이 포함될 수 있는 구문 오류·시스템 예외는 콘솔에 출력하지 않는다.
main().catch(error => {
  const safe = error.constructor === Error && !error.code && /[가-힣]/.test(error.message);
  console.error(safe ? error.message : '처리할 수 없습니다. 설정·데이터·이전 코드와 폴더 접근 권한을 확인하세요.');
  process.exitCode = 1;
});
