import test from 'node:test';
import assert from 'node:assert/strict';
import {createStreamWatchdog,retryAfterMs,retryDelayWithJitter} from '../stream-health.mjs';
import {frames} from '../event-stream.mjs';

test('activity replaces the idle deadline and stopping prevents callbacks',()=>{
  const timers=new Map();let next=0,expired=0;
  const w=createStreamWatchdog({timeoutMs:100,onTimeout:()=>expired++,
    setTimer:(fn,ms)=>{assert.equal(ms,100);const id=++next;timers.set(id,fn);return id;},
    clearTimer:id=>timers.delete(id)});
  assert.equal(timers.size,1);w.touch();assert.equal(timers.size,1);
  timers.get(next)();assert.equal(expired,1);w.touch();w.stop();assert.equal(expired,1);
  const stopped=createStreamWatchdog({timeoutMs:100,onTimeout:()=>expired++,
    setTimer:fn=>{timers.set(99,fn);return 99;},clearTimer:id=>timers.delete(id)});
  stopped.stop();assert.equal(timers.has(99),false);
});
test('retry delays respect bounded jitter and Retry-After',()=>{
  assert.equal(retryDelayWithJitter(5000,()=>0),4000);
  assert.equal(retryDelayWithJitter(60000,()=>1),60000);
  assert.equal(retryAfterMs('120'),120000);
  assert.equal(retryAfterMs('999999'),900000);
  assert.equal(retryAfterMs('invalid'),0);
  assert.equal(retryAfterMs('Thu, 01 Jan 1970 00:00:10 GMT',5000),5000);
});
function stream(parts){return new ReadableStream({start(c){for(const p of parts)c.enqueue(new TextEncoder().encode(p));c.close();}});}
test('SSE handles split frames, keepalives and malformed JSON without losing later events',async()=>{
  let activity=0,malformed=0;const result=[];
  for await(const f of frames(stream([': keep','alive\r\n\r\nid: 1\r\nevent: chat\r\ndata: {','"ok":true}\r\n\r\ndata: nope\n\ndata: {"next":1}\n\n']),
    {onActivity:()=>activity++,onMalformed:()=>malformed++}))result.push(f);
  assert.equal(activity,3);assert.equal(malformed,1);
  assert.deepEqual(result,[{id:'1',event:'chat',data:{ok:true}},{id:'',event:'message',data:{next:1}}]);
});
test('oversized completed and unfinished frames are rejected',async()=>{
  for(const suffix of ['', '\n\n']){
    await assert.rejects(async()=>{for await(const _ of frames(stream(['data: '+ 'x'.repeat(1000001)+suffix]))){}},/too large/);
  }
});
