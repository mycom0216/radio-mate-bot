import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {studioSessionKey,trustedClientIp,crossOriginBrowser,BoundedRateLimits} from '../security.mjs';
import {gateway} from '../deploy/gateway-worker.mjs';

test('session identity is independent of other cookies and malformed/ambiguous cookies fail closed',()=>{
 const raw='ab'.repeat(32),key=createHash('sha256').update(raw).digest('hex');
 assert.equal(studioSessionKey('studio='+raw),key);
 assert.equal(studioSessionKey('theme=light; studio='+raw+'; random=123'),key);
 for(const h of ['',undefined,'studio=garbage','studio='+raw+'; studio='+raw,'studio='+raw+'; studio=other'])assert.equal(studioSessionKey(h),null);
 assert.equal(trustedClientIp('127.0.0.1','1.2.3.4',false),'127.0.0.1');
 assert.equal(trustedClientIp('127.0.0.1','spoof, 192.0.2.1',true),'192.0.2.1');
 assert.equal(trustedClientIp('127.0.0.1','not-an-ip',true),'127.0.0.1');
 const origin='https://radio.example';
 assert.equal(crossOriginBrowser({},origin),false);
 assert.equal(crossOriginBrowser({origin,'sec-fetch-site':'same-origin'},origin),false);
 for(const h of [{origin:'null'},{origin:'https://other.example'},{'sec-fetch-site':'cross-site'},{'sec-fetch-site':'same-site'}])assert.equal(crossOriginBrowser(h,origin),true);
});
test('bounded rate buckets isolate features, saturate, expire and report retry delay',()=>{
 let now=100;const rate=new BoundedRateLimits({maxKeys:2,windowMs:60000,now:()=>now});
 assert.equal(rate.take('login','a',2).allowed,true);
 assert.equal(rate.take('login','a',2).allowed,true);
 assert.deepEqual(rate.take('login','a',2),{allowed:false,retryAfter:60});
 assert.equal(rate.take('login','b',1).allowed,true);
 assert.equal(rate.take('login','c',1).allowed,false);
 assert.equal(rate.take('writes','c',1).allowed,true);
 now+=59000;assert.deepEqual(rate.take('login','a',2),{allowed:false,retryAfter:1});
 now+=1000;assert.equal(rate.take('login','c',1).allowed,true);
 rate.prune();assert.equal(rate.scopes.get('login').size,1);
});

test('gateway blocks cross-origin sensitive requests before contacting Railway and strips spoofed proxy headers',async()=>{
 const env={RAILWAY_ORIGIN:'https://test-origin.up.railway.app',RADIOMATE_PROXY_KEY:'01'.repeat(32)};
 const base='https://fixed.example';let called=0;
 for(const path of ['/api/session','/api/admin/registered-members','/api/mobile/exchange','/api/demo','/api/android/exchange']){
  for(const headers of [{origin:'https://elsewhere.example'},{'sec-fetch-site':'cross-site'},{'sec-fetch-site':'same-site'}]){
   const out=await gateway(new Request(base+path,{headers}),env,()=>{called++;throw Error()});
   assert.equal(out.status,403);assert.equal(out.headers.get('cache-control'),'no-store');
   assert.equal(out.headers.get('cross-origin-resource-policy'),'same-origin');
   assert.equal(out.headers.get('strict-transport-security'),'max-age=31536000');
  }
 }
 assert.equal(called,0);
 const response=await gateway(new Request(base+'/api/session',{headers:{
  cookie:'studio=test',origin:base,'sec-fetch-site':'same-origin',connection:'x-hop', 'x-hop':'private',
  'x-forwarded-for':'1.2.3.4','x-forwarded-host':'attacker.example','x-real-ip':'1.2.3.4',forwarded:'for=1.2.3.4',
  'cf-connecting-ip':'1.2.3.4','x-original-url':'/elsewhere','x-radiomate-proxy':'wrong'
 }}),env,async req=>{
  for(const h of ['connection','x-hop','x-forwarded-for','x-forwarded-host','x-real-ip','forwarded','cf-connecting-ip','x-original-url'])assert.equal(req.headers.get(h),null,h);
  assert.equal(req.headers.get('x-radiomate-proxy'),env.RADIOMATE_PROXY_KEY);
  assert.equal(req.headers.get('cookie'),'studio=test');assert.equal(req.headers.get('origin'),base);
  const headers=new Headers({'Access-Control-Allow-Origin':'*','Access-Control-Allow-Credentials':'true','Cache-Control':'public, max-age=60'});
  headers.append('Set-Cookie','studio=new; HttpOnly; Secure');headers.append('Set-Cookie','oauth_old=; Max-Age=0');
  return new Response('{}',{headers});
 });
 assert.equal(response.status,200);assert.equal(response.headers.get('access-control-allow-origin'),null);
 assert.equal(response.headers.get('access-control-allow-credentials'),null);
 assert.equal(response.headers.get('cache-control'),'no-store');
 assert.ok(response.headers.getSetCookie().length===2);
 assert.equal(response.headers.get('x-content-type-options'),'nosniff');
 assert.equal(response.headers.get('x-frame-options'),'DENY');
 // OAuth callback is a deliberate top-level return from the identity provider.
 const callback=await gateway(new Request(base+'/oauth/callback?state=example',{headers:{'sec-fetch-site':'cross-site'}}),env,async()=>new Response(null,{status:302,headers:{Location:'/'}}));
 assert.equal(callback.status,302);assert.equal(callback.headers.get('referrer-policy'),'no-referrer');
 assert.equal(callback.headers.get('cache-control'),'no-store');
});

