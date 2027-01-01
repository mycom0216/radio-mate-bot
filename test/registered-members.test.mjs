import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {Store} from '../core.mjs';
import {Sessions} from '../sessions.mjs';
import {adminIds,registeredMemberCount,registeredMemberPage} from '../registered-members.mjs';
import {builtInTracks} from '../public/music-library.mjs';

test('registered DJ directory counts unique persisted accounts, excludes demo, never invents names',()=>{
 const store=new Store();
 try{
  for(const id of ['demo','preview-123','owner','a','b','c'])store.create(id,id);
  for(const id of ['a','b'])store.transaction(id,r=>{r.djProfile={nickname:'같은 닉네임',tag:'private'};});
  store.transaction('owner',r=>{r.djProfile={nickname:'운영 DJ'};});
  assert.equal(registeredMemberCount(store.db),4);
  assert.deepEqual(registeredMemberPage(store.db),{total:4,page:0,pages:1,memberPageSize:50,members:[{nickname:'같은 닉네임'},{nickname:'같은 닉네임'},{nickname:null},{nickname:'운영 DJ'}]});
  for(let i=0;i<100;i++)store.create('more-'+String(i).padStart(3,'0'),'미확인');
  assert.equal(registeredMemberPage(store.db,1).members.length,50);
  assert.equal(registeredMemberPage(store.db,99).members.length,4);
  store.db.prepare('DELETE FROM rooms WHERE id=?').run('a');
  assert.equal(registeredMemberCount(store.db),103);
  assert.deepEqual([...adminIds(' owner, demo, preview-123, owner , ')],['owner']);
 }finally{store.db.close();}
});

test('live HTTP: real directory is operator-only, no profile leakage, all 200 MP3 assets support HEAD and range',async t=>{
 const data=mkdtempSync(join(tmpdir(),'rm-members-')),key='61'.repeat(32),proxy='ae'.repeat(32);
 const tokenFor=id=>createHash('sha256').update('fixture:'+id).digest('hex');
 t.after(()=>rmSync(data,{recursive:true,force:true}));
 const store=new Store(join(data,'studio.sqlite'));
 try{
  for(const id of ['dj-owner','dj-other','demo','preview-fake'])store.create(id,id);
  store.transaction('dj-owner',r=>{r.djProfile={nickname:'관리자 <닉네임>',tag:'private-handle'};});
  const sessions=new Sessions(store.db,{key});
  for(const id of ['dj-owner','dj-other','demo','preview-fake']){
    sessions.set(createHash('sha256').update(tokenFor(id)).digest('hex'),{room:id,csrf:'test',expires:Date.now()+3600000});
  }
 }finally{store.db.close();}
 const proc=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,NODE_ENV:'production',PUBLIC_URL:'https://radio.example.com',HOST:'127.0.0.1',PORT:'0',DATA_DIR:data,TOKEN_KEY:key,RADIOMATE_PROXY_KEY:proxy,RADIOMATE_ADMIN_SPOON_IDS:'dj-owner,demo,preview-fake',PUBLIC_DEMO:'0',WEATHER_SOURCE:'openmeteo',SPOON_CLIENT_ID:'',SPOON_CLIENT_SECRET:''},stdio:['ignore','pipe','pipe']});
 const done=once(proc,'exit');let logs='';
 proc.stdout.on('data',b=>logs+=b);proc.stderr.on('data',b=>logs+=b);
 try{
  let address;
  for(let i=0;i<100&&!address;i++){address=logs.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];if(!address)await new Promise(r=>setTimeout(r,50));}
  assert.ok(address,logs);
  const req=(path,{cookie,method='GET',range,auth=true}={})=>fetch(address+path,{method,headers:{...(auth?{'x-radiomate-proxy':proxy}:{}),...(cookie?{cookie:'studio='+tokenFor(cookie)}:{}),...(range?{range}:{})}});
  const publicSummary=await req('/api/public/member-summary');
  assert.equal(publicSummary.status,200);const summary=await publicSummary.json();
  assert.equal(summary.registeredDjs,2);assert.deepEqual(Object.keys(summary).sort(),['available','checkedAt','registeredDjs']);
  const path='/api/admin/registered-members';
  assert.equal((await req(path,{auth:false,cookie:'dj-owner'})).status,403);
  assert.equal((await req(path)).status,401);
  for(const cookie of ['dj-other','demo','preview-fake'])assert.equal((await req(path,{cookie})).status,403);
  assert.equal((await req(path,{method:'POST',cookie:'dj-owner'})).status,405);
  assert.equal((await req(path+'?page=-1',{cookie:'dj-owner'})).status,400);
  const permitted=await req(path,{cookie:'dj-owner'});
  assert.equal(permitted.status,200);assert.equal(permitted.headers.get('cache-control'),'no-store');
  assert.deepEqual(await permitted.json(),{total:2,page:0,pages:1,memberPageSize:50,members:[{nickname:null},{nickname:'관리자 <닉네임>'}]});
  assert.equal(builtInTracks.length,200);
  const hashes=new Set();
  for(const track of builtInTracks){
   const bytes=readFileSync(new URL('../public'+track.url,import.meta.url));
   const hash=createHash('sha256').update(bytes).digest('hex');
   assert.ok(!hashes.has(hash),'duplicate audio: '+track.url);hashes.add(hash);
   assert.ok(bytes.length>10000,'missing or undersized audio: '+track.url);
   const head=await req(track.url,{method:'HEAD'});
   assert.equal(head.status,200,track.url);assert.equal(head.headers.get('content-type'),'audio/mpeg');
   assert.equal(Number(head.headers.get('content-length')),bytes.length);
   const partial=await req(track.url,{range:'bytes=0-127'});
   assert.equal(partial.status,206,track.url);assert.deepEqual(Buffer.from(await partial.arrayBuffer()),bytes.subarray(0,128));
   assert.equal((await req(track.url,{range:'bytes=99999999-'})).status,416);
  }
  assert.equal((await req('/rm-unknown.mp3')).status,404);
 }finally{proc.kill();await done;}
});
