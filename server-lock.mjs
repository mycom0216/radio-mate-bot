// 서버 재시작과 여러 컨테이너의 동시 기동을 구분한다.
// 기존 백업·PC 이전 도구가 읽는 server.lock(PID 숫자)은 그대로 유지한다.
import { DatabaseSync } from 'node:sqlite';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const busy = '같은 데이터 폴더를 사용하는 서버가 이미 실행 중입니다.';

export function acquireServerLock(directory) {
  // 새 컨테이너의 Node PID가 이전 컨테이너와 똑같이 1일 수 있다. PID만 비교하면
  // 강제 종료 후 남은 파일을 살아 있는 서버로 오인하거나, 두 서버를 동시에 시작할 수 있다.
  // 전용 파일의 SQLite 잠금은 동일 볼륨에서 프로세스마다 경쟁하며 비정상 종료 시 OS가 반환한다.
  // 업무 DB(studio.sqlite)에는 장시간 트랜잭션을 열지 않는다.
  const lease = new DatabaseSync(join(directory, 'server-lease.sqlite'));
  const marker = join(directory, 'server.lock');
  try {
    lease.exec('BEGIN EXCLUSIVE');
    if (existsSync(marker)) {
      const pid = Number(readFileSync(marker, 'utf8'));
      if (!Number.isSafeInteger(pid) || pid < 1) throw Error('서버 잠금 파일을 확인하세요.');
      if (pid !== process.pid) {
        // 기존 버전은 SQLite 잠금을 사용하지 않는다. 다른 PID가 살아 있으면 기존 서버를 존중한다.
        try {
          process.kill(pid, 0);
          throw Error(busy);
        } catch (err) {
          if (err.code !== 'ESRCH') throw err;
        }
      }
      unlinkSync(marker);
    }
    writeFileSync(marker, String(process.pid), {flag: 'wx', mode: 0o600});
  } catch (err) {
    lease.close();
    if (err.errcode === 5 || err.code === 'EEXIST') throw Error(busy);
    throw err;
  }

  let held = true;
  return function releaseServerLock() {
    if (!held) return;
    held = false;
    try {
      // 잠금을 반납하기 전에 자신의 표식만 제거한다. 다음 프로세스의 표식을 지우지 않는다.
      if (existsSync(marker) && readFileSync(marker, 'utf8') === String(process.pid)) unlinkSync(marker);
    } finally {
      lease.close();
    }
  };
}