test('live server rotates sessions, denies cross-origin/duplicate cookies, and enforces write limits despite cookie changes',{timeout:30000},async t=>{
 const dir=mkdtempSync(join(tmpdir(),'rm-security-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const proc=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,NODE_ENV:'development',PUBLIC_URL:'http://localhost:4310',PUBLIC_DEMO:'0',WEATHER_SOURCE:'openmeteo',HOST:'127.0.0.1',PORT:'0',DATA_DIR:dir,SPOON_CLIENT_ID:'',SPOON_CLIENT_SECRET:'',RADIOMATE_PROXY_KEY:undefined},stdio:['ignore','pipe','pipe']});
 const done=once(proc,'exit');let logs='';proc.stdout.on('data',v=>logs+=v);proc.stderr.on('data',v=>logs+=v);
 try{
  let address;for(let i=0;i<100&&!address;i++){address=logs.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];if(!address)await new Promise(r=>setTimeout(r,50));}
  assert.ok(address,logs);
  const req=(path,opts={})=>fetch(address+path,opts);
  const login=async cookie=>{
   const r=await req('/api/demo',{method:'POST',headers:cookie?{cookie}:{}});
   assert.equal(r.status,200);
   const h=r.headers.get('set-cookie');assert.match(h,/HttpOnly; SameSite=Lax; Path=\//);
   const c=h.split(';')[0];return {cookie:c,csrf:(await r.json()).csrf};
  };
  const first=await login(),second=await login(first.cookie);
  assert.notEqual(first.cookie,second.cookie);
  assert.equal((await (await req('/api/session',{headers:{cookie:first.cookie}})).json()).loggedIn,false);
  assert.equal((await (await req('/api/session',{headers:{cookie:second.cookie}})).json()).loggedIn,true);
  assert.equal((await req('/api/room',{headers:{cookie:second.cookie+'; '+second.cookie}})).status,401);
  for(const h of [{origin:'https://example.invalid'},{'sec-fetch-site':'cross-site'},{'sec-fetch-site':'same-site'}]){
   assert.equal((await req('/api/session',{headers:{cookie:second.cookie,...h}})).status,403);
   assert.equal((await req('/api/room',{headers:{cookie:second.cookie,...h}})).status,403);
  }
  const r=await req('/api/session',{headers:{cookie:second.cookie}});
  assert.equal(r.headers.get('cache-control'),'no-store');
  assert.equal(r.headers.get('cross-origin-resource-policy'),'same-origin');
  assert.match(r.headers.get('content-security-policy'),/object-src 'none'/);
  assert.equal(r.headers.get('permissions-policy'),'payment=(), usb=()');
  for(let i=0;i<180;i++){
   const out=await req('/api/not-a-real-route',{method:'POST',headers:{cookie:second.cookie+'; nonce='+i,'x-csrf-token':second.csrf}});
   assert.equal(out.status,404,'write number '+i);
  }
  const limited=await req('/api/not-a-real-route',{method:'POST',headers:{cookie:second.cookie+'; nonce=changed','x-csrf-token':second.csrf}});
  assert.equal(limited.status,429);assert.ok(Number(limited.headers.get('retry-after'))>0);
  // Logout remains possible even when the write budget is exhausted.
  const logout=await req('/api/logout',{method:'POST',headers:{cookie:second.cookie,'x-csrf-token':second.csrf}});
  assert.equal(logout.status,200);assert.match(logout.headers.get('set-cookie'),/Max-Age=0/);
  assert.equal((await (await req('/api/session',{headers:{cookie:second.cookie}})).json()).loggedIn,false);
 }finally{proc.kill();await done;}
});
