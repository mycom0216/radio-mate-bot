// Oracle VM에서 서버가 멈춘 경우에도 Docker가 복구할 수 있도록 감시합니다.
// Docker의 healthcheck만으로는 실행 중인 unhealthy 컨테이너가 재시작되지 않습니다.
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';

// 실패 횟수는 컨테이너 메모리에만 둡니다. 중간에 정상 응답이 오면 처음부터 셉니다.
export function makeProbe(check, restart){
  let failures=0, pending=false, stopped=false;
  return async function probe(){
    // 앞선 요청이 아직 끝나지 않았다면 같은 장애를 두 번 세지 않습니다.
    if(pending||stopped)return;
    pending=true;
    try{
      const ok=await check();
      failures=ok?0:failures+1;
    }catch{
      failures++;
    }finally{
      pending=false;
    }
    if(failures>=3){
      stopped=true;
      restart();
    }
  };
}

// 외부 DNS·스푼 장애나 DJ 동의 만료는 서버를 재시작해도 해결되지 않습니다.
// 그래서 컨테이너 내부의 HTTP 응답만 확인합니다.
async function healthy(){
  const res=await fetch('http://127.0.0.1:'+(process.env.PORT||4310)+'/health',{
    signal:AbortSignal.timeout(5000),redirect:'error'
  });
  return res.ok&&(await res.json()).ok===true;
}

function run(){
  // 서버만 자식으로 실행합니다. SQLite와 스푼 연결은 이 자식 하나만 소유합니다.
  const child=spawn(process.execPath,['server.mjs'],{stdio:'inherit'});
  let stopping=false, forced, failed=false;
  function stop(signal){
    if(stopping)return;
    stopping=true;
    clearInterval(timer);
    // 서버가 DB와 스푼 연결을 닫도록 시간을 줍니다. 이벤트 루프가 멈춘 경우에만 강제 종료합니다.
    child.kill(signal);
    forced=setTimeout(()=>child.kill('SIGKILL'),8000);
  }
  const timer=setInterval(makeProbe(healthy,()=>{
    if(stopping)return;
    console.error('내부 HTTP 점검 3회 연속 실패. 서버를 종료해 Docker 복구를 요청합니다.');
    failed=true;
    stop('SIGTERM');
  }),30000);
  // 운영자가 직접 중지한 컨테이너는 Docker의 unless-stopped 정책에 따라 꺼진 상태를 유지합니다.
  for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>stop(signal));
  child.once('error',()=>{failed=true;console.error('서버 프로세스 시작 또는 제어 실패');});
  child.once('close',code=>{
    clearInterval(timer);
    clearTimeout(forced);
    process.exitCode=failed?1:(code??1);
  });
}

// 테스트에서 점검 함수만 가져올 때 서버가 함께 실행되는 것을 방지합니다.
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))run();
