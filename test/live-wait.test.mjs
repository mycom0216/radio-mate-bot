// 방송 시작 전 대기 간격: DJ가 방송을 켜면 10초 안에 봇이 붙어야 합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {Store,Engine} from '../core.mjs';
import {Spoon} from '../spoon.mjs';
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

test('404 대기는 연결 오류와 분리되고 실제 재시도 간격도 10초를 넘지 않는다', async t=>{
  const store=new Store(),spoon=new Spoon(store,new Engine(store),{TOKEN_KEY:'ab'.repeat(32)});
  const controller=new AbortController(),waits=[];
  store.create('dj','테스트');
  spoon.running.set('dj',controller);
  spoon.access=async()=>'mock';
  t.mock.method(globalThis,'fetch',async()=>new Response('',{status:404}));
  const realTimer=globalThis.setTimeout;
  t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>{
    if(ms===15000)return realTimer(fn,ms,...args); // 연결 시작 제한
    waits.push([ms,spoon.connectionInfo('dj').phase]);
    queueMicrotask(()=>{if(waits.length>=5)controller.abort();else fn(...args);});
    return undefined;
  });
  try{
    await spoon.loop('dj',controller);
    assert.deepEqual(waits, [5000,7500,10000,10000,10000].map(ms=>[ms,'waiting']));
  }finally{controller.abort();store.db.close();}
});
