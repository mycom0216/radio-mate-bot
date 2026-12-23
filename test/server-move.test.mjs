// 서버 이전 도구(tools/server-move.mjs): 기존 PC에서 내보낸 설정·DB가 새 PC에 그대로 들어가는지, 덮어쓰기를 막는지, 경로를 새 PC에 맞게 고치는지,
// 그리고 중간에 실패해도 기존 서버가 꺼진 채 남거나 새 PC에 반쯤 들어간 상태가 남지 않는지 확인합니다.
// 실제 서버 종료·자동 실행 등록은 Windows 예약 작업을 건드리므로 시험에서는 가짜 함수(stopServer·restartServer·startServer)로 바꿔 끼웁니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,rmSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,win32} from 'node:path';
import {parseEnv} from 'node:util';
import {localizeEnv,exportPackage,importPackage,validPackage,packageCandidates,choosePackage,status,FORMAT,FOLDER,EXPORT_MARK} from '../tools/server-move.mjs';

const quiet=()=>{};
function oldServer(base,{dataDir='./data-public'}={}){
  const root=join(base,'old'),data=dataDir.startsWith('./')?join(root,dataDir.slice(2)):dataDir;
  mkdirSync(join(root,'deploy'),{recursive:true});mkdirSync(join(data,'voice'),{recursive:true});
  writeFileSync(join(root,'deploy','temporary.env'),`HOST=127.0.0.1\r\nPORT=1\r\nPUBLIC_URL=https://gw.example\r\nDATA_DIR=${dataDir}\r\nSPOON_CLIENT_SECRET='s3cret'\r\nTOKEN_KEY=${'ab'.repeat(32)}\r\n`);
  writeFileSync(join(root,'deploy','gateway-router.key'),'router-key');
  writeFileSync(join(root,'deploy','automation.json'),JSON.stringify({enabled:true,gatewayUrl:'https://gw.example',sequence:5,tunnelPid:4321,tunnelOrigin:'https://old.trycloudflare.com'}));
  writeFileSync(join(root,'deploy','cloudflared.exe'),'fake-binary');
  writeFileSync(join(data,'studio.sqlite'),'db-bytes');writeFileSync(join(data,'voice','a.webm'),'voice');writeFileSync(join(data,'server.lock'),'0'); // 내용은 상관없음(옮기지 않는지만 확인). 실제 PID와 겹치지 않게 0
  writeFileSync(join(data,'server-lease.sqlite'),'lock');
  writeFileSync(join(data,'server-lease.sqlite-journal'),'temporary');
  return {root,data};
}
const scratch=()=>mkdtempSync(join(tmpdir(),'radiomate-move-'));

test('absolute paths from the old PC are rewritten for the new PC and everything else is kept',()=>{
  const {text,notes}=localizeEnv('PORT=4395\r\nDATA_DIR=C:/Users/old/RadioMate/data\r\nRADIOMATE_STATE_DIR="D:\\state"\r\nSPOON_CLIENT_SECRET=\'x=y\'\r\n');
  const env=parseEnv(text);
  assert.equal(env.DATA_DIR,'./data-public');assert.equal(env.RADIOMATE_STATE_DIR,undefined);assert.equal(env.PORT,'4395');assert.equal(env.SPOON_CLIENT_SECRET,'x=y');
  assert.equal(notes.length,2);
  assert.equal(localizeEnv('DATA_DIR=/srv/radiomate/data').notes.length,1,'POSIX absolute paths count too');
  assert.equal(localizeEnv('DATA_DIR=./data-public\nPORT=1').text,'DATA_DIR=./data-public\nPORT=1','relative paths stay as they are');
});

