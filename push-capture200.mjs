// RadioMate 화면 캡처 기준 200스푼 패치를 적용하고 시험한 뒤 GitHub에 올립니다. (push-capture200.cmd가 실행합니다)
// 한글 안내와 모든 판단을 이 파일(Node)이 처리합니다. 윈도우 배치 파일은 한글이 줄 중간에서 잘리는 문제가 있어 영어 한 줄만 둡니다.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import readline from 'node:readline/promises';

const PATCH = 'capture-200.patch', EXPECTED = 7;
// 적용할 패치 목록: 각 패치는 이미 적용되어 있으면 건너뜁니다. (done이 true면 적용됨)
const PATCHES = [
  { file: 'capture-200.patch', done: () => String(readFileSync('core.mjs', 'utf8')).includes('screenCaptureMinApplied') },
  { file: 'ai-latency-fix.patch', done: () => String(readFileSync('test/ai-latency.test.mjs', 'utf8')).includes('command < ai') },
];
const COMMIT_MESSAGE = '화면 자동 캡처 기준을 300스푼에서 200스푼으로 낮춤';
const OLD_MESSAGE_HINT = '\u0000없음'; // 이 도구는 영어 메시지를 쓴 적이 없어 메시지 교체 기능은 쓰이지 않습니다
const MOD = ['README.md', 'core.mjs', 'public/app.js', 'screen-capture.mjs', 'test/capture-diagnostics.test.mjs', 'test/screen-capture-min.test.mjs', 'test/ai-latency.test.mjs'];
const NEW = [];

const say = (text = '') => console.log(text);
const git = (...args) => spawnSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const gitShow = (...args) => spawnSync('git', args, { stdio: 'inherit' }); // 화면에 그대로 보여 줌(로그인 창·진행 표시)
const lines = text => String(text || '').split(/\r?\n/).filter(Boolean);
// 커밋 메시지는 UTF-8 파일로 넘겨(-F) 윈도우 콘솔 글자 깨짐과 무관하게 한글이 그대로 저장되게 합니다.
function commitWithMessage(extraArgs = []) {
  const file = '.commit-message.tmp';
  writeFileSync(file, COMMIT_MESSAGE + '\n', 'utf8');
  try { return gitShow('commit', '-F', file, ...extraArgs); } finally { rmSync(file, { force: true }); }
}
class Stop extends Error {}
const stop = message => { throw new Stop(message); };

