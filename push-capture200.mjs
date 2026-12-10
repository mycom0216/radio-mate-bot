// RadioMate 화면 캡처 기준 200스푼 패치를 적용하고 시험한 뒤 GitHub에 올립니다. (push-capture200.cmd가 실행합니다)
// 한글 안내와 모든 판단을 이 파일(Node)이 처리합니다. 윈도우 배치 파일은 한글이 줄 중간에서 잘리는 문제가 있어 영어 한 줄만 둡니다.
// ----- 사용법 / 동작 요약 -----
// 실행: 저장소 루트에서 `node push-capture200.mjs` (보통 해당 .cmd 파일을 더블클릭). 패치 파일이 현재 폴더에 있어야 합니다.
// 흐름: [1/6] 작업 폴더 상태 확인 -> [2/6] 패치 검사·적용 -> [3/6] node --test 전체 테스트 -> [4/6] git add -u -> [5/6] 스테이징 파일 수 검증 -> [6/6] 커밋 + git push origin main.
// 출력: 단계별 한글 진행 안내를 콘솔에 출력. 실패 시 '중단되었습니다' 안내와 함께 종료 코드 1.
// 부작용: 작업 폴더 파일 수정(패치 적용), git commit, GitHub 푸시(네트워크). 테스트 실패·파일 수 불일치 때는 커밋/푸시를 하지 않습니다.
// 필요: git이 PATH에 있고 GitHub 인증(로그인)이 되어 있어야 푸시됩니다. 이 스크립트는 토큰·비밀값을 읽거나 출력하지 않습니다.
// 이 패치: 화면 자동 캡처 기준을 300스푼에서 200스푼으로 낮춥니다. 패치 2개(capture-200.patch, ai-latency-fix.patch)를 순서대로 적용합니다(7개 파일).
// 특징: 패치 2개를 각각 'done()' 검사로 중복 적용을 피하며, 이미 커밋만 되고 푸시 안 된 경우에도 이어서 푸시합니다. 재시작하면 예전 기본값(300)을 쓰던 방도 200으로 바뀝니다.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import readline from 'node:readline/promises';

// PATCH: 적용할 패치 파일 이름(현재 폴더). EXPECTED: 커밋 직전 스테이징돼 있어야 하는 파일 개수(5단계 검증값). 패치 내용이 바뀌면 이 숫자도 맞춰야 합니다.
const PATCH = 'capture-200.patch', EXPECTED = 7;
// 적용할 패치 목록: 각 패치는 이미 적용되어 있으면 건너뜁니다. (done이 true면 적용됨)
// PATCHES: 적용할 패치 목록. done()이 true면 그 패치는 이미 적용된 것으로 보고 건너뜁니다(표식 문자열을 파일에서 찾음). 참고: 위 const PATCH 값은 이 파일에서 직접 쓰이지 않고 PATCHES가 실제로 쓰입니다.
const PATCHES = [
  { file: 'capture-200.patch', done: () => String(readFileSync('core.mjs', 'utf8')).includes('screenCaptureMinApplied') },
  { file: 'ai-latency-fix.patch', done: () => String(readFileSync('test/ai-latency.test.mjs', 'utf8')).includes('command < ai') },
];
// COMMIT_MESSAGE: 6단계에서 쓰는 커밋 메시지(한글). commitWithMessage가 UTF-8 파일로 넘깁니다.
const COMMIT_MESSAGE = '화면 자동 캡처 기준을 300스푼에서 200스푼으로 낮춤';
// OLD_MESSAGE_HINT: 예전 커밋 메시지를 식별하는 표식. 값이 '\u0000없음'(NUL 문자 포함)이라 실제 메시지와 일치할 수 없어, 현재는 메시지 교체(--amend) 경로가 사실상 동작하지 않습니다.
const OLD_MESSAGE_HINT = '\u0000없음'; // 이 도구는 영어 메시지를 쓴 적이 없어 메시지 교체 기능은 쓰이지 않습니다
// MOD: 이 패치가 '수정'하는 기존 파일 목록. 1단계의 '관계없는 수정' 판별 기준입니다(이 스크립트는 자동 되돌리기를 하지 않습니다).
const MOD = ['README.md', 'core.mjs', 'public/app.js', 'screen-capture.mjs', 'test/capture-diagnostics.test.mjs', 'test/screen-capture-min.test.mjs', 'test/ai-latency.test.mjs'];
// NEW: 이 패치가 '새로 만드는' 파일 목록(이 패치는 새 파일이 없어 빈 배열).
const NEW = [];

