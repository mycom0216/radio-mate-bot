import test from 'node:test';
import assert from 'node:assert/strict';
import {probe,report} from '../tools/production-window.mjs';

function mock(deviate){
  let count=0;
  return async (url,opts)=>{
    const {origin,pathname}=new URL(url);
    assert.equal(origin,'https://radiomate-mycom0216.gallanttamarind4.chatgpt.site');
    assert.equal(opts.redirect,'manual');
    assert.equal(opts.method,undefined);
    const changed=deviate?.(pathname,++count);
    if(changed)return changed;
    if(pathname==='/ready')return Response.json({ready:true});
    if(pathname==='/api/session')return Response.json({configured:true,demo:false,loggedIn:false},{headers:{'cache-control':'no-store'}});
    if(pathname==='/start')return new Response('<button id="invite-authorize"></button><div data-player></div>',{headers:{'x-radiomate-source':'edge'}});
    assert.equal(pathname,'/midnight-signal.mp3');
    assert.equal(opts.headers.Range,'bytes=0-31');
    return new Response(new Uint8Array(32),{status:206,headers:{'content-type':'audio/mpeg','content-range':'bytes 0-31/1000'}});
  };
}
test('public production check reads readiness before assets and never sends credentials',async()=>{
  const result=await probe(mock(),()=>{throw Error('unexpected retry')});
  assert.equal(result.result,'passed');
  assert.deepEqual(result.rows.map(r=>r.first.path),['/ready','/api/session','/start','/midnight-signal.mp3']);
});
test('a recovered initial failure is not counted as a clean sample',async()=>{
  const result=await probe(mock((_,n)=>n===1?new Response('unavailable',{status:502}):null),()=>{});
  assert.equal(result.result,'recovered');
  assert.equal(result.rows[0].first.status,502);
  assert.equal(result.rows[0].second.status,200);
});
test('gateway retries are visible and a failed session cannot be hidden by working music',async()=>{
  const retry=await probe(mock(path=>path==='/api/session'?
    Response.json({configured:true,demo:false,loggedIn:false},{headers:{'cache-control':'no-store','x-radiomate-retries':'1'}}):null),()=>{});
  assert.equal(retry.result,'recovered');
  const bad=await probe(mock(path=>path==='/api/session'?
    Response.json({loggedIn:true,room:'never-log-this',csrf:'sensitive-data'}):null),()=>{});
  assert.equal(bad.result,'failed');
  assert.doesNotMatch(report(bad),/never-log-this|sensitive-data/);
});
