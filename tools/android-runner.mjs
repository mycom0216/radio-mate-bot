// 운영자 앱이 실행하는 자식 프로세스. 앱과의 통신은 파이프 두 개뿐이다.
// stdout에는 정해진 상태 한 줄만 쓰고 DB·키·토큰·파일명·원문 오류를 출력하지 않는다.
import {randomBytes} from 'node:crypto';
import {lstatSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {isAbsolute, join} from 'node:path';
import {createInterface} from 'node:readline';
import {setTimeout as wait} from 'node:timers/promises';

function emit(message) {
  if (!process.stdout.destroyed) process.stdout.write(message + '\n');
}

function loadState(state) {
  const dataDir = join(state, 'data');
  const file = join(state, 'settings.json');
  // 파일 선택기에서 받은 이름이나 경로로 DB를 열지 않는다. 앱 내부의 고정된 하위 경로만 사용한다.
  if (!lstatSync(state).isDirectory() || !lstatSync(dataDir).isDirectory()) throw Error();
  const info = lstatSync(file);
  if (!info.isFile() || info.size > 65536) throw Error();
  return {dataDir, settings: JSON.parse(readFileSync(file, 'utf8'))};
}

async function readCode() {
  // 코드가 프로세스 목록이나 로그에 노출되지 않도록 명령행 인자·환경변수를 받지 않는다.
  // 앱이 개행 후에도 입력 파이프를 열어 놓을 수 있어 EOF를 무조건 기다리지 않는다.
  let line = '';
  for await (const chunk of process.stdin) {
    line += chunk.toString('utf8');
    if (line.length > 34) throw Error();
    if (line.includes('\n')) break;
  }
  if (!/^[a-f0-9]{32}(?:\r?\n)?$/i.test(line)) throw Error();
  return line.slice(0, 32);
}

async function run(options, startDevice) {
  // 서비스가 명시적으로 중지하거나 앱이 사라져 입력 파이프가 닫히면 같은 종료 절차를 밟는다.
  const input = createInterface({input: process.stdin, terminal: false});
  const {promise: stopped, resolve: finish} = Promise.withResolvers();
  const stop = () => finish();
  input.on('line', line => { if (line === 'stop') stop(); });
  input.on('close', stop);
  process.stdin.on('error', stop);
  process.stdout.on('error', stop);
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  let runtime;
  let closing = false;
  try {
    runtime = startDevice({...options, onStatus: message => {
      if (!closing) emit('STATUS ' + message.replace(/[\r\n]/g, ' '));
    }});
    await stopped;
  } finally {
    closing = true;
    input.close();
    process.stdin.destroy();
    try {
      // 토큰 갱신과 발송 결과가 저장된 후에만 앱에 종료 완료를 알린다.
      await runtime?.stop();
    } finally {
      process.off('SIGTERM', stop);
      process.off('SIGINT', stop);
    }
  }
  emit('STOPPED');
}

// APK 자가 진단용. 운영 DB와 이전 폴더는 열지 않으며 실제 API를 부르는 경로도 없다.
// 가짜 DJ 중 한 명은 토큰 갱신을 거치고 다른 한 명은 유효한 기존 토큰으로 들어온다.
async function selftest(home, startDevice) {
  const {Store} = await import('../core.mjs');
  const {seal, unseal} = await import('../spoon.mjs');
  const dataDir = mkdtempSync(join(home, '.android-selftest-'));
  const file = join(dataDir, 'studio.sqlite');
  const settings = {TOKEN_KEY: randomBytes(32).toString('hex'), SPOON_REGION: 'kr',
    SPOON_CLIENT_ID: 'offline-id', SPOON_CLIENT_SECRET: 'offline-secret'};
  const originalFetch = globalThis.fetch;
  const replies = new Set();
  const streams = new Set();
  let refreshed = false;
  let runtime;
  try {
    const store = new Store(file);
    try {
      for (const room of ['one', 'two']) {
        store.create(room, '모의 방송');
        const token = room === 'one' ? {refresh_token:'offline-refresh', expiresAt:0}
          : {access_token:'two', expiresAt:Date.now()+3600000};
        store.db.prepare('INSERT INTO tokens VALUES (?,?)').run(room, seal(token, settings.TOKEN_KEY));
      }
    } finally { store.db.close(); }

    // 일치하지 않는 모든 요청도 로컬에서 거절한다. 원래 fetch는 호출하지 않는다.
    globalThis.fetch = async (url, init) => {
      const base = 'https://kr-openapi.spooncast.net/v1/';
      if (url === base + 'oauth/token' && init.body.get('grant_type') === 'refresh_token' &&
          init.body.get('refresh_token') === 'offline-refresh') {
        refreshed = true;
        return Response.json({access_token:'one', refresh_token:'rotated', expires_in:3600});
      }
      const auth = init.headers.Authorization;
      if (!['Bearer one', 'Bearer two'].includes(auth)) throw Error();
      const nickname = auth === 'Bearer one' ? '청취자A' : '청취자B';
      if (url === base + 'live/events') {
        streams.add(auth);
        const event = {user:{id:'listener', nickname}, message:'!내정보 생성', sentTime:Date.now()};
        return new Response(new ReadableStream({start(controller) {
          init.signal.addEventListener('abort', () => {
            streams.delete(auth);
            controller.close();
          }, {once:true});
          const block = 'id: first\nevent: chat\ndata: ' + JSON.stringify(event) + '\n\n';
          controller.enqueue(new TextEncoder().encode(block));
        }}));
      }
      if (url === base + 'live/chat' && JSON.parse(init.body).message.includes(nickname)) {
        replies.add(auth);
        return new Response(null, {status:204});
      }
      throw Error();
    };

    runtime = startDevice({dataDir, settings});
    for (let i = 0; i < 400 && replies.size < 2; i++) await wait(20);
    if (replies.size !== 2 || streams.size !== 2 || !refreshed) throw Error();
    await runtime.stop();
    if (streams.size) throw Error();
    const reopened = new Store(file);
    try {
      const row = reopened.db.prepare('SELECT data FROM tokens WHERE room=?').get('one');
      if (unseal(row.data, settings.TOKEN_KEY).refresh_token !== 'rotated') throw Error();
    } finally { reopened.db.close(); }
  } finally {
    try { await runtime?.stop(); } finally {
      globalThis.fetch = originalFetch;
      rmSync(dataDir, {recursive:true, force:true, maxRetries:3});
    }
  }
  emit('SELFTEST OK');
}

// 실행 오류는 단계별 고정 문구로 제한한다. 설정 파일 파싱 예외에는 비밀값 일부가 포함될 수 있다.
let failure = '앱 실행 환경을 확인하세요.';
try {
  process.umask(0o077);
  const home = process.env.RADIOMATE_HOME;
  if (!home || !isAbsolute(home) || !lstatSync(home).isDirectory()) throw Error();
  const [action, ...extra] = process.argv.slice(2);
  if (extra.length || !['import', 'check', 'run', 'selftest'].includes(action)) throw Error();
  const {checkDevice, startDevice} = await import('./device-runtime.mjs');
  const state = join(home, 'device-state');
  if (action === 'selftest') {
    failure = '오프라인 방송 점검을 통과하지 못했습니다.';
    await selftest(home, startDevice);
  } else if (action === 'import') {
    failure = '이미 복원한 데이터가 있습니다. 기존 파일을 유지합니다.';
    if (lstatSync(state, {throwIfNoEntry:false})) throw Error();
    failure = '이전 코드와 두 파일이 같은 묶음인지, 저장 공간이 충분한지 확인하세요.';
    const {importDevice} = await import('./device-transfer.mjs');
    const code = await readCode();
    importDevice({source: join(home, 'incoming'), target: state, code});
    emit('IMPORTED ' + checkDevice(loadState(state)).count);
  } else {
    failure = '승인된 방송 데이터가 필요합니다. 이전 파일을 확인하세요.';
    const options = loadState(state);
    if (action === 'check') emit('CHECKED ' + checkDevice(options).count);
    else {
      failure = '방송 실행에 실패했습니다. 중복 실행과 기존 연결 설정을 확인하세요.';
      await run(options, startDevice);
    }
  }
} catch {
  emit('ERROR ' + failure);
  process.exitCode = 1;
}