// 콘솔 보조 함수 모음.
// say: 사용자에게 보이는 안내 출력(console.log). 이 스크립트의 모든 한글 안내는 이 함수를 거칩니다.
// git: git 명령을 실행하고 stdout/stderr를 문자열로 '캡처'합니다(화면에는 안 보임). 결과는 .status(0=성공)와 .stdout으로 판단합니다.
// gitShow: git 명령의 출력을 화면에 그대로 연결합니다. 로그인 창, 진행률 표시가 필요한 commit/push에만 씁니다.
// lines: 여러 줄 문자열을 빈 줄 없는 줄 배열로 바꿉니다(윈도우 \r\n, 유닉스 \n 모두 처리).
const say = (text = '') => console.log(text);
const git = (...args) => spawnSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const gitShow = (...args) => spawnSync('git', args, { stdio: 'inherit' }); // 화면에 그대로 보여 줌(로그인 창·진행 표시)
const lines = text => String(text || '').split(/\r?\n/).filter(Boolean);
// 커밋 메시지는 UTF-8 파일로 넘겨(-F) 윈도우 콘솔 글자 깨짐과 무관하게 한글이 그대로 저장되게 합니다.
// commitWithMessage(extraArgs): 임시 파일 .commit-message.tmp 에 메시지를 쓰고 git commit -F 로 커밋한 뒤 파일을 반드시 삭제(finally)합니다. extraArgs 예: ['--amend'].
function commitWithMessage(extraArgs = []) {
  const file = '.commit-message.tmp';
  writeFileSync(file, COMMIT_MESSAGE + '\n', 'utf8');
  try { return gitShow('commit', '-F', file, ...extraArgs); } finally { rmSync(file, { force: true }); }
}
// Stop: '예상된 중단'(상태가 맞지 않음, 테스트 실패 등)을 나타내는 오류. 맨 아래 main().catch가 일반 오류와 구분해 안내 문구를 다르게 출력합니다.
class Stop extends Error {}
// stop(message): Stop 오류를 던져 main()을 즉시 끝냅니다. 중단 시점 이후의 커밋·푸시는 실행되지 않습니다.
const stop = message => { throw new Stop(message); };