test('export then import moves settings, keys and the database to a new PC without the old run lock',async()=>{
  const base=scratch();
  try{
    const {root}=oldServer(base),pkg=join(base,'usb',FOLDER);
    const out=await exportPackage({root,dest:pkg,stop:false,log:quiet});
    assert.equal(out.files,2,'only studio.sqlite and voice/a.webm move to the new PC');
    assert.equal(validPackage(pkg),true);
    const manifest=JSON.parse(readFileSync(join(pkg,'manifest.json'),'utf8'));assert.equal(manifest.format,FORMAT);assert.equal(manifest.gatewayUrl,'https://gw.example');assert.equal(manifest.dataFiles,2);
    assert.doesNotMatch(readFileSync(join(pkg,'manifest.json'),'utf8'),/s3cret|router-key/,'the manifest must not repeat secrets');
    const moved=JSON.parse(readFileSync(join(pkg,'automation.json'),'utf8'));assert.equal(moved.tunnelPid,undefined);assert.equal(moved.tunnelOrigin,undefined);assert.equal(moved.sequence,5);assert.equal(moved.enabled,true);
    assert.equal(existsSync(join(pkg,'data','server.lock')),false);
    assert.equal(existsSync(join(pkg,'data','server-lease.sqlite')),false);
    assert.equal(existsSync(join(pkg,'data','server-lease.sqlite-journal')),false);
    await assert.rejects(exportPackage({root,dest:pkg,stop:false,log:quiet}),/비어 있지 않습니다/,'an existing package is never overwritten');

    const fresh=join(base,'laptop');mkdirSync(fresh);
    const result=await importPackage({root:fresh,src:pkg,start:false,log:quiet});
    assert.equal(result.started,false);
    assert.equal(readFileSync(join(fresh,'deploy','gateway-router.key'),'utf8'),'router-key');
    assert.equal(parseEnv(readFileSync(join(fresh,'deploy','temporary.env'),'utf8')).SPOON_CLIENT_SECRET,'s3cret');
    assert.equal(readFileSync(join(fresh,'data-public','studio.sqlite'),'utf8'),'db-bytes');
    assert.equal(readFileSync(join(fresh,'data-public','voice','a.webm'),'utf8'),'voice');
    assert.equal(existsSync(join(fresh,'data-public.importing')),false);
    assert.equal(readFileSync(join(fresh,'deploy','cloudflared.exe'),'utf8'),'fake-binary');
    assert.equal(JSON.parse(readFileSync(join(fresh,'deploy','automation.json'),'utf8')).gatewayUrl,'https://gw.example');
    await assert.rejects(importPackage({root:fresh,src:pkg,start:false,log:quiet}),/이미 운영 설정/,'an existing server configuration is never overwritten');
  }finally{rmSync(base,{recursive:true,force:true});}
});

test('an old absolute DATA_DIR lands inside the new checkout, and missing pieces stop before anything is written',async()=>{
  const base=scratch();
  try{
    const {root}=oldServer(base,{dataDir:join(base,'elsewhere','data').replaceAll('\\','/')}),pkg=join(base,FOLDER);
    await exportPackage({root,dest:pkg,stop:false,log:quiet});
    const fresh=join(base,'laptop');mkdirSync(fresh);
    await importPackage({root:fresh,src:pkg,start:false,log:quiet});
    assert.equal(parseEnv(readFileSync(join(fresh,'deploy','temporary.env'),'utf8')).DATA_DIR,'./data-public');
    assert.equal(readFileSync(join(fresh,'data-public','studio.sqlite'),'utf8'),'db-bytes');

    rmSync(join(pkg,'cloudflared.exe'));const other=join(base,'laptop2');mkdirSync(other);
    await assert.rejects(importPackage({root:other,src:pkg,start:false,log:quiet}),/cloudflared/);
    assert.equal(existsSync(join(other,'deploy','temporary.env')),false,'nothing is written when the tunnel program is missing');
    await assert.rejects(importPackage({root:other,src:join(base,'nothing-here'),start:false,log:quiet}),/이전 폴더가 아닙니다/);
    await assert.rejects(exportPackage({root:other,dest:join(base,'x'),stop:false,log:quiet}),/운영 서버 설정/,'a PC without a running setup cannot export');
  }finally{rmSync(base,{recursive:true,force:true});}
});

