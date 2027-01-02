// fun-pack8.mjs (오늘의 영화 장르 · 오늘의 취미 · 오늘의 꿈 풀이) 단위 테스트 + core 연결 확인.
import test from 'node:test';
import assert from 'node:assert/strict';
import {Engine,Store} from '../core.mjs';
import {CHAT_LIMIT} from '../fun-pack2.mjs';
import {GENRES,HOBBIES,DREAMS,genreText,hobbyText,dreamText} from '../fun-pack8.mjs';

const len=s=>[...s].length;

test('문구 목록: 중복 없고 길이 안전', () => {
  for(const [list,max] of [[GENRES,40],[HOBBIES,40],[DREAMS,40]]){
    assert.equal(new Set(list.map(x=>x[0])).size,list.length);
    for(const [a,b] of list){assert.ok(a&&b);assert.ok(len(b)<=max,a);}
  }
});

test('오늘의 영화 장르: 이름 반영, 같은 이름·날은 같고 다양', () => {
  assert.equal(genreText('민지',3),genreText('민지',3));
  assert.match(genreText('민지',3),/^🎬 민지님은 오늘 "/u);
  assert.match(genreText('',3),/청취자님/u);
  const byName=new Set(),byDay=new Set();
  for(let i=0;i<40;i++){byName.add(genreText(`이름${i}`,3));byDay.add(genreText('민지',i));}
  assert.ok(byName.size>=4&&byDay.size>=4);
  assert.ok(len(genreText('가'.repeat(300),1))<=CHAT_LIMIT);
});

test('오늘의 취미: 방 전체 같은 결과, 날짜마다 다양', () => {
  assert.equal(hobbyText(9),hobbyText(9));
  const seen=new Set();
  for(let d=0;d<60;d++){const t=hobbyText(d);assert.ok(len(t)<=CHAT_LIMIT);assert.match(t,/^🎨 오늘의 취미: /u);seen.add(t);}
  assert.ok(seen.size>=5);
});

test('꿈 풀이: 아는 소재는 그 풀이, 모르거나 없으면 오늘의 꿈(안내 포함)', () => {
  assert.match(dreamText('용','u1',1),/^🌙 "용" 꿈: 좋은 일이/u);
  assert.match(dreamText(' 물 ','u1',1),/^🌙 "물" 꿈/u); // 앞뒤 공백 무시
  const none=dreamText('','u1',1);assert.match(none,/^🌙 오늘 밤엔 "/u);assert.ok(!none.includes('아직 몰라요'));
  assert.equal(dreamText('','u1',1),dreamText('','u1',1));
  const unknown=dreamText('외계인','u1',1);assert.match(unknown,/"외계인"은 아직 몰라요/u);
  // 아주 긴 입력도 채팅 한도 안, 소재가 길면 잘려서 안내
  assert.ok(len(dreamText('가'.repeat(500),'u',1))<=CHAT_LIMIT);
  const seen=new Set();for(let i=0;i<40;i++)seen.add(dreamText('',`u${i}`,1));
  assert.ok(seen.size>=4);
});

test('core 연결: !오늘의영화 · !오늘의취미 · !꿈풀이', () => {
  const store=new Store();store.create('a','A');
  let now=Date.parse('2026-12-10T03:00:00Z');
  const engine=new Engine(store,{now:()=>now,int:a=>a});
  const say=(message,id)=>{now+=21000;return engine.handle('a',{id,user:{id:'u1',nickname:'민지'},message,isDj:false}).text;};
  assert.match(say('!오늘의영화','1'),/민지님은 오늘/u);
  assert.match(say('!오늘의영화 철수','2'),/철수님은 오늘/u);
  assert.match(say('!오늘의취미','3'),/🎨 오늘의 취미/u);
  assert.match(say('!꿈풀이 용','4'),/"용" 꿈/u);
  assert.match(say('!꿈풀이','5'),/오늘 밤엔/u);
});