// main: 6단계 순서(상태 확인 -> 패치 확인·적용 -> 테스트 -> add -> 파일 수 검증 -> 커밋·푸시)로 진행합니다.
// 각 단계는 조건이 맞지 않으면 stop()으로 즉시 멈추므로, 중간에 실패해도 그 뒤 단계(특히 push)는 절대 실행되지 않습니다.
async function main() {
  say('===== RadioMate 화면 캡처 기준 200스푼 적용 + GitHub 푸시 =====');
  // 목록의 모든 패치 파일이 폴더에 있는지 먼저 확인합니다.
  for (const patch of PATCHES) if (!existsSync(patch.file)) stop(`${patch.file} 파일이 이 폴더에 없습니다. 같은 폴더에 넣고 다시 실행하세요.`);

  // [1단계] 작업 폴더가 깨끗한지, 이전 실행이 남긴 변경이 있는지 확인합니다.
  say('\n[1/6] 현재 상태 확인');
  // modified: HEAD 대비 수정된 파일 이름 목록(git diff --name-only HEAD).
  const modified = () => lines(git('diff', '--name-only', 'HEAD').stdout);
  // has(text,key): text에 key 문자열이 들어 있는지(null 안전).
  const has = (text, key) => String(text || '').includes(key);
  // alreadyApplied=true 이면 '패치는 적용됐지만 아직 커밋 전' 상태 -> 2단계 패치 적용을 건너뛰고 바로 테스트 후 커밋합니다.
  let alreadyApplied = false; // 패치가 작업 폴더에 이미 적용된(아직 커밋 전) 상태
  // git diff --quiet 는 수정이 없으면 0, 있으면 1을 돌려줍니다. 즉 status!==0 이면 '커밋 안 된 수정이 있다'는 뜻입니다.
  if (git('diff', '--quiet', 'HEAD').status !== 0) {
    // unexpected: 이 패치(MOD 목록)와 무관한 수정 파일. 사용자의 다른 작업을 실수로 덮어쓰거나 커밋하지 않기 위한 안전장치입니다.
    const unexpected = modified().filter(file => !MOD.includes(file));
    // headHas: 이미 커밋된 HEAD에 패치 표식 문자열이 들어 있는지(= 패치가 이미 커밋됨).
    const headHas = has(git('show', 'HEAD:core.mjs').stdout, 'screenCaptureMinApplied');
    // worktreeHas: 작업 폴더 파일에 표식 문자열이 있는지(= 패치가 적용된 상태). 표식 문자열은 패치가 추가하는 코드/문구입니다.
    const worktreeHas = has(readFileSync('core.mjs', 'utf8'), 'screenCaptureMinApplied');
    // 무관한 수정이 있거나, 이미 커밋됐거나, 패치 흔적이 없으면 '이 스크립트가 남긴 변경'이 아니므로 건드리지 않고 멈춥니다.
    if (unexpected.length || headHas || !worktreeHas) {
      say(unexpected.length ? `이 스크립트와 관계없는 수정: ${unexpected.join(', ')}` : '이 스크립트와 관계없는 수정이 있습니다.');
      say(git('status', '--short').stdout);
      stop('관계없는 수정은 건드리지 않고 멈춥니다. 위 목록을 알려 주세요.');
    }
    say('캡처 기준 변경이 이미 적용되어 있고 아직 커밋하기 전입니다. 되돌리지 않고 그대로 시험한 뒤 커밋합니다.');
    // 패치 흔적이 작업 폴더에만 있고 아직 커밋 전이므로 되돌리지 않고 그대로 이어갑니다(이 스크립트는 되돌리기 기능이 없음).
    alreadyApplied = true;
  }
  // 현재 HEAD 커밋을 한 줄로 보여 줘서, 사용자가 어느 버전에 패치하는지 확인할 수 있게 합니다.
  say(git('log', '--oneline', '-1').stdout.trim());
  // core.mjs에 screenCaptureMin 설정이 있는지 확인(없으면 선행 단계 필요). 이미 커밋된 상태(표식 screenCaptureMinApplied 포함)면 푸시 여부만 확인하는 분기로 갑니다.
  const core = readFileSync('core.mjs', 'utf8');
  if (!has(core, 'screenCaptureMin')) stop('이 저장소에 화면 캡처 기준 설정이 없습니다. 이전 단계가 먼저 필요합니다. 이 메시지를 알려 주세요.');
  if (!alreadyApplied && has(core, 'screenCaptureMinApplied')) {
    // 이미 커밋된 상태: 아직 올리지 않은 커밋이면 메시지를 바꿔(필요할 때) 푸시하고, 이미 올라갔으면 아무것도 하지 않습니다.
    // 이미 커밋된 경우: GitHub에 올라갔는지 알기 위해 원격 최신 정보를 가져옵니다(네트워크 사용, 파일은 안 바뀜).
    git('fetch', 'origin');
    // ahead: origin/main 에는 없고 내 HEAD에만 있는 커밋 수(= 아직 푸시 안 한 커밋). 0이면 이미 올라간 것입니다.
    const ahead = Number(git('rev-list', '--count', 'origin/main..HEAD').stdout.trim() || 0);
    const lastMessage = git('log', '-1', '--format=%s').stdout.trim();
    // 이미 올라갔으면 할 일이 없습니다. 공개된 기록을 바꾸는 강제 푸시는 위험해서 하지 않습니다.
    if (!ahead) { say(`이미 GitHub에 올라가 있습니다. (마지막 커밋: ${lastMessage})`); if (has(lastMessage, OLD_MESSAGE_HINT)) say('올라간 커밋 메시지는 이미 공개된 기록이라 바꾸지 않았습니다. 기록을 다시 쓰는 강제 푸시는 위험해서 하지 않습니다.'); return; }
    say(`아직 GitHub에 올리지 않은 커밋이 ${ahead}개 있습니다. (마지막: ${lastMessage})`);
    // 올리지 않은 커밋이 1개이고 메시지가 옛 표식과 같을 때만 메시지를 고쳐 다시 커밋(--amend)합니다. (위 OLD_MESSAGE_HINT 참고)
    if (ahead === 1 && has(lastMessage, OLD_MESSAGE_HINT)) {
      say('\n커밋 메시지를 요청하신 한글 메시지로 바꾸고 푸시합니다.');
      if (commitWithMessage(['--amend']).status !== 0) stop('커밋 메시지를 바꾸지 못했습니다.');
    }
    // [6단계] 커밋 후 origin main 으로 푸시합니다. 푸시 실패 시에도 커밋은 로컬에 남으므로 네트워크/로그인 문제를 해결하고 다시 push 하면 됩니다.
    say('\n[6/6] GitHub 푸시 - 로그인 창이 뜨면 본인 계정으로 로그인하세요');
    // GitHub로 실제 업로드(네트워크 사용). 로그인 창이 뜰 수 있습니다.
    if (gitShow('push', 'origin', 'main').status !== 0) stop('푸시에 실패했습니다. 위 메시지를 알려 주세요. 커밋은 내 PC에 남아 있습니다.');
    say('\n완료되었습니다.'); say(git('log', '--oneline', '-1').stdout.trim()); return;
  }

  // [2단계] 패치가 현재 코드에 깔끔하게 맞는지 먼저 검사(--check, 파일은 안 바뀜)한 뒤 실제로 적용합니다.
  say('\n[2/6] 패치를 적용할 수 있는지 확인');
  // 각 패치를 '이미 적용됨 확인 -> --check -> 적용' 순서로 처리합니다. 하나라도 안 맞으면 멈춥니다(앞서 적용한 패치는 작업 폴더에 남습니다).
  for (const patch of PATCHES) {
    if (patch.done()) { say(`이미 적용되어 있어 건너뜁니다: ${patch.file}`); continue; }
    if (git('apply', '--check', patch.file).status !== 0) stop(`${patch.file} 패치가 맞지 않습니다. 이 메시지를 알려 주세요.`);
    if (git('apply', patch.file).status !== 0) stop(`${patch.file} 패치 적용에 실패했습니다.`);
    say(`적용했습니다: ${patch.file}`);
  }

  // [3단계] 전체 자동 테스트(node --test, 실행 중인 Node 그대로). 실패하면 커밋·푸시 없이 멈춥니다. 변경은 작업 폴더에 남고, 재실행하면 '이미 적용됨' 상태로 인식해 그대로 테스트부터 이어갑니다.
  say('\n[3/6] 자동 테스트 실행 - 3분 안팎 걸립니다');
  // 테스트 출력은 화면에 그대로 보입니다(stdio inherit). 종료 코드 0이 아니면 실패로 봅니다.
  if (spawnSync(process.execPath, ['--test'], { stdio: 'inherit' }).status !== 0) {
    say('\n이 창을 닫지 말고 위의 실패 내용을 알려 주세요. 다시 실행하면 적용된 변경을 되돌린 뒤 새 패치로 이어갈 수 있습니다.');
    stop('테스트가 실패했습니다. 커밋과 푸시를 하지 않고 멈춥니다.');
  }

  // [4단계] git add -u 는 이미 추적 중인 파일의 수정만 스테이징합니다. 관계없는 새 파일은 자동으로 포함되지 않습니다.
  say('\n[4/6] 변경한 파일만 추가 - 관계없는 파일은 건드리지 않습니다');
  if (git('add', '-u').status !== 0) stop('파일을 추가하지 못했습니다.');

  // [5단계] 스테이징된 파일 수가 EXPECTED와 같은지 검증합니다. 다르면 엉뚱한 파일이 섞였거나 패치가 덜 적용된 것이므로 커밋하지 않습니다.
  say(`\n[5/6] 추가된 파일 확인 - ${EXPECTED}개여야 정상입니다`);
  const staged = lines(git('diff', '--cached', '--name-only').stdout);
  say(staged.join('\n'));
  if (staged.length !== EXPECTED) stop(`추가된 파일이 ${EXPECTED}개가 아닙니다(${staged.length}개). 커밋하지 않고 멈춥니다. 위 목록을 알려 주세요.`);
  // add 되지 않고 남은 수정(= 스테이징 범위 밖 변경)이 있으면 커밋 내용이 의도와 달라질 수 있어 멈춥니다.
  if (git('diff', '--quiet').status !== 0) { say(git('status', '--short').stdout); stop('추가되지 않은 변경이 남아 있습니다. 커밋하지 않고 멈춥니다. 위 목록을 알려 주세요.'); }

  say('\n[6/6] 커밋과 GitHub 푸시 - 로그인 창이 뜨면 본인 계정으로 로그인하세요');
  if (commitWithMessage().status !== 0) stop('커밋에 실패했습니다.');
  if (gitShow('push', 'origin', 'main').status !== 0) stop('푸시에 실패했습니다. 위 메시지를 알려 주세요. 커밋은 내 PC에 남아 있습니다.');
  say('\n완료되었습니다. 이제 봇 서버를 다시 시작하세요. 다시 시작하면 예전 기본값(300)을 쓰던 방도 200스푼으로 바뀝니다.');
  say(git('log', '--oneline', '-1').stdout.trim());
}

// main()에서 던진 오류를 처리합니다. Stop(예상된 중단)과 그 밖의 예상 못 한 오류를 구분해 안내하고, 종료 코드를 1로 설정해 .cmd 등 호출자가 실패를 알 수 있게 합니다.
main().catch(error => {
  say(`\n${error.message}`);
  say(error instanceof Stop ? '중단되었습니다. 위 메시지를 알려 주세요.' : '예상하지 못한 오류로 중단되었습니다. 위 내용을 그대로 알려 주세요.');
  process.exitCode = 1;
});
