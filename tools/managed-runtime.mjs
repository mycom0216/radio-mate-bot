// [이 파일은 무엇인가요?]
// 윈도우용 "자동 실행 관리자(감시·복구 프로그램)"입니다. 라디오메이트 서버(server.mjs)와 Cloudflare 임시 터널(cloudflared.exe)을 계속 켜 두고,
// 죽으면 다시 시작하며, 터널 주소가 바뀔 때마다 고정 주소의 게이트웨이(deploy/gateway-worker.mjs)에 새 주소를 알려 줍니다.
//   [인터넷 사용자] → [고정 주소 게이트웨이] → [trycloudflare 임시 터널] → [이 PC 의 server.mjs]
// (터널 주소는 시작할 때마다 바뀌는 임시 주소라서, 이 관리자가 매번 게이트웨이에 "지금 주소는 이것"이라고 서명해서 알립니다.)
// 실행 방식(두 갈래, 맨 아래 진입부 참고):
//   - 보통은 tools/install-automation.mjs 가 만든 윈도우 예약 작업이 `node tools/managed-runtime.mjs` 를 실행합니다(= launch). launch 는 관리자가 없으면
//     콘솔 창 없는 별도 프로세스를 `--daemon` 으로 띄우고 곧바로 끝납니다.
//   - `--daemon` 으로 실행된 프로세스(= main)가 진짜 관리자이며 15초마다 상태를 점검(tick)하는 일을 계속합니다.
// 주의(부작용): 프로세스를 시작·종료하고 파일(상태·로그·PID)을 쓰며 외부 게이트웨이에 요청을 보냅니다. 함부로 실행하지 마세요. 설정 파일·키 값은 이 주석에 적지 않습니다.
import {readFileSync,writeFileSync,existsSync,openSync,closeSync,statSync,renameSync,mkdirSync,unlinkSync} from 'node:fs';
import {Resolver} from 'node:dns/promises';import {request} from 'node:https';
import {dirname,join,resolve} from 'node:path';import {fileURLToPath} from 'node:url';import {parseEnv} from 'node:util';import {spawn,execFileSync} from 'node:child_process';import {createHmac} from 'node:crypto';import {recoveryDecision,restartDelay,stateDir,prepareState} from './runtime-policy.mjs';
// 경로 상수: ROOT=프로젝트 루트, DEPLOY=deploy 폴더, STATE=상태 폴더, CONFIG=automation.json(자동 실행 설정), PID=관리자 프로세스 번호 기록,
// STATUS=automation-status.json(현재 상태 요약). PID(Process ID)는 운영체제가 실행 중인 프로그램마다 붙이는 번호입니다.
const ROOT=resolve(dirname(fileURLToPath(import.meta.url)),'..'),DEPLOY=join(ROOT,'deploy'),STATE=stateDir(ROOT),CONFIG=join(STATE,'automation.json'),PID=join(STATE,'automation.pid'),STATUS=join(STATE,'automation-status.json'); // 실행 중 바뀌는 파일(상태·로그·PID)은 STATE에, 읽기만 하는 설정·키·cloudflared는 DEPLOY에 둡니다. STATE는 deploy/temporary.env의 RADIOMATE_STATE_DIR(동기화 폴더 밖)이고 비우면 deploy입니다.
// JSON 파일 읽기 도우미: 파일이 없거나 JSON 이 깨져 있으면 오류 대신 null 을 돌려줍니다.
const readJSON=path=>{try{return JSON.parse(readFileSync(path,'utf8'));}catch{return null;}};
// JSON 파일 안전 저장: ① 설정 파일(CONFIG)에 대해서는 디스크에 이미 enabled:false(사용자가 해제함)로 적혀 있으면 저장할 내용도 false 로 고정해, 실행 중인 관리자가 해제 설정을 되살리지 못하게 합니다.
// ② 먼저 임시 파일(.tmp)에 쓰고 renameSync 로 이름을 바꿔 교체합니다(쓰는 도중 꺼져도 반쯤 쓴 파일이 남지 않게 하는 방식). mode 0o600 = 소유자만 읽고 쓰기.
function save(path,data){if(path===CONFIG&&readJSON(CONFIG)?.enabled===false)data.enabled=false;writeFileSync(path+'.tmp',JSON.stringify(data,null,2),{mode:0o600});renameSync(path+'.tmp',path);}
// 그 PID 의 프로세스가 살아 있는지 확인합니다. process.kill(pid,0) 의 신호 0 은 실제로 종료시키지 않고 "존재 여부만" 확인하는 관례입니다. 양의 정수가 아니면 false.
function alive(pid){try{if(!Number.isSafeInteger(pid)||pid<1)return false;process.kill(pid,0);return true;}catch{return false;}}
// 그 PID 프로세스의 이름·실행 파일 경로·실행 명령줄을 PowerShell(Get-CimInstance Win32_Process)로 조회해 객체로 돌려줍니다(10000ms=10초 제한). 살아 있지 않거나 조회 실패면 null.
function info(pid){if(!alive(pid))return null;try{return JSON.parse(execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',`Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}' | Select-Object Name,ExecutablePath,CommandLine | ConvertTo-Json -Compress`],{encoding:'utf8',windowsHide:true,timeout:10000}).trim());}catch{return null;}}
// 'ours'(이 프로젝트의 프로세스) · 'foreign'(다른 프로그램: 재부팅 뒤 PID 재사용 등) · 'unknown'(정보를 읽지 못함) · 'gone'
// kind 별 "우리 것" 판정: 'server' = node.exe 이면서 명령줄에 env-file=deploy/temporary.env 와 server.mjs 가 있음 / 'manager' = node.exe 이면서 명령줄에 managed-runtime.mjs 가 있음 /
// 그 외('tunnel') = deploy 폴더의 cloudflared.exe 와 경로가 같음. 재부팅 후 PID 가 다른 프로그램에 재사용돼도 엉뚱한 프로세스를 종료하지 않기 위한 확인입니다.
function ownership(pid,kind){const p=info(pid);if(!p)return alive(pid)?'unknown':'gone';const mine=kind==='server'?p.Name==='node.exe'&&/env-file=deploy[\\/]temporary\.env/.test(p.CommandLine||'')&&/server\.mjs/.test(p.CommandLine||''):kind==='manager'?p.Name==='node.exe'&&String(p.CommandLine).includes('managed-runtime.mjs'):p.Name==='cloudflared.exe'&&String(p.ExecutablePath).toLowerCase()===join(DEPLOY,'cloudflared.exe').toLowerCase();return mine?'ours':'foreign';}
// 이 프로젝트의 프로세스가 확실할 때만 true(종료 같은 위험한 동작 전에 사용).
const owned=(pid,kind)=>ownership(pid,kind)==='ours';
// 상태 점검: 주소에 GET 요청(5000ms=5초 제한)을 보내 응답이 정상이고 JSON 의 ok 가 true 일 때만 true. 어떤 오류든 false.
async function healthy(url){try{const r=await fetch(url,{signal:AbortSignal.timeout(5000)});return r.ok&&(await r.json()).ok===true;}catch{return false;}}
// 터널 점검 전용: 통신사 DNS(예: 168.126.63.1)는 방금 만든 trycloudflare 주소를 1분 가까이 "없는 이름"으로 답하기도 합니다.
// 그러면 관리자가 멀쩡한 터널을 45초 만에 갈아타고, 새 주소도 다시 1분을 기다려야 해 몇 분씩 연결되지 않습니다.
// 그래서 평소 DNS로 실패하면 공용 DNS(8.8.8.8·1.1.1.1)로 IP를 찾아 같은 주소로 다시 확인합니다. TLS 인증서는 원래 주소 이름(servername)으로 그대로 검사합니다.
// direct/resolve/viaIp 는 시험에서 바꿔 끼울 수 있게 인자로 받습니다(기본값이 실제 동작).
export async function tunnelHealthy(origin,{direct=healthy,resolve=publicResolve4,viaIp=healthyViaIp}={}){
 if(await direct(origin+'/health'))return true;
 try{const host=new URL(origin).hostname;for(const ip of (await resolve(host)).slice(0,2))if(await viaIp(origin+'/health',ip))return true;}catch{}
 return false;
}
async function publicResolve4(host){const r=new Resolver({timeout:3000,tries:1});r.setServers(['8.8.8.8','1.1.1.1']);return await r.resolve4(host);}
// 주소의 이름 대신 정해 준 IP로 접속하되 Host 헤더와 TLS 이름은 원래 주소로 보내, 응답이 200 이고 JSON 의 ok 가 true 인지 확인합니다(5초 제한, 본문 4KB까지만 읽음).
function healthyViaIp(url,ip){return new Promise(done=>{const u=new URL(url);const req=request({host:ip,servername:u.hostname,port:443,path:u.pathname+u.search,headers:{host:u.hostname},timeout:5000},res=>{let body='';res.setEncoding('utf8');res.on('data',c=>{if(body.length<4096)body+=c;});res.on('end',()=>{try{done(res.statusCode===200&&JSON.parse(body).ok===true);}catch{done(false);}});res.on('error',()=>done(false));});req.on('timeout',()=>req.destroy(Error('timeout')));req.on('error',()=>done(false));req.end();});}
// 게이트웨이에 현재 터널 주소를 알립니다(POST {gatewayUrl}/__radiomate/route). export 라서 시험에서 fetcher 를 가짜로 바꿔 쓸 수 있습니다.
// 인증: 현재 시각(밀리초)과 본문을 "시각 + 줄바꿈 + 본문" 으로 이어 비밀키로 HMAC-SHA256 서명한 값을 헤더로 보냅니다. 게이트웨이(gateway-worker.mjs)가 같은 방식으로 검증하며 시각이 2분 넘게 어긋나면 거절합니다.
// sequence: 시각 또는 (이전 값+1) 중 큰 값 → 항상 증가하는 순번. 게이트웨이는 더 큰 순번만 받아들이므로 늦게 도착한 옛 요청이 새 주소를 덮지 못합니다. 15000ms(15초) 제한. 성공해야 config.sequence 를 갱신합니다.
export async function publishRoute(config,key,fetcher=fetch){
 const timestamp=Date.now(),sequence=Math.max(timestamp,(config.sequence||0)+1),body=JSON.stringify({origin:config.tunnelOrigin,sequence});
 const signature=createHmac('sha256',key).update(timestamp+'\n'+body).digest('hex');const r=await fetcher(config.gatewayUrl+'/__radiomate/route',{method:'POST',headers:{'Content-Type':'application/json','x-radiomate-time':String(timestamp),'x-radiomate-signature':signature},body,signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw Error('route-update-failed');config.sequence=sequence;return true;
}
// cloudflared 출력에서 가장 최근의 터널 주소를 찾습니다(api.trycloudflare.com은 제외).
export function findTunnelOrigin(text){return [...String(text).matchAll(/https:\/\/[a-z0-9-]+\.trycloudflare\.com(?![\w-]|\.[a-z0-9])/g)].map(x=>x[0]).filter(x=>new URL(x).hostname!=='api.trycloudflare.com').at(-1)||'';}
// 작업 스케줄러가 실행하는 진입점입니다. 관리자가 없으면 콘솔 없는 별도 프로세스(--daemon)로 띄우고 바로 끝납니다.
// 관리자가 숨은 콘솔에 매여 있으면 콘솔이 닫힐 때 함께 죽기 때문에, 서버·터널과 같이 분리해서 실행합니다.
// launch 의 동작 순서: ① 윈도우가 아니면 오류 ② 상태 폴더 준비, 설정에서 enabled:false 면 종료 ③ PID 파일에 기록된 관리자가 이미 살아 있고(다른 프로그램이 번호를 재사용한 것이 아니면) 그대로 종료
// ④ 오류 로그가 262144바이트(256KB)를 넘으면 .previous 로 보관하고 새로 시작 ⑤ 자기 자신(import.meta.url)을 --daemon 인자로 detached(부모와 분리)·windowsHide(창 없음)로 실행하고 unref 로 기다리지 않음.
async function launch(){
 if(process.platform!=='win32')throw Error('이 자동 실행 관리자는 Windows 전용입니다.');
 prepareState(ROOT);if(readJSON(CONFIG)?.enabled===false)return;
 const previous=Number(readFileSync(PID,{encoding:'utf8',flag:'a+'}).trim());if(alive(previous)&&ownership(previous,'manager')!=='foreign')return;
 const errorLog=join(STATE,'automation-error.log');if(existsSync(errorLog)&&statSync(errorLog).size>262144)renameSync(errorLog,errorLog+'.previous');
 const err=openSync(errorLog,'a');const child=spawn(process.execPath,[fileURLToPath(import.meta.url),'--daemon'],{cwd:ROOT,windowsHide:true,detached:true,stdio:['ignore',err,err]});child.unref();closeSync(err);
}
// 진짜 관리자 본체(--daemon). 시작 단계: 중복 실행 방지(PID 확인 + automation.lock 파일을 'wx' 로 "없을 때만 만들기"; 이미 있고 주인이 살아 있으면 종료, 죽은 주인의 잠금이면 지우고 다시 잡음)
// → 자기 PID 기록 → 설정 읽기(enabled:false 면 종료, gatewayUrl 이 https:// 로 시작하지 않으면 오류) → 게이트웨이 서명 키(deploy/gateway-router.key) 읽기 → 상태 변수 준비 → 15초 주기 점검 시작.
async function main(){
 if(process.platform!=='win32')throw Error('이 자동 실행 관리자는 Windows 전용입니다.');
 prepareState(ROOT);const previous=Number(readFileSync(PID,{encoding:'utf8',flag:'a+'}).trim());if(alive(previous)&&ownership(previous,'manager')!=='foreign')return; // 같은 번호를 다른 프로그램이 쓰고 있으면(재부팅 뒤 PID 재사용) 낡은 기록으로 봅니다.
 const lock=join(STATE,'automation.lock');let handle;try{handle=openSync(lock,'wx');}catch(error){if(error.code!=='EEXIST')throw error;const owner=Number(readFileSync(lock,'utf8'));if(alive(owner)&&ownership(owner,'manager')!=='foreign')return;unlinkSync(lock);handle=openSync(lock,'wx');}writeFileSync(handle,String(process.pid));closeSync(handle);process.on('exit',()=>{try{if(readFileSync(lock,'utf8')===String(process.pid))unlinkSync(lock);}catch{}});
 writeFileSync(PID,String(process.pid));let config=readJSON(CONFIG);if(config?.enabled===false)return;if(!config?.gatewayUrl?.startsWith('https://'))throw Error('고정 주소 설정이 필요합니다.');
 // 상태 변수 설명: serverPid/tunnelPid=서버·터널 프로세스 번호, envStamp=temporary.env 의 마지막 수정 시각(설정이 바뀌었는지 감지), serverFailures/tunnelFailures=연속 점검 실패 횟수,
 // serverStarts/tunnelStarts=연속 재시작 횟수(재시작 대기 시간 계산용), nextServer/nextTunnel=이 시각(ms) 전에는 재시작하지 않음, routeDirty=게이트웨이에 주소를 다시 알려야 하는지, lastPublished=마지막으로 알린 시각.
 const key=readFileSync(join(DEPLOY,'gateway-router.key'),'utf8').trim();let stopping=false,timer,busy=false,tunnelLog=null;
 let envStamp=statSync(join(DEPLOY,'temporary.env')).mtimeMs,serverPid=Number(readFileSync(join(STATE,'public.pid'),{encoding:'utf8',flag:'a+'}).trim()),tunnelPid=Number(config.tunnelPid||0),serverFailures=0,tunnelFailures=0,serverStarts=0,tunnelStarts=0,nextServer=0,nextTunnel=0,routeDirty=true,lastPublished=0;
 // state: automation-status.json 에 저장될 현재 상태 요약(서버·터널·게이트웨이 정상 여부, 재시작 횟수, 마지막 오류 코드).
 const state={enabled:true,startedAt:Date.now(),gatewayUrl:config.gatewayUrl,localHealthy:false,tunnelHealthy:false,gatewayHealthy:false,serverRestarts:0,tunnelRestarts:0,lastError:null};
 // 한 줄 로그 기록: "ISO 시각 + 사건 이름"을 automation.log 에 덧붙입니다(1048576바이트=1MB 를 넘으면 .previous 로 옮기고 새로 시작).
 const log=(type)=>{const file=join(STATE,'automation.log');if(existsSync(file)&&statSync(file).size>1048576)renameSync(file,file+'.previous');writeFileSync(file,new Date().toISOString()+' '+type+'\n',{flag:'a',mode:0o600});};
 // 서버 시작: `node --env-file=deploy/temporary.env server.mjs` 를 부모와 분리(detached)해 실행합니다. 환경 변수는 현재 환경 + temporary.env 내용을 합쳐 전달하고,
 // 표준 출력·오류는 public-out.log / public-error.log 파일에 이어 씁니다. 새 PID 를 public.pid 에 기록하고 재시작 횟수를 올립니다.
 function startServer(){const out=openSync(join(STATE,'public-out.log'),'a'),err=openSync(join(STATE,'public-error.log'),'a');const child=spawn(process.execPath,['--env-file=deploy/temporary.env','server.mjs'],{cwd:ROOT,env:{...process.env,...parseEnv(readFileSync(join(DEPLOY,'temporary.env'),'utf8'))},windowsHide:true,detached:true,stdio:['ignore',out,err]});child.unref();closeSync(out);closeSync(err);child.on('error',()=>{state.lastError='server-start-failed';});serverPid=child.pid||0;writeFileSync(join(STATE,'public.pid'),String(serverPid));state.serverRestarts++;log('server-started');}
 // 터널 주소는 로그 파일에서 읽습니다. 파이프로 읽으면 관리자가 죽을 때 cloudflared의 출력 파이프도 끊깁니다.
 // 터널 로그의 "이번에 시작한 이후 부분(offset 뒤)"에서 터널 주소를 찾아, 이전과 다르면 설정에 저장하고 게이트웨이에 다시 알리도록(routeDirty) 표시합니다. 읽기 오류는 무시합니다.
 function scanTunnel(){if(!tunnelLog)return;try{const origin=findTunnelOrigin(readFileSync(tunnelLog.file).subarray(tunnelLog.offset).toString('utf8'));if(origin&&config.tunnelOrigin!==origin){config.tunnelOrigin=origin;routeDirty=true;save(CONFIG,config);log('tunnel-address-updated');}}catch{}}
 // 터널 시작: deploy/cloudflared.exe 로 `tunnel --no-autoupdate --url http://127.0.0.1:<서버 포트>` 를 실행합니다(포트는 temporary.env 의 PORT, 없으면 4395). 출력은 tunnel-out.log 에 이어 씁니다(1MB 초과 시 .previous 로 교체).
 // 이전 터널 주소는 비우고 새 주소가 로그에 나올 때까지 2000ms(2초)마다 scanTunnel 로 살펴봅니다(최대 120000ms=2분 뒤 중단). 시작한 PID 는 설정에 저장합니다.
 function startTunnel(){const port=Number(parseEnv(readFileSync(join(DEPLOY,'temporary.env'),'utf8')).PORT||4395);const logFile=join(STATE,'tunnel-out.log');if(existsSync(logFile)&&statSync(logFile).size>1048576)renameSync(logFile,logFile+'.previous');const fd=openSync(logFile,'a'),offset=statSync(logFile).size,startedAt=Date.now();const child=spawn(join(DEPLOY,'cloudflared.exe'),['tunnel','--no-autoupdate','--url','http://127.0.0.1:'+port],{cwd:ROOT,windowsHide:true,detached:true,stdio:['ignore',fd,fd]});closeSync(fd);child.unref();tunnelPid=child.pid||0;config.tunnelPid=tunnelPid;config.tunnelOrigin='';state.tunnelRestarts++;log('tunnel-started');tunnelLog={file:logFile,offset};const poll=setInterval(()=>{scanTunnel();if(Date.now()-startedAt>120000)clearInterval(poll);},2000);poll.unref();child.on('error',()=>{state.lastError='tunnel-start-failed';});save(CONFIG,config);}
 // 점검 한 번(15초마다 반복, finally 에서 다음 호출을 예약; busy 로 겹침 방지). 순서:
 //  0) 설정에서 enabled:false 가 되었으면 서버·터널을 정리하고 관리자 종료
 //  1) temporary.env 수정 시각이 바뀌었으면 서버를 종료해 새 설정으로 다시 뜨게 함
 //  2) 서버 /health 점검 → recoveryDecision 결과가 restart 면 (우리 프로세스만 종료 후) 서버 재시작, 대기 시간은 restartDelay(연속 재시작 횟수)
 //  3) 서버가 정상일 때 터널 주소의 /health 점검 → 필요하면 터널 재시작(재시작 간격은 최소 30000ms)
 //  4) 터널이 정상이면 주소가 바뀌었거나(routeDirty) 마지막 알림 후 300000ms(5분)가 지났을 때 게이트웨이에 주소를 알리고, 게이트웨이 /health 도 점검(실패하면 다음에 다시 알림)
 //  5) 셋 다 정상이면 lastError 를 비움. 예외가 나면 lastError 를 'connection-recovery-pending' 으로 둠. 끝에서 상태를 STATUS 파일에 저장.
 // (게이트웨이의 /health 는 게이트웨이가 터널을 거쳐 서버의 /health 에 전달하므로 전체 경로가 이어졌는지 함께 확인하는 셈입니다.)
 async function tick(){if(stopping||busy)return;if(readJSON(CONFIG)?.enabled===false){stopChildren();stop();return;}busy=true;try{scanTunnel();
  const settings=parseEnv(readFileSync(join(DEPLOY,'temporary.env'),'utf8')),local='http://127.0.0.1:'+(settings.PORT||4395),now=Date.now(),stamp=statSync(join(DEPLOY,'temporary.env')).mtimeMs;
  if(stamp!==envStamp){envStamp=stamp;if(owned(serverPid,'server'))process.kill(serverPid);serverPid=0;nextServer=0;log('configuration-reload');}
  state.localHealthy=await healthy(local+'/health');let decision=recoveryDecision({alive:alive(serverPid),healthy:state.localHealthy,failures:serverFailures,nextStartAt:nextServer,now});serverFailures=decision.failures;
  if(decision.action==='restart'){const who=alive(serverPid)?ownership(serverPid,'server'):'gone';if(who==='unknown'){state.lastError='server-owner-unknown';return;}if(who==='ours')process.kill(serverPid);startServer();nextServer=now+restartDelay(serverStarts++);state.localHealthy=false;}
  if(state.localHealthy)serverStarts=0;
  state.tunnelHealthy=state.localHealthy&&!!config.tunnelOrigin&&await tunnelHealthy(config.tunnelOrigin);
  decision=recoveryDecision({alive:alive(tunnelPid),healthy:!state.localHealthy||state.tunnelHealthy,failures:tunnelFailures,nextStartAt:nextTunnel,now});tunnelFailures=decision.failures;
  if(state.localHealthy&&decision.action==='restart'){const who=alive(tunnelPid)?ownership(tunnelPid,'tunnel'):'gone';if(who==='unknown'){state.lastError='tunnel-owner-unknown';return;}if(who==='ours')process.kill(tunnelPid);startTunnel();nextTunnel=now+Math.max(30000,restartDelay(tunnelStarts++));state.tunnelHealthy=false;}
  if(state.tunnelHealthy){tunnelStarts=0;if(routeDirty||now-lastPublished>300000){await publishRoute(config,key);save(CONFIG,config);lastPublished=now;routeDirty=false;}state.gatewayHealthy=await healthy(config.gatewayUrl+'/health');if(!state.gatewayHealthy)routeDirty=true;}
  if(state.localHealthy&&state.tunnelHealthy&&state.gatewayHealthy)state.lastError=null;
 }catch{state.lastError='connection-recovery-pending';}finally{state.checkedAt=Date.now();save(STATUS,state);busy=false;if(!stopping)timer=setTimeout(tick,15000);}}
 // 서버·터널은 관리자와 별개 프로세스라, 자동 실행을 해제할 때만 함께 종료합니다.
 function stopChildren(){for(const [pid,kind] of [[serverPid,'server'],[tunnelPid,'tunnel']])try{if(owned(pid,kind))process.kill(pid);}catch{}}
 // 관리자 종료: 반복 점검을 멈추고, 상태를 enabled:false 로 저장한 뒤 프로세스를 종료(코드 0 = 정상 종료)합니다.
 function stop(){stopping=true;clearTimeout(timer);state.enabled=false;save(STATUS,state);process.exit(0);}
 // 종료 신호 처리: SIGINT(Ctrl+C)·SIGTERM(종료 요청)이 오면 stop() 으로 정리하고 끝냅니다.
 process.on('SIGINT',stop);process.on('SIGTERM',stop);
 // 숨김 콘솔이 닫히면(SIGHUP) 아무 기록 없이 죽던 문제: 이유를 남기고 비정상 종료 코드로 끝냅니다.
 process.on('SIGHUP',()=>{log('manager-signal:SIGHUP');process.exit(1);});process.on('SIGBREAK',()=>{log('manager-signal:SIGBREAK');process.exit(1);});process.on('exit',code=>{try{log('manager-exit:'+code);}catch{}});process.on('uncaughtException',()=>{log('manager-error');process.exit(1);});log('manager-started');await tick();
}
// 진입점: 이 파일을 직접 실행했을 때만 동작합니다(다른 파일이 import 해서 publishRoute 등만 쓸 땐 실행되지 않음). 인자에 --daemon 이 있으면 관리자 본체(main), 없으면 launch.
// 어느 쪽이든 오류가 나면 안내 문장을 콘솔에 출력하고 종료 코드를 1(실패)로 설정합니다. 오류의 구체적 내용은 출력하지 않습니다.
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))(process.argv.includes('--daemon')?main():launch()).catch(()=>{console.error(new Date().toISOString()+' 자동 실행 설정 또는 실행 중인 관리자를 확인해주세요.');process.exitCode=1;});
