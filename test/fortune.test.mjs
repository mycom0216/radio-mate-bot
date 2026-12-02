// !운세: 같은 날 같은 결과, 사람·날짜마다 다른 결과, 보상 없음, 200자 이내.
import test from 'node:test';
import assert from 'node:assert/strict';
import {Store,Engine} from '../core.mjs';
import {fortuneOf,fortuneReply} from '../fortune.mjs';

test('같은 사람은 같은 날 항상 같은 운세를 받고 날짜가 바뀌면 달라질 수 있다',()=>{
  assert.deepEqual(fortuneOf('u1','2026-11-16'),fortuneOf('u1','2026-11-16'));
  const results=new Set();for(let d=1;d<=28;d++)results.add(fortuneOf('u1',`2026-11-${String(d).padStart(2,'0')}`).label);
  assert.ok(results.size>1);
  for(let i=0;i<200;i++){const f=fortuneOf('u'+i,'2026-11-16');assert.ok(f.number>=1&&f.number<=45);}
});

test('채팅 !운세는 보상 없이 200자 안으로 답하고 잘못된 사용법은 안내한다',()=>{
  const store=new Store();store.create('r','방');let now=Date.parse('2026-11-16T03:00:00Z');
  const engine=new Engine(store,{now:()=>now});
  const say=(message,id='u')=>{now+=21000;return engine.handle('r',{id:'e'+now,message,user:{id,nickname:'팬'}});};
  const first=say('!운세').text;
  assert.match(first,/팬님의 오늘 운세/);assert.ok([...first].length<=200);
  assert.equal(say('!운세').text,first);
  assert.match(say('!운세 추가').text,/사용법: !운세/);
  assert.equal(store.load('r').users.u,undefined,'운세는 프로필·포인트를 만들거나 바꾸지 않는다');
  assert.match(say('!도움말').text,/!운세/);
  assert.ok([...fortuneReply('가'.repeat(40),'x','2026-11-16')].length<=200);
});