test('export checks the destination before stopping the old server and never writes secrets inside the checkout',async()=>{
  const base=scratch();
  try{
    const {root}=oldServer(base);let stops=0;const stopServer=()=>{stops++;};
    await assert.rejects(exportPackage({root,dest:join(root,FOLDER),stopServer,log:quiet}),/폴더 안/);
    const small=join(base,'small-usb',FOLDER);
    await assert.rejects(exportPackage({root,dest:small,stopServer,freeSpace:()=>1024,log:quiet}),/용량/);
    assert.equal(stops,0,'the old server keeps running when the destination is unusable');
    assert.equal(existsSync(small),false,'the folder created for the probe is removed again');
  }finally{rmSync(base,{recursive:true,force:true});}
});

test('a copy failure after stopping removes the partial package and restarts the old server',async()=>{
  const base=scratch();
  try{
    const {root}=oldServer(base),pkg=join(base,'usb',FOLDER),calls=[];
    await assert.rejects(exportPackage({root,dest:pkg,log:quiet,stopServer:()=>calls.push('stop'),restartServer:()=>calls.push('restart'),
      copyData:()=>{throw Object.assign(Error('no space left on device'),{code:'ENOSPC'});},waitOptions:{steady:0,every:10}}),/ENOSPC.*다시 켰습니다/);
    assert.deepEqual(calls,['stop','restart']);
    assert.equal(existsSync(pkg),false);
  }finally{rmSync(base,{recursive:true,force:true});}
});

test('a failed export never switches on a server that was deliberately off, and reports a failed restart honestly',async()=>{
  const base=scratch();
  try{
    const {root,data}=oldServer(base),calls=[];
    writeFileSync(join(root,'deploy','automation.json'),JSON.stringify({enabled:false,gatewayUrl:'https://gw.example'}));
    const fail=()=>{throw Object.assign(Error('busy'),{code:'EBUSY'});};
    await assert.rejects(exportPackage({root,dest:join(base,'a',FOLDER),log:quiet,stopServer:()=>calls.push('stop'),restartServer:()=>calls.push('restart'),copyData:fail,waitOptions:{steady:0,every:10}}),/원래 꺼져 있어서/);
    assert.deepEqual(calls,['stop'],'automation that was off stays off');
    // 서버가 끝내 꺼지지 않는 경우(여기서는 이 시험 프로세스의 PID를 잠금 파일에 넣어 흉내): 복사하지 않고, 다시 켜기 실패도 그대로 알립니다.
    writeFileSync(join(root,'deploy','automation.json'),JSON.stringify({enabled:true,gatewayUrl:'https://gw.example'}));
    writeFileSync(join(data,'server.lock'),String(process.pid));
    await assert.rejects(exportPackage({root,dest:join(base,'b',FOLDER),log:quiet,stopServer:()=>{},restartServer:()=>{throw Error('denied');},waitOptions:{timeout:200,every:20,steady:0,graceForManager:0}}),/꺼지지 않아.*다시 켜지 못했습니다/);
    assert.equal(existsSync(join(base,'b',FOLDER)),false);
  }finally{rmSync(base,{recursive:true,force:true});}
});

