// fun-pack5.mjs (혈액형 한마디 · 오늘의 우리말 · 감성 한 줄) 단위 테스트 + core 연결 확인.
import test from 'node:test';
import assert from 'node:assert/strict';
import {Engine,Store} from '../core.mjs';
import {CHAT_LIMIT} from '../fun-pack2.mjs';
import {BLOOD_TYPES,WORDS,LINES,bloodText,wordText,lineText} from '../fun-pack5.mjs';

const len=s=>[...s].length;

test('혈액형 목록: A·B·O·AB 한 번씩, 한 줄 후보 여러 개', () => {
  assert.deepEqual(BLOOD_TYPES.map(t=>t[0]),['A','B','O','AB']);
  for(const [type,note,lines] of BLOOD_TYPES){
    assert.ok(note&&lines.length>=3,type);
    assert.equal(new Set(lines).size,lines.length);
    for(const l of lines)assert.ok(len(l)<=40,l);
  }
});

test('혈액형: 대소문자·형 붙임 허용, 같은 입력은 같은 결과, 길이 안전', () => {
  for(const t of ['A','a','A형','ab','AB형','b형','O'])assert.match(bloodText(t,'u1',5),/^🩸 (AB|A|B|O)형:/u);
  assert.equal(bloodText('ab','u1',5),bloodText('AB형','u2',5)); // 혈액형을 쓰면 사람과 무관
  assert.equal(bloodText('','u1',5),bloodText('','u1',5));
  for(let d=0;d<50;d++)for(const t of ['','A','B','O','AB'])assert.ok(len(bloodText(t,'u',d))<=CHAT_LIMIT);
  // 사람·날짜가 바뀌면 "오늘의 내 혈액형" 이 여러 종류 나와야 해요.
  const seen=new Set();for(let i=0;i<40;i++)seen.add(bloodText('',`u${i}`,1).slice(0,4));
  assert.ok(seen.size>=3);
});

test('혈액형: 잘못된 입력은 사용법 Error', () => {
  for(const bad of ['C','ABO','가나','Rh+','AA'])assert.throws(()=>bloodText(bad,'u',1),/A · B · O · AB/u);
});

test('우리말 목록: 중복 없고 길이 안전, 날짜별 결정적', () => {
  assert.ok(WORDS.length>=15);assert.equal(new Set(WORDS.map(w=>w[0])).size,WORDS.length);
  for(const [w,m] of WORDS){assert.ok(w&&m);assert.ok(len(w)+len(m)<=100,w);}
  assert.equal(wordText(7),wordText(7));
  const seen=new Set();for(let d=0;d<60;d++){const t=wordText(d);assert.ok(len(t)<=CHAT_LIMIT);seen.add(t);}
  assert.ok(seen.size>=5);
});

test('감성 한 줄: 이름 반영, 사람마다 다르고 같은 사람·날은 같음', () => {
  assert.equal(new Set(LINES).size,LINES.length);
  for(const l of LINES)assert.ok(len(l)<=60,l);
  assert.equal(lineText('민지','u1',3),lineText('민지','u1',3));
  assert.match(lineText('민지','u1',3),/민지님을 위한 오늘의 한 줄/u);
  assert.match(lineText('','u1',3),/청취자님/u);
  const seen=new Set();for(let i=0;i<40;i++)seen.add(lineText('x',`u${i}`,3));
  assert.ok(seen.size>=5);
  // 긴 이름이어도 채팅 한도 안.
  assert.ok(len(lineText('가'.repeat(300),'u',1))<=CHAT_LIMIT);
});

test('core 연결: !혈액형 · !우리말 · !감성한줄', () => {
  const store=new Store();store.create('a','A');
  let now=Date.parse('2026-12-10T03:00:00Z');
  const engine=new Engine(store,{now:()=>now,int:a=>a});
  const say=(message,id)=>{now+=21000;return engine.handle('a',{id,user:{id:'u1',nickname:'민지'},message,isDj:false}).text;};
  assert.match(say('!혈액형 O','1'),/🩸 O형/u);
  assert.match(say('!혈액형','2'),/🩸 (AB|A|B|O)형/u);
  assert.match(say('!혈액형 Z','3'),/A · B · O · AB/u);
  assert.match(say('!우리말','4'),/📖 오늘의 우리말/u);
  assert.match(say('!감성한줄','5'),/민지님을 위한 오늘의 한 줄/u);
});
