// 실제 브라우저에서 쓰는 쿠키/OAuth 경로를 통과한다. 통신은 루프백의 모의 스푼으로만 전송한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';

test('회원 화면, PIN과 공식 OAuth 분리, 운영자 승인, 두 DJ의 후기 소유권·CSRF', {timeout:90000},async t=>{
  let account='test-admin';
  const mock=createServer(async(req,res)=>{
    for await(const _ of req){}
    if(req.url==='/v1/oauth/token')res.end(JSON.stringify({access_token:'mock-token-'+account,refresh_token:'mock-refresh',expires_in:3600}));
    else if(req.url==='/v1/me')res.end(JSON.stringify({userId:account,nickname:account==='test-admin'?'새벽지기':'아침바다'}));
    else{res.writeHead(404);res.end();}
  });
  mock.listen(0,'127.0.0.1');await once(mock,'listening');
  const data=mkdtempSync(join(tmpdir(),'member-http-'));
  const proc=spawn(process.execPath,['server.mjs'],{
    cwd:new URL('..',import.meta.url),stdio:['ignore','pipe','pipe'],
    env:{...process.env,HOST:'127.0.0.1',PORT:'0',DATA_DIR:data,NODE_ENV:'development',PUBLIC_URL:'http://localhost:4310',
      SPOON_CLIENT_ID:'test',SPOON_CLIENT_SECRET:'test',TOKEN_KEY:'ab'.repeat(32),SPOON_API_BASE:'http://127.0.0.1:'+mock.address().port,
      RADIOMATE_APPROVAL:'manual',RADIOMATE_ADMIN_SPOON_IDS:'test-admin',RADIOMATE_OPEN_CHAT:'https://open.kakao.com/o/testGroup',AUTO_OPERATIONS:'0'}
  });
  t.after(async()=>{
    if(proc.exitCode===null&&proc.signalCode===null){const exited=once(proc,'exit');proc.kill();await exited;}
    mock.closeAllConnections();await new Promise(resolve=>mock.close(resolve));
    rmSync(data,{recursive:true,force:true});
  });
  const base=await new Promise((resolve,reject)=>{
    let out='',err='';
    const timer=setTimeout(()=>reject(Error('startup timeout '+err)),30000);
    proc.stdout.on('data',chunk=>{out+=chunk;const match=out.match(/http:\/\/127\.0\.0\.1:\d+/);if(match){clearTimeout(timer);resolve(match[0]);}});
    proc.stderr.on('data',chunk=>{err+=chunk;});
    proc.on('exit',code=>{clearTimeout(timer);reject(Error('exit '+code+' '+err));});
  });
  const get=(path,headers={})=>fetch(base+path,{headers,redirect:'manual'});
  const post=(path,data,headers={})=>fetch(base+'/api/member/'+path,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(data)});
  const hub=async headers=>(await get('/api/member/hub',headers)).json();
  const login=async id=>{
    account=id;
    const start=await get('/oauth/start?return_to=guide'),state=new URL(start.headers.get('location')).searchParams.get('state');
    const callback=await get('/oauth/callback?state='+state+'&code=test',{Cookie:start.headers.get('set-cookie').split(';')[0]});
    assert.equal(callback.status,302);assert.equal(callback.headers.get('location'),'/studio-guide#account');
    const Cookie=callback.headers.getSetCookie().find(c=>c.startsWith('studio=')).split(';')[0];
    const s=await(await get('/api/session',{Cookie})).json();
    assert.equal(s.room,id);return {Cookie,'X-CSRF-Token':s.csrf};
  };
  for(const path of ['/studio-guide','/studio-guide/','/studio-guide.css','/studio-guide.mjs','/live-desk.css','/live-desk.mjs','/game-rules.mjs']){
    const res=await get(path);assert.equal(res.status,200,path);assert.ok((await res.text()).length>300);
  }
  const guest={'X-Radio-Join':'1'},input={nickname:'새벽지기',pin:'0123'};
  assert.equal((await get('/api/member/hub',{Origin:'https://wrong.invalid'})).status,403);
  assert.equal((await post('apply',input)).status,403);
  const apply=await post('apply',input,guest);
  assert.equal(apply.status,201);
  const joined=await apply.json();
  assert.equal(joined.application.status,'pending');assert.equal(joined.group,'');
  assert.ok(!('key' in joined));
  const cookie=apply.headers.get('set-cookie');
  assert.match(cookie,/HttpOnly/);assert.match(cookie,/SameSite=Strict/);assert.match(cookie,/Path=\/api\/member/);
  guest.Cookie=cookie.split(';')[0];
  assert.equal((await get('/api/room',guest)).status,401);
  assert.equal((await get('/api/member/queue',guest)).status,401);
  assert.equal((await post('lookup',{...input,pin:'0124'},guest)).status,403);
  assert.equal((await post('lookup',input,{'X-Radio-Join':'1'})).status,403);
  assert.equal((await hub(guest)).hasRequest,true);
  const demo=await fetch(base+'/api/demo',{method:'POST'});
  const simulated={Cookie:demo.headers.get('set-cookie').split(';')[0],'X-CSRF-Token':(await demo.json()).csrf};
  assert.equal((await post('review',{action:'save'},simulated)).status,403);
  const admin=await login('test-admin'),dj=await login('other-dj');
  assert.equal((await get('/api/member/queue',dj)).status,403);
  const queue=await(await get('/api/member/queue',admin)).json();
  assert.equal(queue.applications.length,1);
  const decision={id:queue.applications[0].id,decision:'approved'};
  assert.equal((await post('decision',decision,dj)).status,403);
  assert.equal((await post('decision',decision,{Cookie:admin.Cookie})).status,403);
  assert.equal((await post('decision',decision,admin)).status,200);
  const result=await(await post('lookup',input,guest)).json();
  assert.equal(result.application.status,'approved');assert.match(result.group,/open\.kakao\.com/);
  assert.equal((await get('/api/room',guest)).status,401);
  assert.equal((await post('finish',{},{...dj,Cookie:dj.Cookie+'; '+guest.Cookie})).status,200);
  assert.equal((await hub(guest)).hasRequest,false);
  const form={action:'save',visibility:'public',body:'테스트 글입니다. <img src=x onerror=bad()>'};
  assert.equal((await post('review',form,{Cookie:dj.Cookie,'X-CSRF-Token':admin['X-CSRF-Token']})).status,403);
  assert.equal((await post('review',form,dj)).status,200);
  const anon=await hub(),own=(await hub(dj)).own;
  assert.equal(anon.total,1);assert.equal(anon.reviews[0].body,form.body);
  assert.equal(anon.reviews[0].nickname,'아침바다');assert.equal(anon.own,null);
  assert.doesNotMatch(JSON.stringify(anon),/test-admin|other-dj|mock-token|testGroup|"pin"/);
  assert.equal((await post('review',{...form,id:own.id,updated:own.updated},admin)).status,409);
  assert.equal((await post('review',{...form,id:own.id,updated:own.updated,visibility:'private'},dj)).status,200);
  assert.equal((await hub()).total,0);
  assert.equal((await post('review',{action:'delete',id:own.id},admin)).status,404);
  assert.equal((await post('review',{action:'delete',id:own.id},dj)).status,200);
  assert.equal((await hub(dj)).own,null);
});
