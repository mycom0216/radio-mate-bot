import test from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../core.mjs';
import {ProfileBridge} from '../profile-bridge.mjs';
import {applySpoonProfile} from '../extensions/profile-bridge/spoon-profile.mjs';
const config={botId:'10220867',key:'ab'.repeat(32)},profile={name:'별이봇',avatar:'data:image/png;base64,AA=='};
test('profile jobs require an operator key, are bound to a connected DJ, serialize globally, and acknowledge idempotently',()=>{
  const store=new Store();let now=1000;
  try{
    const bridge=new ProfileBridge(store,config,{now:()=>now});
    assert.throws(()=>bridge.authorize(''),e=>e.status===401);
    assert.throws(()=>bridge.authorize('Bearer '+'cd'.repeat(32)),e=>e.status===401);
    bridge.authorize('Bearer '+config.key);
    assert.equal(bridge.status('dj').online,true);
    assert.throws(()=>bridge.enqueue('dj',profile),e=>e.status===403);
    store.create('dj','DJ');store.create('other','Other');store.db.prepare('INSERT INTO tokens VALUES(?,?)').run('dj','encrypted-token');
    const id=bridge.enqueue('dj',profile);
    assert.equal(bridge.status('dj').state,'pending');assert.equal(bridge.status('other').state,'idle');assert.equal(bridge.status('other').busy,true);
    assert.throws(()=>bridge.enqueue('dj',profile),e=>e.status===409);
    assert.deepEqual(bridge.claim(),{id,botId:config.botId,profile});assert.equal(bridge.claim(),null);
    now+=181000;assert.equal(bridge.status('dj').state,'uncertain');assert.equal(bridge.status('dj').online,false);
    assert.throws(()=>bridge.finish({id:'stale',ok:true}),e=>e.status===409);
    bridge.finish({id,ok:true});bridge.finish({id,ok:true});assert.equal(bridge.status('dj').state,'succeeded');assert.equal(bridge.read().profile,undefined);
    bridge.enqueue('dj',profile);store.db.prepare('DELETE FROM tokens WHERE room=?').run('dj');assert.equal(bridge.claim(),null);assert.equal(bridge.status('dj').state,'failed');assert.equal(bridge.read().profile,undefined);
    bridge.forget('other');assert.ok(bridge.read());bridge.forget('dj');assert.equal(bridge.read(),null);
  }finally{store.db.close();}
});
test('queue and settings changes roll back together; a restarted bridge retains pending jobs',()=>{
  const store=new Store();try{
    store.create('dj','DJ');store.db.prepare('INSERT INTO tokens VALUES(?,?)').run('dj','token');const bridge=new ProfileBridge(store,config);
    assert.throws(()=>store.transaction('dj',room=>{bridge.enqueue('dj',profile);room.settings.chatName='별이봇';throw Error('save failed');}));
    assert.equal(bridge.read(),null);assert.notEqual(store.load('dj').settings.chatName,'별이봇');
    bridge.enqueue('dj',profile);assert.equal(new ProfileBridge(store,config).status('dj').state,'pending');
  }finally{store.db.close();}
});
test('Spoon adapter checks the account before upload, updates only name and photo, then verifies by reading Spoon',async()=>{
  const previous={document:globalThis.document,location:globalThis.location};
  globalThis.location={origin:'https://www.spooncast.net',pathname:'/kr/channel/10220867/edit',href:'https://www.spooncast.net/kr/channel/10220867/edit'};
  globalThis.document={querySelectorAll:()=>[{src:'https://www.spooncast.net/assets/7TavEq1x.js'}]};
  try{
    const calls=[];let owner=config.botId,readName=profile.name;
    const client={get:async url=>{calls.push(['get',url]);return {data:{results:[url.endsWith('/me/')?{id:owner,nickname:'라봇이'}:{id:owner,nickname:readName,profile_url:'https://cdn.example/new.png'}]}};},put:async(url,body)=>{calls.push(['put',url,body]);return {data:{results:[{nickname:profile.name,profile_url:'https://cdn.example/new.png'}]}};}};
    const load=async()=>({B:client,E:'https://kr-api.spooncast.net/',lk:async input=>{calls.push(['upload',input.type,input.file.type]);return 'new-image-key';}});
    assert.deepEqual(await applySpoonProfile(config.botId,null,load),{ok:true,probe:true,name:'라봇이'});assert.equal(calls.length,1);calls.length=0;
    owner='wrong';assert.deepEqual(await applySpoonProfile(config.botId,profile,load),{ok:false,reason:'wrong-account'});assert.equal(calls.length,1);calls.length=0;owner=config.botId;
    assert.deepEqual(await applySpoonProfile(config.botId,profile,load),{ok:true});assert.deepEqual(calls.map(c=>c[0]),['get','upload','put','get']);assert.deepEqual(calls[2][2],{nickname:'별이봇',profile_key:'new-image-key'});
    calls.length=0;assert.deepEqual(await applySpoonProfile(config.botId,{name:'별이봇',avatar:null},load),{ok:true},'사진 없이 이름만');assert.deepEqual(calls.map(c=>c[0]),['get','put','get']);assert.deepEqual(calls[1][2],{nickname:'별이봇'});
    readName='not-saved';assert.equal((await applySpoonProfile(config.botId,profile,load)).reason,'verification-failed');
    assert.equal((await applySpoonProfile(config.botId,{name:'별이봇',avatar:'data:text/plain;base64,AA=='},load)).reason,'invalid-profile');
    globalThis.document={querySelectorAll:()=>[{src:'https://www.spooncast.net/assets/new-version.js'}]};assert.equal((await applySpoonProfile(config.botId,profile,load)).reason,'web-version-changed');
  }finally{globalThis.document=previous.document;globalThis.location=previous.location;}
});
