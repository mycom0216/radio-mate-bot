// fun-pack6.mjs (오늘의 칭호 · 오늘의 도전 · 행운의 장소) 단위 테스트 + core 연결 확인.
import test from 'node:test';
import assert from 'node:assert/strict';
import {Engine,Store} from '../core.mjs';
import {CHAT_LIMIT} from '../fun-pack2.mjs';
import {TITLES,CHALLENGES,PLACES,titleText,challengeText,placeText} from '../fun-pack6.mjs';

const len=s=>[...s].length;

test('문구 목록: 중복 없고 길이 안전', () => {
  assert.equal(new Set(TITLES).size,TITLES.length);for(const t of TITLES)assert.ok(len(t)<=20,t);
  assert.equal(new Set(CHALLENGES).size,CHALLENGES.length);for(const c of CHALLENGES)assert.ok(len(c)<=40,c);
  assert.equal(new Set(PLACES.map(p=>p[0])).size,PLACES.length);
  for(const [p,n] of PLACES){assert.ok(p&&n);assert.ok(len(n)<=50,n);}
});

test('오늘의 칭호: 같은 이름·날은 같고, 이름/날짜가 바뀌면 다양', () => {
  assert.equal(titleText('민지',3),titleText('민지',3));
  assert.match(titleText('민지',3),/^🏅 민지님의 오늘의 칭호는 "/u);
  assert.match(titleText('',3),/청취자님/u);
  const byName=new Set(),byDay=new Set();
  for(let i=0;i<40;i++){byName.add(titleText(`이름${i}`,3));byDay.add(titleText('민지',i));}
  assert.ok(byName.size>=5&&byDay.size>=5);
  assert.ok(len(titleText('가'.repeat(300),1))<=CHAT_LIMIT);
});

test('오늘의 도전: 방 전체 같은 결과, 날짜마다 다양, 길이 안전', () => {
  assert.equal(challengeText(9),challengeText(9));
  const seen=new Set();
  for(let d=0;d<60;d++){const t=challengeText(d);assert.ok(len(t)<=CHAT_LIMIT);assert.match(t,/^🎯 오늘의 도전: /u);seen.add(t);}
  assert.ok(seen.size>=5);
});

test('행운의 장소: 사람+날짜 결정적, 사람마다 다양', () => {
  assert.equal(placeText('민지','u1',4),placeText('민지','u1',4));
  assert.match(placeText('민지','u1',4),/^🍀 민지님의 오늘의 행운 장소는 "/u);
  const seen=new Set();for(let i=0;i<40;i++)seen.add(placeText('x',`u${i}`,4));
  assert.ok(seen.size>=5);
  assert.ok(len(placeText('가'.repeat(300),'u',1))<=CHAT_LIMIT);
});

test('core 연결: !오늘의칭호 · !오늘의도전 · !행운의장소', () => {
  const store=new Store();store.create('a','A');
  let now=Date.parse('2026-12-10T03:00:00Z');
  const engine=new Engine(store,{now:()=>now,int:a=>a});
  const say=(message,id)=>{now+=21000;return engine.handle('a',{id,user:{id:'u1',nickname:'민지'},message,isDj:false}).text;};
  assert.match(say('!오늘의칭호','1'),/민지님의 오늘의 칭호는/u);
  assert.match(say('!오늘의칭호 철수','2'),/철수님의 오늘의 칭호는/u);
  assert.match(say('!오늘의도전','3'),/🎯 오늘의 도전/u);
  assert.match(say('!행운의장소','4'),/민지님의 오늘의 행운 장소는/u);
});