async function main() {
  say('===== RadioMate 화면 캡처 기준 200스푼 적용 + GitHub 푸시 =====');
  for (const patch of PATCHES) if (!existsSync(patch.file)) stop(`${patch.file} 파일이 이 폴더에 없습니다. 같은 폴더에 넣고 다시 실행하세요.`);

  say('\n[1/6] 현재 상태 확인');
  const modified = () => lines(git('diff', '--name-only', 'HEAD').stdout);
  const has = (text, key) => String(text || '').includes(key);
  let alreadyApplied = false; // 패치가 작업 폴더에 이미 적용된(아직 커밋 전) 상태
  if (git('diff', '--quiet', 'HEAD').status !== 0) {
    const unexpected = modified().filter(file => !MOD.includes(file));
    const headHas = has(git('show', 'HEAD:core.mjs').stdout, 'screenCaptureMinApplied');
    const worktreeHas = has(readFileSync('core.mjs', 'utf8'), 'screenCaptureMinApplied');
    if (unexpected.length || headHas || !worktreeHas) {
      say(unexpected.length ? `이 스크립트와 관계없는 수정: ${unexpected.join(', ')}` : '이 스크립트와 관계없는 수정이 있습니다.');
      say(git('status', '--short').stdout);
      stop('관계없는 수정은 건드리지 않고 멈춥니다. 위 목록을 알려 주세요.');
    }
    say('캡처 기준 변경이 이미 적용되어 있고 아직 커밋하기 전입니다. 되돌리지 않고 그대로 시험한 뒤 커밋합니다.');
    alreadyApplied = true;
  }
  say(git('log', '--oneline', '-1').stdout.trim());
  const core = readFileSync('core.mjs', 'utf8');
  if (!has(core, 'screenCaptureMin')) stop('이 저장소에 화면 캡처 기준 설정이 없습니다. 이전 단계가 먼저 필요합니다. 이 메시지를 알려 주세요.');
  if (!alreadyApplied && has(core, 'screenCaptureMinApplied')) {
    // 이미 커밋된 상태: 아직 올리지 않은 커밋이면 메시지를 바꿔(필요할 때) 푸시하고, 이미 올라갔으면 아무것도 하지 않습니다.
    git('fetch', 'origin');
    const ahead = Number(git('rev-list', '--count', 'origin/main..HEAD').stdout.trim() || 0);
    const lastMessage = git('log', '-1', '--format=%s').stdout.trim();
    if (!ahead) { say(`이미 GitHub에 올라가 있습니다. (마지막 커밋: ${lastMessage})`); if (has(lastMessage, OLD_MESSAGE_HINT)) say('올라간 커밋 메시지는 이미 공개된 기록이라 바꾸지 않았습니다. 기록을 다시 쓰는 강제 푸시는 위험해서 하지 않습니다.'); return; }
    say(`아직 GitHub에 올리지 않은 커밋이 ${ahead}개 있습니다. (마지막: ${lastMessage})`);
    if (ahead === 1 && has(lastMessage, OLD_MESSAGE_HINT)) {
      say('\n커밋 메시지를 요청하신 한글 메시지로 바꾸고 푸시합니다.');
      if (commitWithMessage(['--amend']).status !== 0) stop('커밋 메시지를 바꾸지 못했습니다.');
    }
    say('\n[6/6] GitHub 푸시 - 로그인 창이 뜨면 본인 계정으로 로그인하세요');
    if (gitShow('push', 'origin', 'main').status !== 0) stop('푸시에 실패했습니다. 위 메시지를 알려 주세요. 커밋은 내 PC에 남아 있습니다.');
    say('\n완료되었습니다.'); say(git('log', '--oneline', '-1').stdout.trim()); return;
  }

  say('\n[2/6] 패치를 적용할 수 있는지 확인');
  for (const patch of PATCHES) {
    if (patch.done()) { say(`이미 적용되어 있어 건너뜁니다: ${patch.file}`); continue; }
    if (git('apply', '--check', patch.file).status !== 0) stop(`${patch.file} 패치가 맞지 않습니다. 이 메시지를 알려 주세요.`);
    if (git('apply', patch.file).status !== 0) stop(`${patch.file} 패치 적용에 실패했습니다.`);
    say(`적용했습니다: ${patch.file}`);
  }

  say('\n[3/6] 자동 테스트 실행 - 3분 안팎 걸립니다');
  if (spawnSync(process.execPath, ['--test'], { stdio: 'inherit' }).status !== 0) {
    say('\n이 창을 닫지 말고 위의 실패 내용을 알려 주세요. 다시 실행하면 적용된 변경을 되돌린 뒤 새 패치로 이어갈 수 있습니다.');
    stop('테스트가 실패했습니다. 커밋과 푸시를 하지 않고 멈춥니다.');
  }

  say('\n[4/6] 변경한 파일만 추가 - 관계없는 파일은 건드리지 않습니다');
  if (git('add', '-u').status !== 0) stop('파일을 추가하지 못했습니다.');

  say(`\n[5/6] 추가된 파일 확인 - ${EXPECTED}개여야 정상입니다`);
  const staged = lines(git('diff', '--cached', '--name-only').stdout);
  say(staged.join('\n'));
  if (staged.length !== EXPECTED) stop(`추가된 파일이 ${EXPECTED}개가 아닙니다(${staged.length}개). 커밋하지 않고 멈춥니다. 위 목록을 알려 주세요.`);
  if (git('diff', '--quiet').status !== 0) { say(git('status', '--short').stdout); stop('추가되지 않은 변경이 남아 있습니다. 커밋하지 않고 멈춥니다. 위 목록을 알려 주세요.'); }

  say('\n[6/6] 커밋과 GitHub 푸시 - 로그인 창이 뜨면 본인 계정으로 로그인하세요');
  if (commitWithMessage().status !== 0) stop('커밋에 실패했습니다.');
  if (gitShow('push', 'origin', 'main').status !== 0) stop('푸시에 실패했습니다. 위 메시지를 알려 주세요. 커밋은 내 PC에 남아 있습니다.');
  say('\n완료되었습니다. 이제 봇 서버를 다시 시작하세요. 다시 시작하면 예전 기본값(300)을 쓰던 방도 200스푼으로 바뀝니다.');
  say(git('log', '--oneline', '-1').stdout.trim());
}

main().catch(error => {
  say(`\n${error.message}`);
  say(error instanceof Stop ? '중단되었습니다. 위 메시지를 알려 주세요.' : '예상하지 못한 오류로 중단되었습니다. 위 내용을 그대로 알려 주세요.');
  process.exitCode = 1;
});
