import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {Store} from '../core.mjs';
import {Sessions} from '../sessions.mjs';
import {setupCommunity,writePost,listPosts,publicDirectory,updateDirectory} from '../board.mjs';

test('community storage persists, opt-in nickname only, author-only edits, admin delete',()=>{
 const dir=mkdtempSync(join(tmpdir(),'rm-board-unit-')),path=join(dir,'db');let store=new Store(path);
 const create={action:'create',category:'자유',title:'<script>글</script>',body:'내용',publish:true,nickname:'사칭'};
 try{
  setupCommunity(store.db);
  for(const room of ['owner','other','demo','preview-fake']){store.create(room,room);store.transaction(room,r=>{r.djProfile={nickname:'DJ '+room,tag:'private'};});}
  assert.equal(publicDirectory(store.db).total,0);
  assert.throws(()=>updateDirectory(store.db,'demo',true),/닉네임/);
  updateDirectory(store.db,'owner',true);
  assert.deepEqual(publicDirectory(store.db).members.map(x=>({...x})),[{nickname:'DJ owner'}]);
  assert.throws(()=>writePost(store.db,'owner',{...create,publish:false}),/동의/);
  const post=writePost(store.db,'owner',create);
  assert.equal(post.nickname,'DJ owner');assert.ok(!Object.hasOwn(post,'room'));
  assert.throws(()=>writePost(store.db,'demo',create),/닉네임/);
  assert.throws(()=>writePost(store.db,'other',{action:'delete',id:post.id}),/권한/);
  assert.throws(()=>writePost(store.db,'owner',{...create,action:'edit',id:post.id,updated:0}),/변경/);
  const edit=writePost(store.db,'owner',{...create,action:'edit',title:'수정',id:post.id,updated:post.updated});
  assert.equal(edit.title,'수정');
  store.db.close();store=new Store(path);setupCommunity(store.db);
  assert.equal(listPosts(store.db).posts[0].title,'수정');
  assert.equal(listPosts(store.db,{room:'other'}).posts[0].canEdit,false);
  assert.equal(listPosts(store.db,{room:'other',admin:true}).posts[0].canDelete,true);
  store.transaction('owner',r=>{r.djProfile.nickname='변경됨';});
  assert.equal(publicDirectory(store.db).total,0);
  store.transaction('owner',r=>{r.djProfile.nickname='DJ owner';});
  assert.equal(publicDirectory(store.db).total,0);
  updateDirectory(store.db,'owner',true);assert.equal(publicDirectory(store.db).total,1);
  updateDirectory(store.db,'owner',false);assert.equal(publicDirectory(store.db).total,0);
  writePost(store.db,'other',{id:post.id,action:'delete'},{admin:true});assert.equal(listPosts(store.db).total,0);
  writePost(store.db,'owner',create);updateDirectory(store.db,'owner',true);
  store.db.prepare("DELETE FROM rooms WHERE id='owner'").run();assert.equal(listPosts(store.db).total,0);assert.equal(publicDirectory(store.db).total,0);
 }finally{store.db.close();rmSync(dir,{recursive:true,force:true});}
});
test('HTTP board validates auth, same-origin, CSRF, real nickname, size, permission and directory consent',async t=>{
 const data=mkdtempSync(join(tmpdir(),'rm-board-http-')),key='62'.repeat(32),proxy='ae'.repeat(32),tokenFor=id=>createHash('sha256').update('test:'+id).digest('hex');
 t.after(()=>rmSync(data,{recursive:true,force:true}));
 const store=new Store(join(data,'studio.sqlite'));
 const sessions=new Sessions(store.db,{key});
 for(const id of ['owner','other','demo','preview-fake']){
  store.create(id,id);store.transaction(id,r=>{r.djProfile={nickname:'닉 '+id,tag:'private'};});
  sessions.set(createHash('sha256').update(tokenFor(id)).digest('hex'),{room:id,csrf:'test-csrf',expires:Date.now()+3600000});
 }
 store.db.close();
 const proc=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,NODE_ENV:'production',PUBLIC_URL:'https://radio.example.com',HOST:'127.0.0.1',PORT:'0',DATA_DIR:data,TOKEN_KEY:key,RADIOMATE_PROXY_KEY:proxy,RADIOMATE_ADMIN_SPOON_IDS:'owner',PUBLIC_DEMO:'0',WEATHER_SOURCE:'openmeteo',SPOON_CLIENT_ID:'',SPOON_CLIENT_SECRET:''},stdio:['ignore','pipe','pipe']});
 const done=once(proc,'exit');let logs='';proc.stdout.on('data',b=>logs+=b);proc.stderr.on('data',b=>logs+=b);
 try{
  let address;for(let i=0;i<100&&!address;i++){address=logs.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];if(!address)await new Promise(r=>setTimeout(r,50));}
  assert.ok(address,logs);
  const req=(path,{room,body,csrf='test-csrf',origin='https://radio.example.com'}={})=>fetch(address+'/api/community/'+path,{method:body===undefined?'GET':'POST',headers:{'x-radiomate-proxy':proxy,origin,...(room?{cookie:'studio='+tokenFor(room)}:{}),...(body===undefined?{}:{'content-type':'application/json','x-csrf-token':csrf})},body:body===undefined?undefined:JSON.stringify(body)});
  const post={action:'create',category:'질문',title:'테스트',body:'테스트 내용',publish:true,nickname:'가짜'};
  assert.equal((await req('posts',{body:post})).status,401);
  assert.equal((await req('posts',{room:'demo',body:post})).status,403);
  assert.equal((await req('posts',{room:'owner',body:post,csrf:'bad'})).status,403);
  assert.equal((await req('posts',{room:'owner',body:post,origin:'https://evil.example'})).status,403);
  assert.equal((await req('posts',{room:'owner',body:{...post,title:'a'.repeat(101)}})).status,400);
  const res=await req('posts',{room:'other',body:post});assert.equal(res.status,201);const created=await res.json();assert.equal(created.nickname,'닉 other');
  const read=await req('posts');assert.equal(read.headers.get('cache-control'),'no-store');const listing=await read.json();
  assert.equal(listing.posts.length,1);assert.equal(listing.posts[0].canEdit,false);assert.ok(!Object.hasOwn(listing.posts[0],'room'));
  assert.equal((await req('posts',{room:'owner',body:{...post,action:'edit',id:created.id,updated:created.updated}})).status,403);
  assert.equal((await req('directory')).status,200);assert.equal((await (await req('directory')).json()).total,0);
  assert.equal((await req('directory',{room:'other',body:{visible:true}})).status,200);
  const visible=await (await req('directory')).json();assert.deepEqual(visible.members,[{nickname:'닉 other'}]);
  assert.equal((await req('directory',{room:'other',body:{visible:false}})).status,200);
  assert.equal((await (await req('directory')).json()).total,0);
  assert.equal((await req('posts',{room:'owner',body:{action:'delete',id:created.id}})).status,200);
  assert.equal((await (await req('posts')).json()).total,0);
 }finally{proc.kill();await done;}
});