test('an export interrupted after stopping is remembered, so the next run restores the server and status explains how to restart it',async()=>{
  const base=scratch();
  try{
    const {root}=oldServer(base),deploy=join(root,'deploy'),mark=join(deploy,EXPORT_MARK),calls=[];
    // 끊긴 내보내기의 흔적: 자동 실행은 꺼졌고(enabled:false) 표시 파일에는 원래 켜져 있었다고 적혀 있음. 그 자리에 만들다 만 이전 폴더도 남아 있음.
    writeFileSync(join(deploy,'automation.json'),JSON.stringify({enabled:false,gatewayUrl:'https://gw.example'}));
    writeFileSync(mark,JSON.stringify({enabledBefore:true,startedAt:'2026-12-20T01:00:00.000Z'}));
    const leftover=join(base,'usb',FOLDER);mkdirSync(leftover,{recursive:true});writeFileSync(join(leftover,'temporary.env'),'partial');
    await assert.rejects(exportPackage({root,dest:leftover,log:quiet,stopServer:()=>{},restartServer:()=>{}}),/비어 있지 않습니다[\s\S]*install-automation/,'the error explains the server may still be off');
    const lines=[];await status({root,log:l=>lines.push(l)});assert.match(lines.join('\n'),/끝나지 않아[\s\S]*install-automation/);
    await assert.rejects(exportPackage({root,dest:join(base,'usb2',FOLDER),log:quiet,stopServer:()=>calls.push('stop'),restartServer:()=>calls.push('restart'),
      copyData:()=>{throw Object.assign(Error('full'),{code:'ENOSPC'});},waitOptions:{steady:0,every:10}}),/다시 켰습니다/);
    assert.deepEqual(calls,['stop','restart'],'enabled:false left by the interrupted run does not stop the server from being restored');
    assert.equal(existsSync(mark),false,'the marker is cleared once the server is back on');
    // 정상 내보내기는 표시를 남기지 않습니다(끝나면 지움). stop:false(시험)에서는 처음부터 만들지 않습니다.
    await exportPackage({root,dest:join(base,'usb3',FOLDER),log:quiet,stopServer:()=>{},restartServer:()=>{},waitOptions:{steady:0,every:10}});
    assert.equal(existsSync(mark),false);
    await exportPackage({root,dest:join(base,'usb4',FOLDER),stop:false,log:quiet});assert.equal(existsSync(mark),false);
  }finally{rmSync(base,{recursive:true,force:true});}
});

test('a stale export marker never overrides what the user decided afterwards',async()=>{
  const {clearsExportMark,clearExportMark}=await import('../tools/runtime-policy.mjs');
  assert.equal(clearsExportMark(false,{}),true,'switching autostart on by hand clears the marker');
  assert.equal(clearsExportMark(true,{}),true,'switching it off by hand clears the marker too');
  assert.equal(clearsExportMark(true,{RADIOMATE_MOVE_EXPORT:'1'}),false,'the export tool\'s own stop keeps the marker it just wrote');
  const base=scratch();
  try{
    const {root}=oldServer(base),deploy=join(root,'deploy'),mark=join(deploy,EXPORT_MARK),calls=[];
    writeFileSync(mark,JSON.stringify({enabledBefore:false,startedAt:'2026-12-01T00:00:00.000Z'}));
    const lines=[];await status({root,log:l=>lines.push(l)});assert.doesNotMatch(lines.join('\n'),/끝나지 않아/,'a server that was off before needs no warning');
    // 표시에는 "원래 꺼져 있었음"이 남아 있지만 지금은 켜져 있음(automation.json enabled:true) → 실패하면 다시 켜야 합니다.
    await assert.rejects(exportPackage({root,dest:join(base,'usb',FOLDER),log:quiet,stopServer:()=>calls.push('stop'),restartServer:()=>calls.push('restart'),
      copyData:()=>{throw Object.assign(Error('io'),{code:'EIO'});},waitOptions:{steady:0,every:10}}),/다시 켰습니다/);
    assert.deepEqual(calls,['stop','restart']);
    writeFileSync(mark,'{}');clearExportMark(deploy);assert.equal(existsSync(mark),false);
  }finally{rmSync(base,{recursive:true,force:true});}
});

