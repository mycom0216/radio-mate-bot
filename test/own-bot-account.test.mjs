import test from 'node:test';
import assert from 'node:assert/strict';
import {Store,Engine} from '../core.mjs';
import {Spoon,seal,unseal} from '../spoon.mjs';
import {validateBotApp,botAppHint} from '../bot-app.mjs';
const KEY='ab'.repeat(32);
const basic=(id,secret)=>'Basic '+Buffer.from(`${id}:${secret}`).toString('base64');
function fixture(){
 const store=new Store();store.create('dj1','검증 방송');
 const spoon=new Spoon(store,new Engine(store),{TOKEN_KEY:KEY,SPOON_CLIENT_ID:'shared',SPOON_CLIENT_SECRET:'sharedsecret',PUBLIC_URL:'https://bot.example'});
 spoon.start=()=>{};return {store,spoon};
}
function mockSpoon(t,userId,auths){
 t.mock.method(globalThis,'fetch',async(url,options={})=>{
  url=String(url);if(options.headers?.Authorization?.startsWith('Basic '))auths.push([url.split('/').pop(),options.headers.Authorization]);
  if(url.endsWith('/v1/oauth/token'))return Response.json({access_token:'acc',refresh_token:'ref',expires_in:3600});
  if(url.endsWith('/v1/me'))return Response.json({userId});
  return new Response(null,{status:200});
 });
}

test('validateBotApp checks Client ID and Secret and hides the secret in hints',()=>{
 const app=validateBotApp({clientId:' my-bot.app_1 ',clientSecret:'s3cr3t!XYZ'});
 assert.equal(app.clientId,'my-bot.app_1');assert.equal(app.clientSecret,'s3cr3t!XYZ');assert.ok(app.saved>0);
 assert.throws(()=>validateBotApp({clientId:'ab',clientSecret:'s3cr3t!XYZ'}),/Client ID/);
 assert.throws(()=>validateBotApp({clientId:'my bot',clientSecret:'s3cr3t!XYZ'}),/Client ID/);
 assert.throws(()=>validateBotApp({clientId:'mybot',clientSecret:'short'}),/Client Secret/);
 assert.throws(()=>validateBotApp({clientId:'mybot',clientSecret:'has space 123'}),/Client Secret/);
 assert.equal(botAppHint(app),'my-b…');assert.equal(botAppHint(null),'');
});

test('bot app is stored sealed per room and reported without the secret',()=>{
 const {store,spoon}=fixture();try{
  assert.deepEqual(spoon.botAppStatus('dj1'),{saved:false,hint:'',active:false});
  spoon.saveBotApp('dj1',validateBotApp({clientId:'djbotapp',clientSecret:'topsecret99'}));
  const raw=store.db.prepare('SELECT data FROM bot_apps WHERE room=?').get('dj1').data;
  assert.ok(!raw.includes('topsecret99'),'secret is encrypted at rest');
  assert.equal(spoon.botApp('dj1').clientSecret,'topsecret99');
  const status=spoon.botAppStatus('dj1');assert.deepEqual(status,{saved:true,hint:'djbo…',active:false});
  assert.ok(!JSON.stringify(status).includes('topsecret99'));
  assert.equal(spoon.botApp('other'),null);
  spoon.removeBotApp('dj1');assert.equal(spoon.botApp('dj1'),null);
 }finally{store.db.close();}
});

test('connecting with the own bot app uses its credentials and marks the room',async t=>{
 const {store,spoon}=fixture();try{
  spoon.saveBotApp('dj1',validateBotApp({clientId:'djbotapp',clientSecret:'topsecret99'}));
  const auths=[];mockSpoon(t,'dj1',auths);
  assert.equal(await spoon.connect('code',{ownRoom:'dj1'}),'dj1');
  assert.deepEqual(auths[0],['token',basic('djbotapp','topsecret99')]);
  assert.equal(spoon.usesOwnApp('dj1'),true);assert.equal(spoon.botAppStatus('dj1').active,true);
  const r=store.load('dj1');assert.equal(r.ownBot,true);assert.equal(r.settings.botNameTag,false);
  // 토큰 갱신도 DJ 앱으로, 갱신 뒤에도 표시가 남아야 함
  const t0=unseal(store.db.prepare('SELECT data FROM tokens WHERE room=?').get('dj1').data,KEY);t0.expiresAt=Date.now()-1;
  store.db.prepare('UPDATE tokens SET data=? WHERE room=?').run(seal(t0,KEY),'dj1');
  assert.equal(await spoon.access('dj1'),'acc');
  assert.deepEqual(auths[1],['token',basic('djbotapp','topsecret99')]);
  assert.equal(spoon.usesOwnApp('dj1'),true);
  // 연결 해제(토큰 폐기)도 DJ 앱으로
  await spoon.disconnect('dj1');
  assert.deepEqual(auths[2],['revoke',basic('djbotapp','topsecret99')]);
  assert.equal(spoon.usesOwnApp('dj1'),false);
 }finally{store.db.close();}
});

test('own bot connect refuses a login with a different account',async t=>{
 const {store,spoon}=fixture();try{
  spoon.saveBotApp('dj1',validateBotApp({clientId:'djbotapp',clientSecret:'topsecret99'}));
  mockSpoon(t,'botaccount',[]);
  await assert.rejects(spoon.connect('code',{ownRoom:'dj1'}),/DJ 계정/);
  assert.equal(store.db.prepare('SELECT 1 FROM tokens WHERE room=?').get('botaccount'),undefined);
  assert.equal(store.load('botaccount'),null);
 }finally{store.db.close();}
});

test('a normal connect still uses the shared app and clears the own-bot mark',async t=>{
 const {store,spoon}=fixture();try{
  store.transaction('dj1',r=>r.ownBot=true);
  const auths=[];mockSpoon(t,'dj1',auths);
  await spoon.connect('code');
  assert.deepEqual(auths[0],['token',basic('shared','sharedsecret')]);
  assert.equal(spoon.usesOwnApp('dj1'),false);assert.equal(store.load('dj1').ownBot,false);
 }finally{store.db.close();}
});

test('own-app token without saved app explains how to reconnect',()=>{
 const {store,spoon}=fixture();try{
  assert.throws(()=>spoon.creds('dj1',true),/다시 연결/);
  assert.deepEqual(spoon.creds('dj1',false),{id:'shared',secret:'sharedsecret'});
 }finally{store.db.close();}
});
