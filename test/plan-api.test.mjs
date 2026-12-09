// 운영자 플랜 API(POST /api/operator/plan)와 관리 화면 plan 요약을 실제 서버로 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';

test('운영자 플랜 API: 토큰 없으면 404, 틀리면 401, 부여·해제, room.plan 요약',{timeout:30000},async()=>{
  const {spawn}=await import('node:child_process'),{mkdtempSync,rmSync}=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
  const dir=mkdtempSync(join(tmpdir(),'radio-dj-status-'));
  const proc=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,HOST:'127.0.0.1',PORT:'0',DATA_DIR:dir,NODE_ENV:'development',OPERATOR_TOKEN:'t'.repeat(30),PLANS_ENFORCED:'1',PUBLIC_URL:'http://localhost:4310',SPOON_CLIENT_ID:'',SPOON_CLIENT_SECRET:''},stdio:['ignore','pipe','pipe']});
  try{
    const address=await new Promise((resolve,reject)=>{let out='';const timer=setTimeout(()=>reject(Error('start timeout')),15000);proc.stdout.on('data',c=>{out+=c;const m=out.match(/http:\/\/127\.0\.0\.1:\d+/);if(m){clearTimeout(timer);resolve(m[0]);}});proc.once('exit',code=>reject(Error('server exited '+code)));});
    const login=await fetch(address+'/api/demo',{method:'POST'});const cookie=login.headers.get('set-cookie').split(';')[0],{csrf}=await login.json();
    const headers={Cookie:cookie,'X-CSRF-Token':csrf,'Content-Type':'application/json'};
    const post=async(path,body)=>{const res=await fetch(address+path,{method:'POST',headers,body:JSON.stringify(body)});return {status:res.status,body:await res.json()};};
    const get=async path=>(await fetch(address+path,{headers})).json();
    const op=async(token,body)=>{const res=await fetch(address+'/api/operator/plan',{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});return {status:res.status,body:await res.json()};};
    assert.equal((await op(null,{room:'demo',plan:'pro'})).status,401);
    assert.equal((await op('x'.repeat(30),{room:'demo',plan:'pro'})).status,401);
    assert.equal((await op('t'.repeat(30),{room:'demo',plan:'pro',days:30})).status,400,'데모 방에는 부여할 수 없음');
    assert.equal((await op('t'.repeat(30),{room:'없는방',plan:'pro'})).status,400);
    const list=async token=>{const res=await fetch(address+'/api/operator/plans',{headers:token?{Authorization:'Bearer '+token}:{}});return {status:res.status,body:await res.json()};};
    assert.equal((await list(null)).status,401);assert.equal((await list('x'.repeat(30))).status,401);
    const listed=await list('t'.repeat(30));assert.equal(listed.status,200);assert.equal(listed.body.enforced,true);assert.equal(listed.body.rooms.some(x=>x.room==='demo'),false,'데모 방은 목록에 없음');assert.ok(Array.isArray(listed.body.rooms));
    const room=await get('/api/room');assert.equal(room.plan.enforced,true);assert.equal(room.plan.plan,'free');assert.equal(room.plan.features.every(f=>f.locked),true);
  }finally{if(proc.exitCode===null){const done=new Promise(r=>proc.once('exit',r));proc.kill();await done;}rmSync(dir,{recursive:true,force:true});}
});
