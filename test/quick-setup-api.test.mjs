// 관리 화면 "한 번에 시작하기" 버튼이 쓰는 POST /api/quick-setup 를 실제 서버로 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';

test('관리 화면 한 번에 시작하기 API: 시작 세트 적용·멱등·로그인 필요',{timeout:30000},async()=>{
  const {spawn}=await import('node:child_process'),{mkdtempSync,rmSync}=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
  const dir=mkdtempSync(join(tmpdir(),'radio-dj-status-'));
  const proc=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,HOST:'127.0.0.1',PORT:'0',DATA_DIR:dir,NODE_ENV:'development',PUBLIC_URL:'http://localhost:4310',SPOON_CLIENT_ID:'',SPOON_CLIENT_SECRET:''},stdio:['ignore','pipe','pipe']});
  try{
    const address=await new Promise((resolve,reject)=>{let out='';const timer=setTimeout(()=>reject(Error('start timeout')),15000);proc.stdout.on('data',c=>{out+=c;const m=out.match(/http:\/\/127\.0\.0\.1:\d+/);if(m){clearTimeout(timer);resolve(m[0]);}});proc.once('exit',code=>reject(Error('server exited '+code)));});
    const login=await fetch(address+'/api/demo',{method:'POST'});const cookie=login.headers.get('set-cookie').split(';')[0],{csrf}=await login.json();
    const headers={Cookie:cookie,'X-CSRF-Token':csrf,'Content-Type':'application/json'};
    const post=async(path,body)=>{const res=await fetch(address+path,{method:'POST',headers,body:JSON.stringify(body)});return {status:res.status,body:await res.json()};};
    const get=async path=>(await fetch(address+path,{headers})).json();
    const before=await get('/api/room');assert.equal(Object.keys(before.settings.donationReactions||{}).length,0);
    let res=await post('/api/quick-setup',{});assert.equal(res.status,200);assert.ok(res.body.changed.length>=2);assert.match(res.body.text,/빠른 설정 완료/);
    const room=await get('/api/room');assert.equal(Object.keys(room.settings.donationReactions).length,7);assert.equal(room.settings.quiz,true);assert.equal(room.settings.fishing,true);
    res=await post('/api/quick-setup',{});assert.deepEqual(res.body.changed,[]);
    assert.equal((await fetch(address+'/api/quick-setup',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status,401);
  }finally{if(proc.exitCode===null){const done=new Promise(r=>proc.once('exit',r));proc.kill();await done;}rmSync(dir,{recursive:true,force:true});}
});
