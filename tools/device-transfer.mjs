// 운영자 소유 기기 사이에서만 사용하는 오프라인 이전 도구이다.
// 배포 ZIP이나 DJ 초대 링크에 이 폴더와 이전 코드를 넣지 않는다.
import { hkdfSync, randomBytes } from 'node:crypto';
import {
  constants, copyFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync
} from 'node:fs';
import { join, resolve } from 'node:path';
import { fullBackup, restoreBackup } from '../backup.mjs';
import { seal, unseal } from '../spoon.mjs';
import { checkDevice } from './device-runtime.mjs';

const fields = ['TOKEN_KEY', 'SPOON_REGION', 'SPOON_CLIENT_ID', 'SPOON_CLIENT_SECRET'];
const privateFile = { flag: 'wx', mode: 0o600 };
const invalidPackage = '이전 코드가 다르거나 이전 파일이 손상되었습니다.';
const maxSettingsBytes = 64 * 1024;

// 입력은 호출자가 randomBytes(16)으로 만든 일회용 난수다. 사람이 정한 암호에 사용하지 않는다.
// 기존 seal/unseal의 32바이트 키 규격에 맞추고, DJ 토큰을 봉인하는 운영 키와 용도를 분리한다.
function transferKey(code) {
  const hex = typeof code === 'string' ? code.replace(/[\s-]/g, '') : '';
  if (!/^[a-f0-9]{32}$/i.test(hex)) throw Error('이전 코드는 16진수 32자리여야 합니다.');
  return Buffer.from(hkdfSync('sha256', Buffer.from(hex, 'hex'), Buffer.alloc(0),
    'RadioMate device transfer v1', 32)).toString('hex');
}

// 기존 PC의 DATA_DIR, 프록시, 터널 키 등은 새 기기로 가져오지 않는다.
// 복원할 때에도 같은 목록으로 다시 걸러 임의 환경 변수나 경로가 실행 설정에 섞이지 않게 한다.
function deviceSettings(input) {
  if (!input || ![Object.prototype, null].includes(Object.getPrototypeOf(input))) {
    throw Error('운영 설정 객체가 필요합니다.');
  }
  const settings = {};
  for (const name of fields) {
    if (!Object.hasOwn(input, name) || typeof input[name] !== 'string' || !input[name].trim()) {
      throw Error(name + ' 설정을 확인하세요.');
    }
    settings[name] = input[name];
  }
  return settings;
}

// mkdir의 배타적 생성을 이용한다. 이미 존재하는 빈 디렉터리와 심볼릭 링크도 덮어쓰지 않는다.
// 작업 중 예외가 발생했을 때 이번 호출에서 만든 디렉터리만 정리한다.
function withNewDirectory(target, work) {
  const dir = resolve(target);
  try {
    mkdirSync(dir, { mode: 0o700 });
  } catch (error) {
    if (error.code === 'EEXIST') throw Error('대상은 존재하지 않는 새 폴더여야 합니다.');
    throw error;
  }
  try { return work(dir); }
  catch (error) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    throw error;
  }
}

// USB에 있는 이름이 예상 파일과 같아도 링크·장치 파일·과도하게 큰 파일이면 읽지 않는다.
function inputFile(dir, name, maxBytes) {
  const path = join(dir, name);
  const info = lstatSync(path, { throwIfNoEntry: false });
  if (!info?.isFile() || !info.size || info.size > maxBytes) throw Error(invalidPackage);
  return path;
}

/** 서버를 종료한 원본 기기에서 암호화된 이전 폴더 하나를 만든다. 반환값에 키나 DJ 정보는 없다. */
export function exportDevice({ dataDir, settings, target, code }) {
  const key = transferKey(code);
  const config = deviceSettings(settings);
  checkDevice({ dataDir, settings: config });
  // 전송마다 새 백업 키를 발급하고 이 키와 앱 설정을 한꺼번에 인증·암호화한다.
  // 같은 운영 DB를 두 번 내보내도 다른 묶음의 full.rmbak을 끼워 넣으면 복원 인증이 실패한다.
  const backupKey = randomBytes(32).toString('hex');
  const envelope = Buffer.from(seal({ version: 1, settings: config, backupKey }, key), 'base64');
  if (envelope.length > maxSettingsBytes) throw Error('운영 설정이 너무 큽니다.');

  return withNewDirectory(target, dir => {
    // fullBackup은 출력 폴더에 임시 SQLite 사본을 쓴다. 평문 사본이 이동식 매체에
    // 기록되지 않도록 원본 기기에서 먼저 백업하고 실제 복원 가능 여부도 검증한다.
    const stage = mkdtempSync(join(dataDir, '.device-export-'));
    try {
      const archive = join(stage, 'full.rmbak');
      const result = fullBackup(dataDir, archive, backupKey);
      restoreBackup(archive, join(stage, 'verify'), backupKey);
      copyFileSync(archive, join(dir, 'full.rmbak'), constants.COPYFILE_EXCL);
      writeFileSync(join(dir, 'settings.bin'), envelope, privateFile);
      return result;
    } finally {
      rmSync(stage, { recursive: true, force: true, maxRetries: 3 });
    }
  });
}

/** 새 기기의 비공개 경로에만 복원한다. 자료 검증이 끝난 뒤 실행에 필요한 설정을 마지막에 쓴다. */
export function importDevice({ source, target, code }) {
  const key = transferKey(code);
  const dir = resolve(source);
  if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) throw Error(invalidPackage);
  const encrypted = readFileSync(inputFile(dir, 'settings.bin', maxSettingsBytes));
  // fullBackup은 압축 전 JSON을 512 MiB로 제한한다. 압축 헤더와 최악의 오버헤드를 허용한다.
  const archive = inputFile(dir, 'full.rmbak', 514 * 1024 * 1024);
  let decoded;
  try { decoded = unseal(encrypted.toString('base64'), key); }
  catch { throw Error(invalidPackage); }
  if (decoded?.version !== 1 || typeof decoded.backupKey !== 'string' ||
      !/^[a-f0-9]{64}$/.test(decoded.backupKey)) throw Error(invalidPackage);
  const settings = deviceSettings(decoded.settings);
  return withNewDirectory(target, dest => {
    const dataDir = join(dest, 'data');
    let result;
    try { result = restoreBackup(archive, dataDir, decoded.backupKey); }
    catch (error) {
      // 디스크 부족 등 파일 시스템 오류는 원인을 알 수 있도록 보존한다.
      if (error.syscall) throw error;
      throw Error(invalidPackage);
    }
    checkDevice({ dataDir, settings });
    writeFileSync(join(dest, 'settings.json'), JSON.stringify(settings), privateFile);
    return result;
  });
}
