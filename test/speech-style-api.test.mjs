// 관리 화면 봇 말씨 API(POST /api/speech-style)를 실제 서버로 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';

test('말씨 API: 설정·친해지기 시작 시각·잘못된 값·로그인 필요',{timeout:30000},async()=>{
  const {spawn}=await import('node:child_process'),{mkdtempSync,rmSync}=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
  const dir=mkdtempSync(join(tmpdir(),'radio-dj-status-'));
  const proc=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,HOST:'127.0.0.1',PORT:'0',DATA_DIR:dir,NODE_ENV:'development',OPERATOR_TOKEN:'t'.repeat(30),PLANS_ENFORCED:'1',PUBLIC_URL:'http://localhost:4310',SPOON_CLIENT_ID:'',SPOON_CLIENT_SECRET:''},stdio:['ignore','pipe','pipe']});
  try{
    const address=await new Promise((resolve,reject)=>{let out='';const timer=setTimeout(()=>reject(Error('start timeout')),15000);proc.stdout.on('data',c=>{out+=c;const m=out.match(/http:\/\/127\.0\.0\.1:\d+/);if(m){clearTimeout(timer);resolve(m[0]);}});proc.once('exit',code=>reject(Error('server exited '+code)));});
    const login=await fetch(address+'/api/demo',{method:'POST'});const cookie=login.headers.get('set-cookie').split(';')[0],{csrf}=await login.json();
    const headers={Cookie:cookie,'X-CSRF-Token':csrf,'Content-Type':'application/json'};
    const post=async(path,body)=>{const res=await fetch(address+path,{method:'POST',headers,body:JSON.stringify(body)});return {status:res.status,body:await res.json()};};
    const get=async path=>(await fetch(address+path,{headers})).json();
    let res=await post('/api/speech-style',{style:'반말'});assert.equal(res.status,200);
    let room=await get('/api/room');assert.equal(room.speechStyle,'반말');
    res=await post('/api/speech-style',{style:'친해지기'});assert.equal(res.status,200);
    room=await get('/api/room');assert.equal(room.speechStyle,'친해지기');assert.ok(room.speechSince>0);
    assert.equal((await post('/api/speech-style',{style:'외계어'})).status,400);
    res=await post('/api/speech-style',{style:'존댓말'});assert.equal(res.status,200);
    room=await get('/api/room');assert.equal(room.speechStyle,undefined);
    assert.equal((await fetch(address+'/api/speech-style',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status,401);
  }finally{if(proc.exitCode===null){const done=new Promise(r=>proc.once('exit',r));proc.kill();await done;}rmSync(dir,{recursive:true,force:true});}
});
