// fun-pack7.mjs (오늘의 운동 · 오늘의 간식 · 오늘의 노래 분위기) 단위 테스트 + core 연결 확인.
import test from 'node:test';
import assert from 'node:assert/strict';
import {Engine,Store} from '../core.mjs';
import {CHAT_LIMIT} from '../fun-pack2.mjs';
import {WORKOUTS,SNACKS,MOODS,workoutText,snackText,moodText} from '../fun-pack7.mjs';

const len=s=>[...s].length;

test('문구 목록: 중복 없고 길이 안전', () => {
  assert.equal(new Set(WORKOUTS.map(w=>w[0])).size,WORKOUTS.length);
  for(const [n,a] of WORKOUTS){assert.ok(n&&a);assert.ok(len(n)+len(a)<=30,n);}
  assert.equal(new Set(SNACKS).size,SNACKS.length);for(const s of SNACKS)assert.ok(len(s)<=20,s);
  assert.equal(new Set(MOODS.map(m=>m[0])).size,MOODS.length);
  for(const [m,n] of MOODS){assert.ok(m&&n);assert.ok(len(n)<=50,n);}
});

test('오늘의 운동: 방 전체 같은 결과, 날짜마다 다양, 안내 문구 포함', () => {
  assert.equal(workoutText(9),workoutText(9));
  const seen=new Set();
  for(let d=0;d<60;d++){const t=workoutText(d);assert.ok(len(t)<=CHAT_LIMIT);assert.match(t,/^💪 오늘의 운동: .*쉬어 가요$/u);seen.add(t);}
  assert.ok(seen.size>=5);
});

test('오늘의 간식: 이름 반영, 같은 이름·날은 같고 이름/날짜가 바뀌면 다양', () => {
  assert.equal(snackText('민지',3),snackText('민지',3));
  assert.match(snackText('민지',3),/^🍪 민지님의 오늘의 간식은 "/u);
  assert.match(snackText('',3),/청취자님/u);
  const byName=new Set(),byDay=new Set();
  for(let i=0;i<40;i++){byName.add(snackText(`이름${i}`,3));byDay.add(snackText('민지',i));}
  assert.ok(byName.size>=5&&byDay.size>=5);
  assert.ok(len(snackText('가'.repeat(300),1))<=CHAT_LIMIT);
});

test('오늘의 노래 분위기: 사람+날짜 결정적, 사람마다 다양', () => {
  assert.equal(moodText('민지','u1',4),moodText('민지','u1',4));
  assert.match(moodText('민지','u1',4),/^🎵 민지님은 오늘 "/u);
  const seen=new Set();for(let i=0;i<40;i++)seen.add(moodText('x',`u${i}`,4));
  assert.ok(seen.size>=4);
  assert.ok(len(moodText('가'.repeat(300),'u',1))<=CHAT_LIMIT);
});

test('core 연결: !오늘의운동 · !오늘의간식 · !오늘의노래분위기', () => {
  const store=new Store();store.create('a','A');
  let now=Date.parse('2026-12-10T03:00:00Z');
  const engine=new Engine(store,{now:()=>now,int:a=>a});
  const say=(message,id)=>{now+=21000;return engine.handle('a',{id,user:{id:'u1',nickname:'민지'},message,isDj:false}).text;};
  assert.match(say('!오늘의운동','1'),/💪 오늘의 운동/u);
  assert.match(say('!오늘의간식','2'),/민지님의 오늘의 간식은/u);
  assert.match(say('!오늘의간식 철수','3'),/철수님의 오늘의 간식은/u);
  assert.match(say('!오늘의노래분위기','4'),/민지님은 오늘/u);
});