test('Ctrl+C or closing the window while waiting for the old server to stop turns it back on and exits with 130',async()=>{
  const base=scratch();
  try{
    const {root,data}=oldServer(base),restored=join(base,'restored.txt'),dest=join(base,'usb',FOLDER);
    writeFileSync(join(data,'server.lock'),'__SELF__'); // 자식 프로세스가 자기 PID를 넣어 "서버가 아직 안 꺼짐" 상태를 만듭니다.
    const script=`import {exportPackage} from ${JSON.stringify(new URL('../tools/server-move.mjs',import.meta.url).href)};import {writeFileSync} from 'node:fs';
writeFileSync(${JSON.stringify(join(data,'server.lock'))},String(process.pid));
exportPackage({root:${JSON.stringify(root)},dest:${JSON.stringify(dest)},log:m=>{if(m.startsWith('1/3'))setTimeout(()=>process.emit('SIGINT','SIGINT'),200);},stopServer:()=>{},restartServer:()=>writeFileSync(${JSON.stringify(restored)},'yes'),waitOptions:{timeout:60000,every:50,graceForManager:600000}}).catch(()=>process.exit(2));`;
    const {spawnSync}=await import('node:child_process');
    const run=spawnSync(process.execPath,['--input-type=module','-e',script],{encoding:'utf8',timeout:60000});
    assert.equal(run.status,130,run.stderr);
    assert.match(run.stderr,/내보내기를 멈췄습니다.*다시 켰습니다/);
    assert.equal(readFileSync(restored,'utf8'),'yes','the old server is restarted');
    assert.equal(existsSync(dest),false,'the half-made package folder is removed');
    assert.equal(existsSync(join(root,'deploy',EXPORT_MARK)),false);
  }finally{rmSync(base,{recursive:true,force:true});}
});

test('importing over an existing setup with --force restores the originals if it fails and keeps them as .previous if it succeeds',async()=>{
  const base=scratch();
  try{
    const {root}=oldServer(base),pkg=join(base,FOLDER);
    await exportPackage({root,dest:pkg,stop:false,log:quiet});
    const fresh=join(base,'laptop');mkdirSync(join(fresh,'deploy'),{recursive:true});
    writeFileSync(join(fresh,'deploy','temporary.env'),'OLD=1');writeFileSync(join(fresh,'deploy','gateway-router.key'),'old-key');writeFileSync(join(fresh,'deploy','automation.json'),'{"old":true}');
    // 마지막 단계(temporary.env 백업)에서 실패하게 만듭니다: 그 백업 자리에 폴더가 있으면 복사가 실패합니다. 이때는 automation.json·gateway-router.key가 이미 덮어써진 뒤입니다.
    mkdirSync(join(fresh,'deploy','temporary.env.previous'));
    await assert.rejects(importPackage({root:fresh,src:pkg,start:false,force:true,log:quiet}),/모두 되돌렸습니다/);
    assert.equal(readFileSync(join(fresh,'deploy','gateway-router.key'),'utf8'),'old-key','overwritten key is restored from its backup');
    assert.equal(readFileSync(join(fresh,'deploy','automation.json'),'utf8'),'{"old":true}','overwritten automation.json is restored from its backup');
    assert.equal(readFileSync(join(fresh,'deploy','temporary.env'),'utf8'),'OLD=1');
    assert.equal(existsSync(join(fresh,'deploy','gateway-router.key.previous')),false);assert.equal(existsSync(join(fresh,'deploy','automation.json.previous')),false);
    assert.equal(existsSync(join(fresh,'data-public')),false,'the copied database is removed again');
    rmSync(join(fresh,'deploy','temporary.env.previous'),{recursive:true});
    await importPackage({root:fresh,src:pkg,start:false,force:true,log:quiet});
    assert.equal(readFileSync(join(fresh,'deploy','gateway-router.key'),'utf8'),'router-key');
    assert.equal(readFileSync(join(fresh,'deploy','gateway-router.key.previous'),'utf8'),'old-key');
    assert.equal(readFileSync(join(fresh,'deploy','temporary.env.previous'),'utf8'),'OLD=1');
  }finally{rmSync(base,{recursive:true,force:true});}
});

