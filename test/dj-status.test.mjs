// DJ 상태(자리비움·화장실·통화 중 등) 알림 기능을 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {Store,Engine} from '../core.mjs';

function setup(){
  const store=new Store();store.create('a','A');store.create('b','B');let time=Date.parse('2026-12-08T00:00:00Z'),n=0;
  const engine=new Engine(store,{now:()=>time});
  const send=(message,{dj=false,room='a',user='u'}={})=>{time+=21000;return engine.handle(room,{id:`e-${++n}`,message,isDj:dj,user:{id:dj?'dj':user,nickname:dj?'디제이':'팬'}});};
  return {store,send,advance:ms=>time+=ms};
}

test('DJ sets a status with a shortcut or free text and listeners can ask for it',()=>{
  const f=setup();
  assert.equal(f.send('!상태').text,'DJ는 지금 방송 중입니다.');
  assert.match(f.send('!화장실',{dj:true}).text,/^DJ 상태: 화장실 · 잠시만 기다려 주세요!/);
  f.advance(5*60000);
  assert.match(f.send('!상태').text,/^DJ 상태: 화장실 \(5분 전부터\)$/);
  // 청취자가 상태 이름을 입력해도 상태를 바꾸지 않고 지금 상태만 알려 줍니다.
  assert.match(f.send('!통화중',{user:'v'}).text,/^DJ 상태: 화장실/);
  assert.equal(f.store.load('a').djStatus.text,'화장실');
  // 다른 방송에는 영향이 없습니다.
  assert.equal(f.send('!상태',{room:'b'}).text,'DJ는 지금 방송 중입니다.');
  assert.match(f.send('!상태 편의점 다녀올게요',{dj:true}).text,/DJ 상태: 편의점 다녀올게요/);
  assert.match(f.send('!통화중',{dj:true}).text,/DJ 상태: 통화 중/);
  assert.match(f.send('!일중',{dj:true}).text,/DJ 상태: 일하는 중/);
});

