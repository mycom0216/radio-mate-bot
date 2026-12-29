import test from 'node:test';
import assert from 'node:assert/strict';
import {Store,Engine} from '../core.mjs';
import {Spoon,seal,unseal} from '../spoon.mjs';
const KEY='11'.repeat(32);
function fixture(){const store=new Store();store.create('room','검증 방송');const spoon=new Spoon(store,new Engine(store),{TOKEN_KEY:KEY});return {store,spoon};}
function expired(store){store.db.prepare('INSERT INTO tokens VALUES(?,?)').run('room',seal({access_token:'old-access',refresh_token:'old-refresh',expiresAt:0},KEY));}
test('invalid refresh grant prompts reconsent without losing the DJ or retrying forever',{timeout:3000},async t=>{
 const {store,spoon}=fixture();
 const controller=new AbortController();
 try{
  expired(store);
  const before=store.db.prepare('SELECT data FROM tokens').get().data;
  let calls=0;
  t.mock.method(globalThis,'fetch',async()=>{
   calls++;
   return Response.json({error:'invalid_grant',error_description:'private message'},{status:400});
  });
  spoon.running.set('room',controller);
  await spoon.loop('room',controller);
  assert.equal(calls,1);
  assert.equal(spoon.connectionInfo('room').phase,'reconsent');
  assert.equal(spoon.running.has('room'),false);
  assert.equal(store.db.prepare('SELECT data FROM tokens').get().data,before);
  assert.ok(store.load('room'));
  const logs=store.logs('room');
  assert.equal(logs.filter(l=>l.type==='connection-reauth-required').length,1);
  assert.doesNotMatch(JSON.stringify(logs),/private message|old-refresh/);
  spoon.saveToken('room',{access_token:'renewed',expires_in:3600});
  assert.equal(await spoon.access('room'),'renewed');
 }finally{controller.abort();store.db.close();}
});
test('other OAuth errors are not classified as expired refresh grants',async t=>{
 const {store,spoon}=fixture();
 try{
  for(const [grant_type,status,error] of [['authorization_code',400,'invalid_grant'],['refresh_token',400,'invalid_request'],['refresh_token',503,'invalid_grant']]){
   const mock=t.mock.method(globalThis,'fetch',async()=>Response.json({error},{status}));
   await assert.rejects(spoon.tokenRequest({grant_type}),e=>e.code!=='SPOON_RECONSENT'&&e.message.includes(String(status)));
   mock.mock.restore();
  }
 }finally{store.db.close();}
});
test('a delayed old refresh cannot replace tokens saved by a new connection',async()=>{
 const {store,spoon}=fixture();try{
  expired(store);let finish;spoon.tokenRequest=()=>new Promise(resolve=>finish=resolve);
  const old=spoon.access('room');spoon.saveToken('room',{access_token:'new-access',refresh_token:'new-refresh',expires_in:3600});
  finish({access_token:'stale-access',refresh_token:'stale-refresh',expires_in:3600});
  assert.equal(await old,'new-access');assert.equal(await spoon.access('room'),'new-access');
  const saved=unseal(store.db.prepare('SELECT data FROM tokens WHERE room=?').get('room').data,KEY);assert.equal(saved.refresh_token,'new-refresh');
 }finally{store.db.close();}
});
test('a failed old refresh uses a newly authorized token without reverting the new connection',async()=>{
 const {store,spoon}=fixture();try{
  expired(store);let fail;spoon.tokenRequest=()=>new Promise((resolve,reject)=>fail=reject);
  const old=spoon.access('room');spoon.saveToken('room',{access_token:'new-access',refresh_token:'new-refresh'});fail(Error('old refresh expired'));
  assert.equal(await old,'new-access');assert.equal(await spoon.access('room'),'new-access');
 }finally{store.db.close();}
});
test('a send waiting on authentication is cancelled by stop even if a new broadcast becomes live',async t=>{
 const {store,spoon}=fixture();try{
  store.transaction('room',r=>r.live=true);let finish,calls=0;spoon.access=()=>new Promise(resolve=>finish=resolve);
  t.mock.method(globalThis,'fetch',async()=>{calls++;return new Response(null,{status:204});});
  const send=spoon.send('room','이전 방송의 응답');spoon.stop('room');store.transaction('room',r=>r.live=true);finish('token');
  assert.equal(await send,false);assert.equal(calls,0);
 }finally{store.db.close();}
});
test('chat network failure does not throw out of the SSE loop or change live state',async t=>{
 const {store,spoon}=fixture();try{
  store.transaction('room',r=>r.live=true);spoon.access=async()=> 'token';
  t.mock.method(globalThis,'fetch',async()=>{throw Error('temporary network failure');});
  assert.equal(await spoon.send('room','테스트'),false);assert.equal(store.load('room').live,true);
  assert.equal(store.logs('room').filter(l=>l.type==='chat-send-failed').length,1);
 }finally{store.db.close();}
});
test('a kicked and blocked bot keeps checking and reconnects by itself once the DJ unblocks it',{timeout:20000},async t=>{
 const {store,spoon}=fixture();try{
  store.db.prepare('INSERT INTO tokens VALUES(?,?)').run('room',seal({access_token:'a',refresh_token:'r',expiresAt:Date.now()+3600000},KEY));
  spoon.configured=()=>true;spoon.access=async()=>'token';
  let calls=0,blockedCalls=2,stream;
  t.mock.method(globalThis,'fetch',async(url,options)=>{
   if(!String(url).endsWith('/v1/live/events'))return new Response('{}',{status:200});
   calls++;
   if(calls<=blockedCalls)return new Response(JSON.stringify({code:'OAPI_MNGR_0209'}),{status:403});
   stream=new ReadableStream({start(c){options.signal.addEventListener('abort',()=>{try{c.error(Error('aborted'));}catch{}});}});
   return new Response(stream,{status:200,headers:{'Content-Type':'text/event-stream'}});
  });
  spoon.start('room');
  for(let i=0;i<150&&calls<1;i++)await new Promise(r=>setTimeout(r,20));
  assert.equal(spoon.connectionInfo('room').phase,'blocked');
  assert.ok(spoon.running.has('room'),'blocked must not stop the loop');
  for(let i=0;i<900&&!store.load('room').live;i++)await new Promise(r=>setTimeout(r,20));
  assert.equal(store.load('room').live,true,'reconnected after unblock');
  assert.equal(spoon.connectionInfo('room').phase,'connected');
  assert.equal(calls,3);
  spoon.stop('room');
 }finally{spoon.stop('room');store.db.close();}
});
