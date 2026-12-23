// [이 파일은 무엇인가요?]
// 운영 중인 라디오메이트 서버(고정 주소 게이트웨이 + 임시 터널 + server.mjs)를 다른 Windows PC로 옮기는 도구입니다.
//   node tools/server-move.mjs export [USB 경로]   ← 지금 서버가 돌고 있는 "기존 PC"에서 실행 (서버를 멈추고 이전 폴더를 만듦)
//   node tools/server-move.mjs import [이전 폴더]   ← 새 PC(노트북)에서 실행 (설정·DB를 넣고 자동 실행을 켬)
//   node tools/server-move.mjs status               ← 지금 PC의 서버·터널·고정 주소 상태와 DJ 연결 주소를 보여 줌
// 옮기는 것: deploy/temporary.env(스푼 Client ID·Secret·TOKEN_KEY), deploy/gateway-router.key(고정 주소 서명 키),
//           automation.json(고정 주소·순번), DATA_DIR 폴더 전체(DB·음성·캡처·백업), deploy/cloudflared.exe(있으면).
// 같은 스푼 앱·같은 고정 주소로 두 PC가 동시에 돌면 DJ 방송 연결과 고정 주소를 서로 빼앗으므로, export는 기존 PC의 서버·관리자를 끄고 나서 복사합니다.
// 안전장치: export는 끄기 전에 저장 위치·남은 용량을 먼저 확인하고, 끈 뒤 복사가 실패하면 만들던 폴더를 지우고 기존 서버를 다시 켭니다.
//          import는 DB를 받아 개수를 확인하고, 설정 파일은 맨 마지막에 씁니다. 실패하면 이번에 만든 것은 지우고 덮어쓴 것은 되살려 다시 실행할 수 있습니다.
// 이전 폴더에는 비밀값이 들어 있습니다. USB 등으로만 옮기고, 채팅·클라우드에 올리지 말고, 가져오기가 끝나면 지우세요.
import {cpSync,existsSync,mkdirSync,readFileSync,readdirSync,rmSync,statSync,statfsSync,writeFileSync,copyFileSync,unlinkSync} from 'node:fs';
import {dirname,join,relative,resolve,isAbsolute as hostAbsolute,win32,posix} from 'node:path';import {homedir,hostname} from 'node:os';import {fileURLToPath} from 'node:url';import {parseEnv} from 'node:util';import {execFileSync} from 'node:child_process';
import {stateDir,EXPORT_MARK} from './runtime-policy.mjs';
export {EXPORT_MARK};

