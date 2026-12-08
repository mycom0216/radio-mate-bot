// 방송 시작 전 대기 간격: DJ가 방송을 켜면 10초 안에 봇이 붙어야 합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {liveRetryDelay,LIVE_WAIT_MAX} from '../spoon.mjs';

test('while waiting for the broadcast to start, checks never wait more than 10 seconds',()=>{
  assert.equal(LIVE_WAIT_MAX,10000);
  // spoon.mjs의 loop와 같은 방식으로 간격을 늘려 가며 30번(수 분) 기다려 봅니다.
  let backoff=5000;const waits=[];
  for(let i=0;i<30;i++){waits.push(liveRetryDelay(backoff,true));backoff=Math.min(60000,backoff*1.5);}
  assert.equal(waits[0],5000);assert.equal(waits[1],7500);
  assert.ok(waits.every(w=>w<=10000),waits.join(','));assert.equal(waits.at(-1),10000);
});

test('connection errors still back off up to 60 seconds',()=>{
  let backoff=5000;for(let i=0;i<30;i++)backoff=Math.min(60000,backoff*1.5);
  assert.equal(liveRetryDelay(backoff,false),60000);
  assert.equal(liveRetryDelay(7500,false),7500);
});

test('the live loop marks 404 as waiting for the broadcast and uses the capped delay',()=>{
  const src=readFileSync(new URL('../spoon.mjs',import.meta.url),'utf8');
  assert.match(src,/res\.status===404\)\{[^}]*waitingForLive=true;\}/);
  assert.match(src,/const wait=liveRetryDelay\(backoff,waitingForLive\);\s*await new Promise\(resolve=>\{const timer=setTimeout\(done,wait\);/);
});