test('a failed import rolls back everything it wrote so it can simply be run again',async()=>{
  const base=scratch();
  try{
    const {root}=oldServer(base),pkg=join(base,FOLDER);
    await exportPackage({root,dest:pkg,stop:false,log:quiet});
    writeFileSync(join(pkg,'data','extra.bin'),'x'); // 보낸 목록(manifest)과 개수가 달라짐
    const fresh=join(base,'laptop');mkdirSync(fresh);
    await assert.rejects(importPackage({root:fresh,src:pkg,start:false,log:quiet}),/파일 수가 다릅니다.*되돌렸습니다/);
    assert.deepEqual(readdirSync(fresh).filter(n=>n!=='deploy'),[],'no data folder or staging folder is left');
    assert.equal(existsSync(join(fresh,'deploy','temporary.env')),false);assert.equal(existsSync(join(fresh,'deploy','cloudflared.exe')),false);
    rmSync(join(pkg,'data','extra.bin'));
    const ok=await importPackage({root:fresh,src:pkg,start:false,log:quiet});assert.equal(ok.started,false,'the same command succeeds once the package is fixed');
  }finally{rmSync(base,{recursive:true,force:true});}
});

test('import waits for a fresh healthy status and never asks to re-run import when only the autostart step failed',async()=>{
  const base=scratch();
  try{
    const {root}=oldServer(base),pkg=join(base,FOLDER);
    await exportPackage({root,dest:pkg,stop:false,log:quiet});
    const a=join(base,'laptop-a');mkdirSync(a);
    const healthyStatus=r=>{writeFileSync(join(r,'deploy','automation-status.json'),JSON.stringify({enabled:true,checkedAt:Date.now()+1,localHealthy:true,tunnelHealthy:true,gatewayHealthy:true}));return 'SCHEDULED_TASK_ENABLED';};
    assert.equal((await importPackage({root:a,src:pkg,log:quiet,startServer:healthyStatus})).healthy,true);
    const b=join(base,'laptop-b');mkdirSync(b);
    const stale=r=>{writeFileSync(join(r,'deploy','automation-status.json'),JSON.stringify({enabled:false,checkedAt:1,localHealthy:true,tunnelHealthy:true,gatewayHealthy:true}));return 'ok';};
    assert.equal((await importPackage({root:b,src:pkg,log:quiet,startServer:stale,wait:50})).healthy,false,'an old or disabled status is not treated as success');
    const c=join(base,'laptop-c');mkdirSync(c);
    await assert.rejects(importPackage({root:c,src:pkg,log:quiet,startServer:()=>{throw Error('denied');}}),/install-automation\.mjs/);
    assert.equal(existsSync(join(c,'deploy','temporary.env')),true,'settings stay in place so only the autostart step needs repeating');
  }finally{rmSync(base,{recursive:true,force:true});}
});

test('the new PC looks for the package next to the checkout, in the user folder and at USB roots, and prefers the newest one',async()=>{
  const list=packageCandidates({root:'C:\\Users\\me\\RadioMate\\radio-mate-bot',home:'C:\\Users\\me',drives:'E'});
  assert.ok(list.includes(win32.join('C:\\Users\\me\\RadioMate',FOLDER)));
  assert.ok(list.includes(win32.join('C:\\Users\\me',FOLDER)));
  assert.ok(list.includes('E:\\'+FOLDER));
  const base=scratch();
  try{
    const {root}=oldServer(base),older=join(base,'a',FOLDER),newer=join(base,'b',FOLDER);
    await exportPackage({root,dest:older,stop:false,log:quiet});await exportPackage({root,dest:newer,stop:false,log:quiet});
    const m=JSON.parse(readFileSync(join(older,'manifest.json'),'utf8'));m.createdAt='2020-01-01T00:00:00.000Z';writeFileSync(join(older,'manifest.json'),JSON.stringify(m));
    const picked=choosePackage([older,join(base,'missing'),newer]);
    assert.equal(picked.src,newer);assert.deepEqual(picked.others.map(o=>o.dir),[older]);
  }finally{rmSync(base,{recursive:true,force:true});}
});
