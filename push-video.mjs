// RadioMate 후원 순간 영상 녹화 패치를 적용하고 시험한 뒤 GitHub에 올립니다. (push-video.cmd가 실행합니다)
// 한글 안내와 모든 판단을 이 파일(Node)이 처리합니다. 윈도우 배치 파일은 한글이 줄 중간에서 잘리는 문제가 있어 영어 한 줄만 둡니다.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import readline from 'node:readline/promises';

const PATCH = 'capture-video.patch', EXPECTED = 22;
const MOD = ['README.md', 'capture-extension-zip.mjs', 'extensions/donation-capture/README.md', 'extensions/donation-capture/manifest.json', 'extensions/donation-capture/policy.mjs', 'extensions/donation-capture/popup.html', 'extensions/donation-capture/popup.mjs', 'extensions/donation-capture/worker.mjs', 'http-utils.mjs', 'public/app.js', 'public/privacy.html', 'public/style.css', 'screen-capture.mjs', 'server.mjs', 'test/capture-gallery-ui.test.mjs', 'test/capture-upload-worker.test.mjs', 'test/reply-speed.test.mjs'];
const NEW = ['extensions/donation-capture/offscreen.html', 'extensions/donation-capture/offscreen.mjs', 'test/capture-offscreen.test.mjs', 'test/capture-video-worker.test.mjs', 'test/capture-video.test.mjs'];

const say = (text = '') => console.log(text);
const git = (...args) => spawnSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const gitShow = (...args) => spawnSync('git', args, { stdio: 'inherit' }); // 화면에 그대로 보여 줌(로그인 창·진행 표시)
const lines = text => String(text || '').split(/\r?\n/).filter(Boolean);
class Stop extends Error {}
const stop = message => { throw new Stop(message); };

async function main() {
  say('===== RadioMate 후원 순간 영상 녹화 기능 적용 + GitHub 푸시 =====');
  if (!existsSync(PATCH)) stop(`${PATCH} 파일이 이 폴더에 없습니다. 같은 폴더에 넣고 다시 실행하세요.`);

  say('\n[1/6] 현재 상태 확인');
  const modified = () => lines(git('diff', '--name-only', 'HEAD').stdout);
  if (git('diff', '--quiet', 'HEAD').status !== 0) {
    // 작업 폴더에 수정이 남아 있습니다. 이 스크립트가 이전에 적용하다 멈춘 것이면 그 변경만 되돌립니다.
    const unexpected = modified().filter(file => !MOD.includes(file));
    const headHas = git('show', 'HEAD:screen-capture.mjs').stdout.includes('saveVideo');
    const worktreeHas = readFileSync('screen-capture.mjs', 'utf8').includes('saveVideo');
    if (unexpected.length || headHas || !worktreeHas) {
      say(unexpected.length ? `이 스크립트와 관계없는 수정: ${unexpected.join(', ')}` : '이 스크립트와 관계없는 수정이 있습니다.');
      say(git('status', '--short').stdout);
      stop('관계없는 수정은 건드리지 않고 멈춥니다. 위 목록을 알려 주세요.');
    }
    say('이전에 영상 녹화 패치를 적용하다 멈춘 변경이 남아 있습니다. (예: 테스트 실패로 중단됨)');
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const answer = (await rl.question('그 변경만 되돌리고 새 패치로 다시 적용할까요? (Y/N) ')).trim().toLowerCase();
    rl.close();
    if (answer !== 'y') stop('되돌리지 않아서 멈춥니다.');
    if (git('checkout', '--', ...MOD).status !== 0) stop('되돌리는 중 오류가 났습니다. git status 결과를 알려 주세요.');
    git('clean', '-fq', '--', ...NEW);
    if (git('diff', '--quiet', 'HEAD').status !== 0) stop('되돌린 뒤에도 수정이 남아 있습니다. git status 결과를 알려 주세요.');
    say('이전 변경을 되돌렸습니다.');
  }
  say(git('log', '--oneline', '-1').stdout.trim());
  const screen = readFileSync('screen-capture.mjs', 'utf8');
  if (!screen.includes('lastDonation')) stop('이전 단계가 아직 없습니다. push-capture2.cmd까지 올린 뒤 다시 실행하세요.');
  if (screen.includes('saveVideo')) { say('이미 적용되어 있습니다. 할 일이 없습니다.'); return; }

  say('\n[2/6] 패치를 적용할 수 있는지 확인');
  if (git('apply', '--check', PATCH).status !== 0) stop('패치가 맞지 않습니다. 이미 적용했거나 코드가 달라졌을 수 있으니 이 메시지를 알려 주세요.');
  if (git('apply', PATCH).status !== 0) stop('패치 적용에 실패했습니다.');

  say('\n[3/6] 자동 테스트 실행 - 3분 안팎 걸립니다');
  if (spawnSync(process.execPath, ['--test'], { stdio: 'inherit' }).status !== 0) {
    say('\n이 창을 닫지 말고 위의 실패 내용을 알려 주세요. 다시 실행하면 적용된 변경을 되돌린 뒤 새 패치로 이어갈 수 있습니다.');
    stop('테스트가 실패했습니다. 커밋과 푸시를 하지 않고 멈춥니다.');
  }

  say('\n[4/6] 변경한 파일만 추가 - 관계없는 파일은 건드리지 않습니다');
  if (git('add', '-u').status !== 0 || git('add', ...NEW).status !== 0) stop('파일을 추가하지 못했습니다.');

  say(`\n[5/6] 추가된 파일 확인 - ${EXPECTED}개여야 정상입니다`);
  const staged = lines(git('diff', '--cached', '--name-only').stdout);
  say(staged.join('\n'));
  if (staged.length !== EXPECTED) stop(`추가된 파일이 ${EXPECTED}개가 아닙니다(${staged.length}개). 커밋하지 않고 멈춥니다. 위 목록을 알려 주세요.`);
  if (git('diff', '--quiet').status !== 0) { say(git('status', '--short').stdout); stop('추가되지 않은 변경이 남아 있습니다. 커밋하지 않고 멈춥니다. 위 목록을 알려 주세요.'); }

  say('\n[6/6] 커밋과 GitHub 푸시 - 로그인 창이 뜨면 본인 계정으로 로그인하세요');
  if (gitShow('commit', '-m', 'feat: optional donation moment video recording in the extension, server storage with range playback and gallery player').status !== 0) stop('커밋에 실패했습니다.');
  if (gitShow('push', 'origin', 'main').status !== 0) stop('푸시에 실패했습니다. 위 메시지를 알려 주세요. 커밋은 내 PC에 남아 있습니다.');
  say('\n완료되었습니다. 이제 봇 서버를 다시 시작하고, 확장 프로그램 ZIP을 새로 받아 교체하세요. 버전이 1.3.0으로 바뀝니다.');
  say(git('log', '--oneline', '-1').stdout.trim());
}

main().catch(error => {
  say(`\n${error.message}`);
  say(error instanceof Stop ? '중단되었습니다. 위 메시지를 알려 주세요.' : '예상하지 못한 오류로 중단되었습니다. 위 내용을 그대로 알려 주세요.');
  process.exitCode = 1;
});