export const FORMAT='radiomate-move-1',FOLDER='RadioMate-이전';
const ROOT=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const readJSON=path=>{try{return JSON.parse(readFileSync(path,'utf8'));}catch{return null;}};
const port=env=>Number(env.PORT||4395); // managed-runtime.mjs와 같은 기본값
// 프로세스 잠금과 SQLite 잠금용 보조 파일은 대상 PC에서 새로 만든다.
const noLock=src=>!/[\\/](?:server\.lock|server-lease\.sqlite(?:-journal|-wal|-shm)?)$/.test(src);
// 폴더 크기(바이트)와 파일 수. 안내 문구와 복사 확인에 씁니다. unit을 주면 파일·폴더마다 그 할당 단위로 올림한 크기(저장 장치에서 실제로 차지할 크기)를 셉니다.
// 서버가 켜져 있을 때(끄기 전 용량 확인)는 목록을 읽은 뒤 지워진 파일이 있을 수 있어, 그런 파일은 건너뜁니다.
function measure(dir,unit=1){let bytes=0,files=0;if(!existsSync(dir))return {bytes,files};const up=n=>Math.ceil(n/unit)*unit;for(const e of readdirSync(dir,{withFileTypes:true,recursive:true})){if(e.isDirectory()&&unit>1)bytes+=unit;if(e.isFile()&&noLock(join(e.parentPath,e.name))){let s;try{s=statSync(join(e.parentPath,e.name));}catch(error){if(error.code==='ENOENT')continue;throw error;}files++;bytes+=up(s.size);}}return {bytes,files};}
const size=b=>b>1073741824?(b/1073741824).toFixed(1)+'GB':b>1048576?(b/1048576).toFixed(1)+'MB':Math.ceil(b/1024)+'KB';
async function healthy(url){try{const r=await fetch(url,{signal:AbortSignal.timeout(4000)});return r.ok&&(await r.json()).ok===true;}catch{return false;}}
// PID가 살아 있는 node.exe 인지(재부팅 뒤 같은 번호를 다른 프로그램이 쓰는 경우를 "살아 있음"으로 오해하지 않게). Windows 밖에서는 생존만 봅니다.
function nodeAlive(pid){
 try{if(!Number.isSafeInteger(pid)||pid<1)return false;process.kill(pid,0);}catch{return false;}
 if(process.platform!=='win32')return true;
 try{return /^"node\.exe"/i.test(execFileSync('tasklist',['/FI',`PID eq ${pid}`,'/FO','CSV','/NH'],{encoding:'utf8',windowsHide:true,timeout:10000}).trim());}catch{return true;}
}
const pidIn=file=>{try{return Number(readFileSync(file,'utf8').trim());}catch{return 0;}};
// 비어 있지 않은 폴더에는 쓰지 않습니다(이전 자료를 덮어쓰지 않게).
function emptyOrMissing(dir){return !existsSync(dir)||readdirSync(dir).length===0;}
// 비밀 파일은 현재 사용자·SYSTEM만 읽도록 권한을 좁힙니다(Windows, 이 PC에 남는 deploy 파일에만). 실패해도 계속합니다.
// 이전 폴더(USB)의 파일에는 쓰지 않습니다: 기존 PC 계정으로 잠그면 새 PC 계정이 읽지 못합니다.
function restrict(path){if(process.platform!=='win32')return;try{execFileSync('icacls',[path,'/inheritance:r','/grant:r',`${process.env.USERNAME}:F`,'/grant:r','SYSTEM:F'],{stdio:'ignore',windowsHide:true});}catch{}}
// 끝나지 않은 내보내기가 이 PC 서버를 꺼 둔 채 남겼는지(표시 파일이 남아 있는지) 알려 주는 문장입니다. 없으면 빈 문자열.
// 원래 꺼져 있던 서버였다면(enabledBefore:false) 꺼진 게 정상이라 안내하지 않습니다. 사용자가 install-automation.mjs 로 직접 켜거나 끄면 표시는 지워집니다.
export function pendingExportHint(state){const m=readJSON(join(state,EXPORT_MARK));return m&&m.enabledBefore!==false?`\n참고: ${m.startedAt||'이전'}에 시작한 내보내기가 끝나지 않아 이 PC 서버가 꺼져 있을 수 있습니다. 다시 켜려면 이 폴더에서 node tools/install-automation.mjs 를 실행하세요. (내보내기를 다시 해도 되며, 실패하면 자동으로 다시 켭니다.)`:'';}
const inside=(parent,child)=>{const r=relative(parent,child);return r===''||!!r&&!r.startsWith('..')&&!hostAbsolute(r);};