test('DJ returns with !복귀 or !상태 해제, and stale statuses expire',()=>{
  const f=setup();
  f.send('!자리비움',{dj:true});f.advance(90*60000);
  assert.match(f.send('!복귀',{dj:true}).text,/^DJ 복귀했습니다! \(자리비움 · 1시간 3\d분\)$/);
  assert.equal(f.store.load('a').djStatus,undefined);
  assert.equal(f.send('!상태').text,'DJ는 지금 방송 중입니다.');
  assert.match(f.send('!복귀',{dj:true}).text,/설정된 DJ 상태가 없습니다/);
  f.send('!식사중',{dj:true});
  assert.match(f.send('!상태 해제',{dj:true}).text,/DJ 복귀했습니다! \(식사 중/);
  f.send('!화장실',{dj:true});f.advance(13*3600000);
  assert.equal(f.send('!상태').text,'DJ는 지금 방송 중입니다.','12시간이 지난 상태는 표시하지 않습니다.');
});

test('status works in quiet mode, rejects long text, and listeners cannot change it',()=>{
  const f=setup();
  f.store.transaction('a',r=>{r.settings.quiet=true;});
  assert.match(f.send('!화장실',{dj:true}).text,/DJ 상태: 화장실/);
  assert.match(f.send('!상태').text,/DJ 상태: 화장실/);
  assert.match(f.send('!상태 '+'가'.repeat(31),{dj:true}).text,/30자 이내/);
  f.send('!상태 다른 상태');f.send('!복귀');
  assert.equal(f.store.load('a').djStatus.text,'화장실');
});

test('shared DJ status rules: set, trim, length limit, clear and expiry',async()=>{
  const {setDjStatus,activeDjStatus,djStatusLine}=await import('../dj-status.mjs');
  const r={},t=Date.parse('2026-12-08T00:00:00Z');
  assert.deepEqual(setDjStatus(r,'  편의점   다녀올게요 ',t).status,{text:'편의점 다녀올게요',since:t});
  assert.equal(djStatusLine(r,t+3*60000),'DJ 상태: 편의점 다녀올게요 (3분 전부터)');
  assert.throws(()=>setDjStatus(r,'가'.repeat(31),t),/30자 이내/);
  assert.throws(()=>setDjStatus(r,{text:'x'},t),/문구를 확인/);
  assert.equal(activeDjStatus(r,t+12*3600000),null);
  assert.deepEqual(setDjStatus(r,null,t+60000).previous,{text:'편의점 다녀올게요',since:t});assert.equal(r.djStatus,undefined);
  assert.equal(djStatusLine(r,t),'DJ는 지금 방송 중입니다.');
});

test('listener chat room data carries the active DJ status',async()=>{
  const {RoomChat}=await import('../chat-room.mjs');
  const store=new Store();store.create('a','A');let now=Date.parse('2026-12-08T00:00:00Z');const chat=new RoomChat(store,{now:()=>now});
  assert.equal(chat.publicList('a').djStatus,null);
  store.transaction('a',r=>{r.djStatus={text:'화장실',since:now};});
  assert.deepEqual(chat.publicList('a').djStatus,{text:'화장실',since:now});
  now+=13*3600000;assert.equal(chat.publicList('a').djStatus,null);store.db.close();
});

test('dashboard button API sets and clears the status shown in chat and on the listener page',{timeout:30000},async()=>{
  const {spawn}=await import('node:child_process'),{mkdtempSync,rmSync}=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
  const dir=mkdtempSync(join(tmpdir(),'radio-dj-status-'));
  const proc=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,HOST:'127.0.0.1',PORT:'0',DATA_DIR:dir,NODE_ENV:'development',PUBLIC_URL:'http://localhost:4310',SPOON_CLIENT_ID:'',SPOON_CLIENT_SECRET:''},stdio:['ignore','pipe','pipe']});
  try{
    const address=await new Promise((resolve,reject)=>{let out='';const timer=setTimeout(()=>reject(Error('start timeout')),15000);proc.stdout.on('data',c=>{out+=c;const m=out.match(/http:\/\/127\.0\.0\.1:\d+/);if(m){clearTimeout(timer);resolve(m[0]);}});proc.once('exit',code=>reject(Error('server exited '+code)));});
    const login=await fetch(address+'/api/demo',{method:'POST'});const cookie=login.headers.get('set-cookie').split(';')[0],{csrf}=await login.json();
    const headers={Cookie:cookie,'X-CSRF-Token':csrf,'Content-Type':'application/json'};
    const post=async(path,body)=>{const res=await fetch(address+path,{method:'POST',headers,body:JSON.stringify(body)});return {status:res.status,body:await res.json()};};
    const get=async path=>(await fetch(address+path,{headers})).json();
    let res=await post('/api/dj-status',{status:'화장실'});assert.equal(res.status,200);assert.equal(res.body.djStatus.text,'화장실');
    assert.equal((await get('/api/room')).djStatus.text,'화장실');
    assert.equal((await get('/api/chat')).djStatus.text,'화장실');
    res=await post('/api/test',{message:'!상태',user:'fan',name:'팬'});assert.match(res.body.text,/DJ 상태: 화장실/);
    assert.equal((await post('/api/dj-status',{status:'가'.repeat(31)})).status,400);
    res=await post('/api/dj-status',{status:null});assert.equal(res.body.djStatus,null);
    assert.equal((await get('/api/room')).djStatus,null);
    // 로그인하지 않은 요청은 상태를 바꿀 수 없습니다.
    assert.equal((await fetch(address+'/api/dj-status',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"status":"x"}'})).status,401);
  }finally{if(proc.exitCode===null){const done=new Promise(r=>proc.once('exit',r));proc.kill();await done;}rmSync(dir,{recursive:true,force:true});}
});
