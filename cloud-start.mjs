// VM의 Docker 컨테이너 전용 진입점이다. 기존 PC의 server.mjs 실행 방식에는 영향을 주지 않는다.
import {spawn} from 'node:child_process';
import {isAbsolute, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

// 잘못된 설정으로 새 빈 DB를 만들거나 기존 PC 터널로 로그인 요청을 보내기 전에 중지한다.
// 실제 키와 도메인은 로그에 남기지 않고 문제를 해결할 설정 이름만 반환한다.
export function cloudChecks(env) {
  const failures = [];
  const domain = env.STUDIO_DOMAIN ?? '';
  if (!/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)
      || /(^|\.)(localhost|local|trycloudflare\.com|chatgpt\.site)$/.test(domain)
      || env.PUBLIC_URL !== 'https://' + domain) failures.push('STUDIO_DOMAIN/PUBLIC_URL');
  if (env.NODE_ENV !== 'production' || env.PUBLIC_DEMO !== '0' || env.TRUST_PROXY !== '1')
    failures.push('NODE_ENV/PUBLIC_DEMO/TRUST_PROXY');
  if (!isAbsolute(env.DATA_DIR || '') || env.DATA_DIR !== '/app/data') failures.push('DATA_DIR');
  if (env.PORT !== '4310' || env.HOST !== '0.0.0.0') failures.push('HOST/PORT');
  if (!/^[0-9a-f]{64}$/i.test(env.TOKEN_KEY ?? '')) failures.push('TOKEN_KEY');
  for (const name of ['SPOON_CLIENT_ID','SPOON_CLIENT_SECRET']) {
    if (!env[name]?.trim() || /[\r\n]/.test(env[name])) failures.push(name);
  }
  if (env.SPOON_API_BASE || env.SPOON_API_URL) failures.push('SPOON_API_BASE/URL');
  return failures;
}

// 준비 상태(/ready)는 DJ 설정과 DB도 검사한다. 설정 오류나 스푼 점검으로 컨테이너를
// 무한 재시작하지 않도록, 복구 판단에는 로컬 웹 프로세스(/health)의 응답만 쓴다.
export async function localAlive(request=fetch) {
  try {
    const res = await request('http://127.0.0.1:4310/health', {
      redirect:'error', signal:AbortSignal.timeout(4500)
    });
    return res.status === 200 && (await res.json()).ok === true;
  } catch { return false; }
}

// 같은 볼륨에 두 서버가 뜨지 않도록 직접 새 자식을 만들지 않는다. 자식 종료 후에는
// Compose의 restart: unless-stopped가 컨테이너를 다시 시작한다. 수동 중지는 Docker가 존중한다.
export function supervise(child, {probe=localAlive, startMs=45000, periodMs=15000, graceMs=7000} = {}) {
  let failures=0, timer, killTimer, closing=false, failed=false;
  function stop(reason='manual') {
    if (closing) return;
    closing=true;
    failed=reason==='unresponsive';
    clearTimeout(timer);
    if (failed) console.error('RadioMate cloud: local health failed three times, stopping server');
    if (child.exitCode === null && !child.signalCode) {
      child.kill('SIGTERM');
      killTimer=setTimeout(()=>{ if (child.exitCode===null && !child.signalCode) child.kill('SIGKILL'); },graceMs);
    }
  }
  async function poll() {
    if (closing) return;
    const healthy=await probe();
    if (closing) return;
    failures=healthy ? 0 : failures+1;
    if (failures>=3) return stop('unresponsive');
    timer=setTimeout(poll,periodMs);
  }
  const done=new Promise(resolveDone=>{
    child.once('close',code=>{
      closing=true;
      clearTimeout(timer);
      clearTimeout(killTimer);
      resolveDone(failed ? 1 : (code ?? 1));
    });
    child.once('error',()=>{failed=true;console.error('RadioMate cloud: server process error');});
  });
  timer=setTimeout(poll,startMs);
  return {done,stop};
}

if (process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  const missing=cloudChecks(process.env);
  if (missing.length) {
    console.error('RadioMate cloud: check '+missing.join(', '));
    process.exitCode=2;
  } else {
    const child=spawn(process.execPath,['server.mjs'],{stdio:'inherit'});
    const runtime=supervise(child);
    process.on('SIGTERM',()=>runtime.stop());
    process.on('SIGINT',()=>runtime.stop());
    process.exitCode=await runtime.done;
  }
}
