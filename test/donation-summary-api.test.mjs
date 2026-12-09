// 이번 방송 후원 API(GET /api/donation-summary)의 로그인·데모 방 처리를 실제 서버로 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';

test('후원 합계 API: 로그인 필요(401), 데모 방은 안내 오류(400)',{timeout:30000},async()=>{
  const {spawn}=await import('node:child_process'),{mkdtempSync,rmSync}=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
  const dir=mkdtempSync(join(tmpdir(),'radio-dj-status-'));
  const proc=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,HOST:'127.0.0.1',PORT:'0',DATA_DIR:dir,NODE_ENV:'development',OPERATOR_TOKEN:'t'.repeat(30),PLANS_ENFORCED:'1',PUBLIC_URL:'http://localhost:4310',SPOON_CLIENT_ID:'',SPOON_CLIENT_SECRET:''},stdio:['ignore','pipe','pipe']});
  try{
    const address=await new Promise((resolve,reject)=>{let out='';const timer=setTimeout(()=>reject(Error('start timeout')),15000);proc.stdout.on('data',c=>{out+=c;const m=out.match(/http:\/\/127\.0\.0\.1:\d+/);if(m){clearTimeout(timer);resolve(m[0]);}});proc.once('exit',code=>reject(Error('server exited '+code)));});
    const login=await fetch(address+'/api/demo',{method:'POST'});const cookie=login.headers.get('set-cookie').split(';')[0],{csrf}=await login.json();
    const headers={Cookie:cookie,'X-CSRF-Token':csrf,'Content-Type':'application/json'};
    const post=async(path,body)=>{const res=await fetch(address+path,{method:'POST',headers,body:JSON.stringify(body)});return {status:res.status,body:await res.json()};};
    const get=async path=>(await fetch(address+path,{headers})).json();
    const res=await fetch(address+'/api/donation-summary',{headers});
    assert.equal(res.status,400);assert.match((await res.json()).error,/데모 방/);
    assert.equal((await fetch(address+'/api/donation-summary')).status,401);
  }finally{if(proc.exitCode===null){const done=new Promise(r=>proc.once('exit',r));proc.kill();await done;}rmSync(dir,{recursive:true,force:true});}
});
