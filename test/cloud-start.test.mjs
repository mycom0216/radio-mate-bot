import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {readFileSync} from 'node:fs';
import {supervise, cloudChecks, localAlive} from '../cloud-start.mjs';

const cfg={STUDIO_DOMAIN:'studio.example.org',PUBLIC_URL:'https://studio.example.org',NODE_ENV:'production',
  PUBLIC_DEMO:'0',TRUST_PROXY:'1',DATA_DIR:'/app/data',PORT:'4310',HOST:'0.0.0.0',
  SPOON_CLIENT_ID:'fake-id',SPOON_CLIENT_SECRET:'fake-value',TOKEN_KEY:'ab'.repeat(32)};

test('cloud uses the fixed host and dedicated volume only',()=>{
  assert.deepEqual(cloudChecks(cfg),[]);
  for (const changes of [{STUDIO_DOMAIN:'old.trycloudflare.com',PUBLIC_URL:'https://old.trycloudflare.com'},
    {PUBLIC_URL:'http://localhost:4395'}, {PUBLIC_DEMO:'1'}, {DATA_DIR:'./data-public'},
    {SPOON_CLIENT_SECRET:''},{TOKEN_KEY:'short'},{SPOON_API_BASE:'http://localhost:4000'}, {TRUST_PROXY:'0'}]) {
    const errors=cloudChecks({...cfg,...changes});
    assert.ok(errors.length);
    assert.ok(!errors.join().includes(cfg.SPOON_CLIENT_SECRET));
  }
  const compose=readFileSync(new URL('../deploy/compose.https.yaml',import.meta.url),'utf8');
  for (const word of ['cloud-start.mjs','studio-data:/app/data','restart: unless-stopped','/ready']) assert.ok(compose.includes(word));
});
test('a proxy page or connection failure is not a live app',async()=>{
  for (const response of [()=>new Response('HTML'),()=>Response.json({ok:false}),()=>{throw Error('no connection')}])
    assert.equal(await localAlive(response),false);
  assert.equal(await localAlive((url,opts)=>{
    assert.equal(url,'http://127.0.0.1:4310/health');
    assert.equal(opts.redirect,'error'); return Response.json({ok:true});
  }),true);
});
function fakeServer(stuck=false){
  const child=Object.assign(new EventEmitter(),{exitCode:null,signals:[]});
  child.kill=signal=>{
    child.signals.push(signal);
    if (!stuck || signal==='SIGKILL') setImmediate(()=>{child.exitCode=0;child.emit('close',0);});
  };
  return child;
}
test('healthy probes reset the count before recovery', {timeout:4000},async()=>{
  const child=fakeServer(), results=[false,false,true,false,false,false];
  const runtime=supervise(child,{probe:async()=>results.shift(),startMs:2,periodMs:2});
  assert.equal(await runtime.done,1);
  assert.equal(results.length,0);
  assert.deepEqual(child.signals,['SIGTERM']);
});
test('manual stop is idempotent, even before the first check',async()=>{
  const child=fakeServer(), runtime=supervise(child);
  runtime.stop(); runtime.stop();
  assert.equal(await runtime.done,0);
  assert.deepEqual(child.signals,['SIGTERM']);
});
test('only the child that failed to exit is forcibly closed',async()=>{
  const child=fakeServer(true), runtime=supervise(child,{graceMs:5});
  runtime.stop();
  await runtime.done;
  assert.deepEqual(child.signals,['SIGTERM','SIGKILL']);
});