// 새 PC에서 그대로 쓸 수 없는 경로를 고칩니다. 기존 PC의 절대 경로(예: C:/Users/옛사용자/...)는 새 PC에 없으므로
// DATA_DIR은 저장소 안 ./data-public 으로, RADIOMATE_STATE_DIR은 지워서 기본값(deploy)을 쓰게 합니다. 나머지 줄은 그대로 둡니다.
// 이 도구는 Windows용이지만 CI(Linux)에서도 같은 결과가 나오게 Windows·POSIX 절대 경로를 모두 절대 경로로 봅니다.
export function localizeEnv(text){
 const notes=[];const lines=String(text).split(/\r?\n/).flatMap(line=>{
  const m=/^\s*(DATA_DIR|RADIOMATE_STATE_DIR)\s*=\s*(.*)$/.exec(line);if(!m)return [line];
  const value=m[2].trim().replace(/^(['"])(.*)\1$/,'$2');if(!value||!(win32.isAbsolute(value)||posix.isAbsolute(value)))return [line];
  if(m[1]==='DATA_DIR'){notes.push(`DATA_DIR(${value}) → ./data-public`);return ['DATA_DIR=./data-public'];}
  notes.push(`RADIOMATE_STATE_DIR(${value}) 제거 → deploy 폴더 사용`);return [];
 });
 return {text:lines.join('\n'),notes};
}
// 이전 폴더를 찾을 후보: 저장소 옆, 사용자 폴더·바탕화면·다운로드, 그리고 USB 같은 드라이브의 최상위(Windows 경로 규칙).
export function packageCandidates({root=ROOT,home=homedir(),drives='DEFGHIJKLMNOPQRSTUVWXYZ'}={}){
 return [win32.join(win32.dirname(root),FOLDER),win32.join(home,FOLDER),win32.join(home,'Desktop',FOLDER),win32.join(home,'OneDrive','바탕 화면',FOLDER),win32.join(home,'Downloads',FOLDER),...[...drives].map(d=>`${d}:\\${FOLDER}`)];
}
// 이전 폴더인지 확인합니다. 파일은 있는데 권한 때문에 읽을 수 없으면(예: 다른 PC 계정으로 잠긴 NTFS USB) "아님"이 아니라 그 이유를 알려 줍니다.
export function validPackage(dir){
 let m;try{m=JSON.parse(readFileSync(join(dir,'manifest.json'),'utf8'));}catch(error){if(error.code==='EPERM'||error.code==='EACCES')throw Object.assign(Error(`${dir}의 파일을 읽을 권한이 없습니다(${error.code}). 폴더를 이 PC의 사용자 폴더로 복사한 뒤 그 폴더를 지정해 다시 실행하세요.`),{code:error.code});return false;}
 return !!m&&m.format===FORMAT&&['temporary.env','gateway-router.key','automation.json'].every(f=>existsSync(join(dir,f)));
}
// 후보 가운데 쓸 이전 폴더를 고릅니다. 여러 개면 가장 최근에 만든 것을 고르고, 나머지와 읽을 수 없는 폴더도 알려 줍니다(오래된 자료로 되돌리지 않게).
export function choosePackage(candidates){
 const unreadable=[],found=[...new Set(candidates)].filter(dir=>{try{return validPackage(dir);}catch(error){if(error.code)unreadable.push({dir,reason:error.message});return false;}}).map(dir=>({dir,createdAt:readJSON(join(dir,'manifest.json')).createdAt||''})).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
 return {src:found[0]?.dir,others:found.slice(1),unreadable};
}

// 기존 PC의 자동 실행을 끄고(예약 작업 해제 + enabled:false → 관리자가 다음 점검에서 서버·터널을 끄고 스스로 종료), 다시 켜는 기본 동작입니다.
// RADIOMATE_MOVE_EXPORT=1: 이 도구가 부른 해제(remove)는 방금 쓴 "내보내기 진행 중" 표시를 지우지 않게 알립니다(runtime-policy.mjs 의 clearsExportMark).
const automation=(root,args)=>execFileSync(process.execPath,[join(root,'tools','install-automation.mjs'),...args],{cwd:root,encoding:'utf8',windowsHide:true,timeout:60000,env:{...process.env,RADIOMATE_MOVE_EXPORT:'1'}});
function stopAutomation(root,configFile){try{automation(root,['remove']);}catch{const c=readJSON(configFile)||{};c.enabled=false;writeFileSync(configFile,JSON.stringify(c,null,2));}}
// 이 PID가 운영 설정(deploy/temporary.env)으로 띄운 server.mjs 인지 명령줄로 확인합니다(managed-runtime.mjs의 ownership과 같은 기준). Windows 전용.
function ownServer(pid){
 if(process.platform!=='win32'||!nodeAlive(pid))return false;
 try{const line=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',`(Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}').CommandLine`],{encoding:'utf8',windowsHide:true,timeout:15000});return /env-file=deploy[\\/]temporary\.env/.test(line)&&/server\.mjs/.test(line);}catch{return false;}
}
// 서버(/health·server.lock)와 관리자(automation.pid·automation.lock)가 모두 꺼진 상태가 관리자 점검 주기(15초)보다 길게(20초) 이어져야 꺼졌다고 봅니다.
// 관리자는 꺼졌는데 서버만 남아 있으면(YouTube설정.cmd 등이 관리자 몰래 서버를 다시 띄운 경우) 그 서버가 운영 설정의 server.mjs일 때만 끕니다.
async function waitStopped({env,data,state,deploy,timeout=150000,steady=20000,every=3000,graceForManager=30000,log=()=>{}}){
 const local=`http://127.0.0.1:${port(env)}/health`,lock=join(data,'server.lock'),managers=[...new Set([state,deploy])].flatMap(p=>[join(p,'automation.pid'),join(p,'automation.lock')]);
 const started=Date.now(),until=started+timeout;let downSince=0,killed=false;
 while(Date.now()<until){
  const manager=managers.some(f=>nodeAlive(pidIn(f))),server=await healthy(local)||nodeAlive(pidIn(lock));
  if(!manager&&server&&!killed&&Date.now()-started>=graceForManager){const pid=pidIn(lock);if(ownServer(pid)){try{process.kill(pid);killed=true;log('   관리자 밖에서 따로 돌던 서버를 껐습니다.');}catch{}}}
  if(manager||server)downSince=0;else{downSince||=Date.now();if(Date.now()-downSince>=steady)return true;}
  await sleep(every);
 }
 return false;
}

// ── 기존 PC에서: 서버를 멈추고 이전 폴더를 만듭니다 ──
// stop/restart/copyData/freeSpace는 시험에서 바꿔 끼울 수 있게 인자로 받습니다(기본값이 실제 동작).
export async function exportPackage({root=ROOT,dest=join(homedir(),FOLDER),stop=true,log=console.log,stopServer=stopAutomation,restartServer=r=>automation(r,[]),copyData=(from,to)=>cpSync(from,to,{recursive:true,filter:noLock}),freeSpace=dir=>{const s=statfsSync(dir);return s.bavail*s.bsize;},waitOptions={}}={}){
 const deploy=join(root,'deploy'),envFile=join(deploy,'temporary.env'),keyFile=join(deploy,'gateway-router.key');
 if(!existsSync(envFile)||!existsSync(keyFile))throw Error('이 PC에는 운영 서버 설정(deploy/temporary.env, deploy/gateway-router.key)이 없습니다. 지금 서버가 돌고 있는 기존 PC의 라디오메이트 폴더에서 실행하세요.');
 const env=parseEnv(readFileSync(envFile,'utf8')),state=stateDir(root),configFile=join(state,'automation.json'),config=readJSON(configFile);
 if(!config?.gatewayUrl)throw Error(`자동 실행 설정(${configFile})을 찾지 못했습니다.`);
 const data=resolve(root,env.DATA_DIR||'data');if(!existsSync(data))throw Error(`DB 폴더(${data})를 찾지 못했습니다.`);
 // 끄기 전에 확인: 저장 위치가 저장소 안이 아닌지(비밀값이 Git에 섞이지 않게), 비어 있는지, 쓸 수 있는지, 용량이 충분한지.
 if(inside(root,dest))throw Error(`이전 폴더를 라디오메이트 폴더 안(${dest})에 만들 수 없습니다. 비밀값이 Git에 섞일 수 있습니다. USB나 사용자 폴더를 고르세요.`);
 if(!emptyOrMissing(dest))throw Error(`${dest} 폴더가 이미 있고 비어 있지 않습니다. 옮기거나 지운 뒤 다시 실행하세요.${pendingExportHint(state)}`);
 const createdDest=!existsSync(dest);
 try{mkdirSync(dest,{recursive:true});const probe=join(dest,'.write-test');writeFileSync(probe,'ok');unlinkSync(probe);}catch(error){throw Error(`${dest}에 쓸 수 없습니다(${error.code||error.message}). 다른 위치를 고르세요. 서버는 그대로 켜져 있습니다.`);}
 // 필요한 용량은 파일마다 저장 장치의 할당 단위(클러스터)로 올림해 셉니다. exFAT·FAT32 USB는 작은 파일이 많으면 실제 크기보다 훨씬 많이 차지합니다.
 let unit=4096;try{unit=statfsSync(dest).bsize||4096;}catch{}
 const need=measure(data,unit).bytes+(existsSync(join(deploy,'cloudflared.exe'))?Math.ceil(statSync(join(deploy,'cloudflared.exe')).size/unit)*unit:0)+16*1048576;
 let free=Infinity;try{free=freeSpace(dest);}catch{}
 if(free<need){if(createdDest)rmSync(dest,{recursive:true,force:true});throw Error(`저장 위치 남은 용량(${size(free)})이 필요한 용량(${size(need)})보다 작습니다. 더 큰 USB나 다른 위치를 고르세요. 서버는 그대로 켜져 있습니다.`);}
 // 실패했을 때 되돌릴 상태: 원래 자동 실행이 켜져 있던 경우에만 다시 켭니다(꺼 둔 서버를 켜지 않게).
 // 끄기 직전에 "내보내기 진행 중" 표시(server-move-export.json)에 원래 상태를 적어 둡니다. 창을 닫는 등으로 중간에 끊겨 enabled:false 만 남아도,
 // 다음 실행은 이 표시로 "원래 켜져 있던 서버"임을 알고 실패하면 다시 켜며, 상태 보기에서도 다시 켜는 방법을 알려 줍니다.
 // 지금 켜져 있으면 켜져 있던 것으로 보고, 지금 꺼져 있어도 표시에 "원래 켜져 있었음"이 있으면 켜져 있던 것으로 봅니다(오래된 표시가 켜진 서버를 꺼 둔 채 남기지 않게).
 const markFile=join(state,EXPORT_MARK),marker=readJSON(markFile),wasEnabled=config.enabled!==false||marker?.enabledBefore===true;
 const restore=()=>{
  if(!stop)return '서버는 건드리지 않았습니다.';
  if(!wasEnabled){rmSync(markFile,{force:true});return '자동 실행은 원래 꺼져 있어서 그대로 두었습니다.';}
  try{restartServer(root);rmSync(markFile,{force:true});return '기존 서버는 다시 켰습니다.';}catch{return '기존 서버를 다시 켜지 못했습니다. 이 폴더에서 node tools/install-automation.mjs 를 실행하세요.';}
 };
 // 서버를 끈 뒤 창 닫기·Ctrl+C로 끊기면(기다리는 동안) 바로 기존 서버를 다시 켜고 끝냅니다. 복사 중(동기 작업)에는 이 처리가 돌지 못하므로 위의 표시 파일이 대신합니다.
 const signals=['SIGINT','SIGBREAK','SIGHUP'],onSignal=()=>{const restored=restore();if(createdDest)try{rmSync(dest,{recursive:true,force:true});}catch{}console.error(`\n[중단] 내보내기를 멈췄습니다. ${restored}`);process.exit(130);};
 const releaseSignals=()=>{for(const s of signals)process.off(s,onSignal);};
 if(stop){
  writeFileSync(markFile,JSON.stringify({enabledBefore:wasEnabled,startedAt:new Date().toISOString(),dest},null,2));
  for(const s of signals)process.once(s,onSignal);
  log('1/3 기존 서버를 멈추는 중입니다 (최대 3분)…');stopServer(root,configFile);
  if(!await waitStopped({env,data,state,deploy,log,...waitOptions})){releaseSignals();const restored=restore();if(createdDest)try{rmSync(dest,{recursive:true,force:true});}catch{}throw Error(`서버나 자동 실행 관리자(node.exe)가 꺼지지 않아 복사하지 않았습니다. ${restored} 작업 관리자에서 node.exe를 확인한 뒤 다시 실행하세요.`);}
 }
 // 서버가 꺼진 뒤라 SQLite 파일이 일관된 상태입니다. 복사 중 실패하면 만들던 폴더를 지우고 기존 서버를 다시 켭니다(DJ 방송이 꺼진 채 남지 않게).
 try{
  log('2/3 설정과 DB를 복사하는 중입니다…');
  copyFileSync(envFile,join(dest,'temporary.env'));copyFileSync(keyFile,join(dest,'gateway-router.key'));
  const {tunnelPid,tunnelOrigin,...portable}=config;writeFileSync(join(dest,'automation.json'),JSON.stringify({...portable,enabled:true},null,2));
  if(existsSync(join(deploy,'cloudflared.exe')))copyFileSync(join(deploy,'cloudflared.exe'),join(dest,'cloudflared.exe'));
  copyData(data,join(dest,'data'));
  const total=measure(join(dest,'data')),source=measure(data);if(total.files!==source.files)throw Error(`DB 파일 수가 다릅니다(원본 ${source.files}개, 복사 ${total.files}개).`);
  writeFileSync(join(dest,'manifest.json'),JSON.stringify({format:FORMAT,createdAt:new Date().toISOString(),from:hostname(),gatewayUrl:config.gatewayUrl,port:port(env),dataFiles:total.files,dataBytes:total.bytes},null,2));
  releaseSignals();rmSync(markFile,{force:true}); // 내보내기가 끝났으니 이 PC 서버는 의도대로 꺼진 상태입니다.
  log(`3/3 완료: ${dest} (DB·파일 ${total.files}개, ${size(total.bytes)})`);
  return {dest,gatewayUrl:config.gatewayUrl,stopped:stop,...total};
 }catch(error){
  // 기존 서버부터 다시 켜고(가장 중요), 만들던 폴더는 그다음에 될 수 있는 만큼 지웁니다.
  releaseSignals();const restored=restore();let cleaned=true;
  try{if(createdDest)rmSync(dest,{recursive:true,force:true,maxRetries:3});else for(const f of readdirSync(dest))rmSync(join(dest,f),{recursive:true,force:true,maxRetries:3});}catch{cleaned=false;}
  throw Error(`복사하지 못했습니다(${error.code||error.message}). ${cleaned?'만들던 이전 폴더는 지웠습니다.':`만들던 이전 폴더(${dest})를 직접 지워 주세요.`} ${restored}`);
 }
}

// ── 새 PC에서: 이전 폴더를 넣고 자동 실행을 켭니다 ──
export async function importPackage({root=ROOT,src,start=true,force=false,log=console.log,wait=180000,startServer=r=>automation(r,[])}={}){
 if(!src){const picked=choosePackage(packageCandidates({root}));src=picked.src;for(const o of picked.others)log(`   참고: 더 오래된 이전 폴더도 있습니다 → ${o.dir} (${o.createdAt}). 쓰지 않았습니다.`);for(const u of picked.unreadable)log(`   참고: ${u.reason}`);if(src)log(`   이전 폴더: ${src}`);
  if(!src&&picked.unreadable.length)throw Error(picked.unreadable[0].reason);}
 if(!src)throw Error(`이전 폴더(${FOLDER})를 찾지 못했습니다. 기존 PC에서 만든 폴더를 이 PC의 사용자 폴더(${homedir()})나 USB 최상위에 두거나, 폴더를 이 실행 파일 위로 끌어다 놓으세요.`);
 if(!validPackage(src))throw Error(`${src}는 라디오메이트 이전 폴더가 아닙니다(manifest.json·temporary.env·gateway-router.key·automation.json 필요).`);
 const deploy=join(root,'deploy'),envTarget=join(deploy,'temporary.env'),keyTarget=join(deploy,'gateway-router.key'),cfTarget=join(deploy,'cloudflared.exe');
 if(existsSync(envTarget)&&!force)throw Error('이 PC에 이미 운영 설정(deploy/temporary.env)이 있습니다. 덮어쓰지 않았습니다.');
 let manifest,raw,key,moved;
 try{manifest=readJSON(join(src,'manifest.json'));raw=readFileSync(join(src,'temporary.env'),'utf8');key=readFileSync(join(src,'gateway-router.key'));moved=readJSON(join(src,'automation.json'));}
 catch(error){throw Error(`이전 폴더의 파일을 읽지 못했습니다(${error.code||error.message}). 폴더를 이 PC의 사용자 폴더로 복사한 뒤 그 폴더를 지정해 다시 실행하세요.`);}
 const {text,notes}=localizeEnv(raw),env=parseEnv(text);
 if(await healthy(`http://127.0.0.1:${port(env)}/health`))throw Error(`이 PC의 ${port(env)}번 포트에서 이미 서버가 돌고 있습니다. 끄고 다시 실행하세요.`);
 const data=resolve(root,env.DATA_DIR||'data'),dataExisted=existsSync(data);
 if(!emptyOrMissing(data))throw Error(`DB 폴더(${data})가 이미 있고 비어 있지 않습니다. 덮어쓰지 않았습니다.`);
 // 터널 프로그램은 쓰기 전에 확인합니다(중간에 멈춰 반쯤 들어간 상태를 남기지 않게).
 if(!existsSync(cfTarget)&&!existsSync(join(src,'cloudflared.exe')))throw Error('터널 프로그램 deploy/cloudflared.exe가 없습니다. Cloudflare 공식 배포본(cloudflared-windows-amd64.exe)을 deploy/cloudflared.exe로 넣은 뒤 다시 실행하세요. 아무것도 바꾸지 않았습니다.');
 if(/[\\/]OneDrive[\\/]/i.test(root)&&notes.length)log('   주의: 이 라디오메이트 폴더가 OneDrive 안에 있습니다. DB·상태 파일이 동기화와 겹칠 수 있으니 README의 "OneDrive 같은 동기화 폴더에서 돌릴 때"를 참고하세요.');
 log(`1/4 DB를 받는 중입니다… (보낸 PC: ${manifest.from}, 만든 시각: ${manifest.createdAt}, ${manifest.dataFiles}개, ${size(manifest.dataBytes||0)})`);
 for(const n of notes)log('   - 경로 조정: '+n);
 // 되돌리기 기록: created = 이번 실행이 새로 만든 것(실패하면 지움), backups = 이미 있던 파일을 덮어쓰기 전에 남긴 사본(실패하면 되살림, 성공해도 *.previous로 남겨 둠).
 const created=[],backups=[];
 const replace=(target,content)=>{if(existsSync(target)){copyFileSync(target,target+'.previous');backups.push(target);}else created.push(target);writeFileSync(target,content);};
 try{
  // DB는 비어 있거나 없는 것을 확인한 DATA_DIR에 바로 복사하고 개수를 확인합니다(복사 전에 기록해 중간 실패도 지움).
  mkdirSync(dirname(data),{recursive:true});created.push(data);
  cpSync(join(src,'data'),data,{recursive:true,filter:noLock});
  const copied=measure(data);if(copied.files!==manifest.dataFiles)throw Error(`DB 파일 수가 다릅니다(보낸 ${manifest.dataFiles}개, 받은 ${copied.files}개). 이전 폴더를 다시 복사해 주세요.`);
  log('2/4 설정을 넣는 중입니다…');mkdirSync(deploy,{recursive:true});
  if(!existsSync(cfTarget)){created.push(cfTarget);copyFileSync(join(src,'cloudflared.exe'),cfTarget);}
  // 상태 폴더는 새로 쓸 설정 기준으로 정합니다(덮어쓸 예전 temporary.env를 읽지 않음). 실행 중 관리자도 같은 규칙(환경 변수 → temporary.env → deploy)을 씁니다.
  const stateValue=String(process.env.RADIOMATE_STATE_DIR||env.RADIOMATE_STATE_DIR||'').trim(),state=stateValue?resolve(root,stateValue):deploy,configTarget=join(state,'automation.json');mkdirSync(state,{recursive:true});
  delete moved.tunnelPid;delete moved.tunnelOrigin;moved.enabled=true;
  // 설정 파일은 마지막에 씁니다. temporary.env가 있으면 "이미 설정됨"으로 보므로 맨 끝에 둡니다.
  replace(configTarget,JSON.stringify(moved,null,2));
  replace(keyTarget,key);restrict(keyTarget);
  replace(envTarget,text);restrict(envTarget);
  for(const t of backups)log(`   - 원래 있던 ${t} 는 ${t}.previous 로 남겨 두었습니다.`);
 }catch(error){
  // 되돌리기도 실패할 수 있어(파일 잠김 등) 남은 것을 모아 그대로 알려 줍니다.
  const left=[];
  for(const p of created.reverse())try{rmSync(p,{recursive:true,force:true,maxRetries:3});}catch{left.push(p);}
  for(const t of backups)try{copyFileSync(t+'.previous',t);rmSync(t+'.previous',{force:true});}catch{left.push(`${t}.previous → ${t}`);}
  if(dataExisted&&!existsSync(data))try{mkdirSync(data);}catch{}
  throw Error(`${error.message} ${left.length?`되돌리지 못한 것이 있습니다: ${left.join(', ')}. 지우거나(.previous는 원래 이름으로 되돌리고) 다시 실행하세요.`:'이번에 넣던 것은 모두 되돌렸습니다. 고친 뒤 그대로 다시 실행하면 됩니다.'}`);
 }
 if(!start){log('3/4 자동 실행은 켜지 않았습니다(--no-start).');return {src,data,started:false};}
 log('3/4 자동 실행(로그인 시 + 5분마다 확인)을 켜는 중입니다…');const startedAt=Date.now();
 try{log('   '+String(startServer(root)).trim());}catch(error){throw Error(`설정·DB는 모두 들어갔지만 자동 실행을 켜지 못했습니다(${error.message}). 가져오기를 다시 하지 말고, 이 폴더에서 node tools/install-automation.mjs 를 실행하세요.`);}
 log('4/4 서버 → 터널 → 고정 주소가 이어지는지 확인하는 중입니다 (최대 3분)…');
 const ok=await waitHealthy(root,wait,log,startedAt);return {src,data,started:true,healthy:ok};
}
// automation-status.json 의 세 상태가 모두 true 가 될 때까지 기다립니다. 이번 실행 뒤에 기록된(checkedAt) 켜진 상태만 믿습니다.
async function waitHealthy(root,wait,log,since){
 const file=join(stateDir(root),'automation-status.json'),until=Date.now()+wait;let last='';
 while(Date.now()<until){const s=readJSON(file)||{},fresh=s.enabled!==false&&Number(s.checkedAt)>since;
  const line=fresh?`서버 ${s.localHealthy?'OK':'…'} · 터널 ${s.tunnelHealthy?'OK':'…'} · 고정 주소 ${s.gatewayHealthy?'OK':'…'}`:'관리자 시작을 기다리는 중…';
  if(line!==last){log('   '+line);last=line;}if(fresh&&s.localHealthy&&s.tunnelHealthy&&s.gatewayHealthy)return true;await sleep(5000);}
 log('   3분 안에 전부 연결되지 않았습니다. 잠시 뒤 "서버상태.cmd"로 다시 확인하세요.');return false;
}
// ── 상태 보기 ──
export async function status({root=ROOT,log=console.log}={}){
 const envFile=join(root,'deploy','temporary.env');if(!existsSync(envFile)){log('이 PC에는 운영 설정(deploy/temporary.env)이 없습니다.');return null;}
 const env=parseEnv(readFileSync(envFile,'utf8')),state=stateDir(root),config=readJSON(join(state,'automation.json'))||{},s=readJSON(join(state,'automation-status.json'))||{};
 const local=await healthy(`http://127.0.0.1:${port(env)}/health`),gateway=config.gatewayUrl?await healthy(config.gatewayUrl+'/health'):false;
 log(`자동 실행: ${config.enabled===false?'꺼짐':'켜짐'}  ·  마지막 점검: ${s.checkedAt?new Date(s.checkedAt).toLocaleString('ko-KR'):'없음'}`);
 log(`이 PC 서버: ${local?'정상':'응답 없음'}  ·  터널: ${s.tunnelHealthy?'정상':'확인 안 됨'}  ·  고정 주소: ${gateway?'정상':'응답 없음'}`);
 if(config.gatewayUrl)log(`\nDJ 연결 주소: ${config.gatewayUrl}/start\n(맞춤 초대: ${config.gatewayUrl}/start?dj=스푼아이디)`);
 const hint=pendingExportHint(state);if(hint)log(hint);
 return {local,gateway,tunnel:!!s.tunnelHealthy};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [command,...rest]=process.argv.slice(2),flags=new Set(rest.filter(a=>a.startsWith('--'))),path=rest.find(a=>!a.startsWith('--'));
 const run=command==='export'?()=>exportPackage(path?{dest:resolve(path,FOLDER)}:{}).then(r=>console.log(`\n다음 단계:\n 1) ${r.dest} 폴더를 USB 등으로 새 PC의 사용자 폴더(C:\\Users\\이름)나 USB 최상위로 옮기세요.\n 2) 새 PC의 라디오메이트 폴더에서 "서버옮기기-2-새PC에서.cmd"를 실행하세요.\n 이 폴더에는 비밀값이 있습니다. 채팅·클라우드에 올리지 말고, 옮긴 뒤에는 지우세요.\n 이 PC의 서버는 꺼졌고 자동 실행도 해제했습니다. 다시 켜려면: node tools/install-automation.mjs`))
  :command==='import'?()=>importPackage({src:path?resolve(path):undefined,start:!flags.has('--no-start'),force:flags.has('--force')}).then(async r=>{if(!r.started)return;console.log('');await status();if(r.healthy)console.log(`\n이전 완료. 이전 폴더(${r.src})에는 비밀값이 있으니 확인 후 지우세요.`);else{console.log(`\n아직 전부 연결되지 않았습니다. "서버상태.cmd"에서 모두 정상이 될 때까지 이전 폴더(${r.src})를 지우지 마세요.`);process.exitCode=1;}})
  :command==='status'?()=>status():null;
 if(!run){console.log('사용법: node tools/server-move.mjs export [USB 경로] | import [이전 폴더] | status');process.exitCode=1;}
 else run().catch(error=>{console.error('\n[중단] '+error.message);process.exitCode=1;});
}
