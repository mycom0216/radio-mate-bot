// fun-pack2.mjs (삼행시 · 오늘의 컬러 · 소라고둥) 단위 테스트 + core 연결 확인.
import test from 'node:test';
import assert from 'node:assert/strict';
import {Engine,Store} from '../core.mjs';
import {poemText,colorText,conchText,hashText,LINE_TAILS,COLORS,CONCH,CHAT_LIMIT,POEM_MIN,POEM_MAX} from '../fun-pack2.mjs';

const len=s=>[...s].length;

test('문구 목록: 비어 있지 않고 중복이 없고 길이가 안전해요', () => {
  for(const list of [LINE_TAILS,CONCH]){assert.ok(list.length>=5);assert.equal(new Set(list).size,list.length);for(const s of list)assert.ok(len(s)<=40,s);}
  assert.equal(new Set(COLORS.map(c=>c[0])).size,COLORS.length);
  for(const [name,emoji,note] of COLORS){assert.ok(name&&emoji&&note);assert.ok(len(note)<=60,note);}
  // 한 시 안에서 꼬리말이 겹치지 않으려면 꼬리말 수가 최대 글자 수보다 커야 해요.
  assert.ok(LINE_TAILS.length>POEM_MAX);
});

test('hashText: 같은 입력은 같은 값, 다른 입력은 (거의) 다른 값', () => {
  assert.equal(hashText('a|2026-12-10'),hashText('a|2026-12-10'));
  assert.notEqual(hashText('a|2026-12-10'),hashText('b|2026-12-10'));
  assert.ok(Number.isInteger(hashText('😀한글')));assert.ok(hashText('')>=0);
});

test('삼행시: 글자 수만큼 줄이 나오고, 같은 날 같은 단어는 같은 시', () => {
  const t=poemText('라디오','2026-12-10');
  assert.equal(t,poemText('라디오','2026-12-10'));
  for(const c of ['라:','디:','오:'])assert.ok(t.includes(c),c);
  assert.equal(t.split(' / ').length,3);
  // 한 시 안에 같은 꼬리말이 반복되지 않아요.
  const tails=t.split(' / ').map(x=>x.replace(/^.*?([가-힣A-Za-z0-9]): /u,''));
  assert.equal(new Set(tails).size,tails.length);
  assert.ok(len(t)<=CHAT_LIMIT);
});

test('삼행시: 5글자도 200자 안, 공백·기호는 글자로 세지 않음', () => {
  assert.ok(len(poemText('가나다라마','x'))<=CHAT_LIMIT);
  assert.equal(poemText('라 디-오','x').split(' / ').length,3);
});

test('삼행시: 잘못된 입력은 사용법 오류', () => {
  assert.throws(()=>poemText(''),/단어/);
  assert.throws(()=>poemText('   !!! '),/단어/);
  assert.throws(()=>poemText('가'),new RegExp(`${POEM_MIN}~${POEM_MAX}`));
  assert.throws(()=>poemText('가나다라마바'),/6글자/);
  assert.throws(()=>poemText(undefined),/단어/);
});

test('오늘의 컬러: 사람·날짜로 고정, 날짜가 바뀌면 달라질 수 있음', () => {
  const a=colorText('바다','u1','2026-12-10');
  assert.equal(a,colorText('바다','u1','2026-12-10'));
  assert.ok(a.includes('바다님'));
  const seen=new Set();for(let d=1;d<=30;d++)seen.add(colorText('바다','u1',`2026-11-${String(d).padStart(2,'0')}`));
  assert.ok(seen.size>3);
  assert.ok(colorText('','u1','2026-12-10').includes('청취자님'));
  assert.ok(len(colorText('가'.repeat(500),'u1','d'))<=CHAT_LIMIT);
});

test('소라고둥: 주입한 pick 으로 답이 고정되고, 빈 질문은 오류, 긴 질문은 잘려요', () => {
  assert.ok(conchText('치킨?',()=>0).endsWith(CONCH[0]));
  assert.ok(conchText('치킨?',(lo,hi)=>hi).endsWith(CONCH[CONCH.length-1]));
  assert.throws(()=>conchText('   ',()=>0),/물어볼/);
  assert.throws(()=>conchText(undefined,()=>0),/물어볼/);
  const long=conchText('가'.repeat(300),()=>0);assert.ok(len(long)<=CHAT_LIMIT);assert.ok(long.includes('…'));
});

test('모든 소라고둥 답과 컬러가 채팅 200자 안', () => {
  for(let i=0;i<CONCH.length;i++)assert.ok(len(conchText('x'.repeat(60),()=>i))<=CHAT_LIMIT);
  for(let i=0;i<COLORS.length;i++)assert.ok(len(colorText('n','u'+i,'d'+i))<=CHAT_LIMIT);
});

// ───── 실제 채팅 흐름(엔진): 명령이 연결돼 있고 오류가 채팅 답변으로 나오는지 ─────
function chat() {
  const store=new Store();let time=Date.parse('2026-12-10T12:00:00+09:00'),seq=0;
  const engine=new Engine(store,{now:()=>time,int:a=>a});store.create('a','A');
  return (message,user='u1',nickname='하늘')=>{time+=21000;return engine.handle('a',{id:'m'+(++seq),user:{id:user,nickname},message,isDj:false}).text||'';};
}

test('!삼행시·!오늘의컬러·!소라고둥: 채팅에서 답이 나와요', () => {
  const say=chat();
  assert.match(say('!삼행시 라디오'),/삼행시/);
  assert.match(say('!오늘의컬러'),/하늘님의 오늘의 컬러/);
  assert.equal(say('!오늘의컬러'),say('!오늘의컬러'));
  assert.match(say('!소라고둥 오늘 치킨 먹을까?'),/🐚/);
});

test('잘못된 입력은 사용법 답변(예외 없음)', () => {
  const say=chat();
  assert.match(say('!삼행시'),/단어/);
  assert.match(say('!삼행시 가'),/2~5/);
  assert.match(say('!소라고둥'),/물어볼/);
});
