// 시작 마법사(POST /api/setup-step)와 백업 이름표·복원 미리보기(POST /api/restore-preview)를 실제 서버로 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';

test('마법사 단계 API와 백업 미리보기 API: 적용·이름표·미리보기·로그인 필요',{timeout:30000},async()=>{
  const {spawn}=await import('node:child_process'),{mkdtempSync,rmSync}=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
  const dir=mkdtempSync(join(tmpdir(),'radio-dj-status-'));
  const proc=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,HOST:'127.0.0.1',PORT:'0',DATA_DIR:dir,NODE_ENV:'development',PUBLIC_URL:'http://localhost:4310',SPOON_CLIENT_ID:'',SPOON_CLIENT_SECRET:''},stdio:['ignore','pipe','pipe']});
  try{
    const address=await new Promise((resolve,reject)=>{let out='';const timer=setTimeout(()=>reject(Error('start timeout')),15000);proc.stdout.on('data',c=>{out+=c;const m=out.match(/http:\/\/127\.0\.0\.1:\d+/);if(m){clearTimeout(timer);resolve(m[0]);}});proc.once('exit',code=>reject(Error('server exited '+code)));});
    const login=await fetch(address+'/api/demo',{method:'POST'});const cookie=login.headers.get('set-cookie').split(';')[0],{csrf}=await login.json();
    const headers={Cookie:cookie,'X-CSRF-Token':csrf,'Content-Type':'application/json'};
    const post=async(path,body)=>{const res=await fetch(address+path,{method:'POST',headers,body:JSON.stringify(body)});return {status:res.status,body:await res.json()};};
    const get=async path=>(await fetch(address+path,{headers})).json();
    let res=await post('/api/setup-step',{step:'menu'});assert.equal(res.status,200);assert.match(res.body.text,/메뉴판 7개/);
    res=await post('/api/setup-step',{step:'schedule',value:'매주 금 밤 10시'});assert.equal(res.status,200);
    res=await post('/api/setup-step',{step:'talk',value:'시끄러움'});assert.equal(res.status,400);
    let room=await get('/api/room');assert.equal(room.settings.regularSchedule,'매주 금 밤 10시');assert.equal(Object.keys(room.settings.donationReactions).length,7);
    const label=room.backups.find(b=>b.reason==='처음 시작 마법사 직전');assert.ok(label,'마법사 직전 백업에 이름표가 붙어야 함');
    assert.equal(room.guided,undefined,'안내받은 사람 목록은 화면에 보내지 않음');
    const preview=await post('/api/restore-preview',{id:label.id});assert.equal(preview.status,200);assert.match(preview.body.message,/메뉴판 7개 → 0개|바뀌/);assert.equal(preview.body.label,'처음 시작 마법사 직전');
    assert.equal((await post('/api/restore-preview',{id:'없는백업'})).status,400);
    assert.equal((await fetch(address+'/api/setup-step',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status,401);
  }finally{if(proc.exitCode===null){const done=new Promise(r=>proc.once('exit',r));proc.kill();await done;}rmSync(dir,{recursive:true,force:true});}
});
