// fun-pack4.mjs (MBTI 한마디 · 오늘의 사자성어 · 오늘의 영어 한마디) 단위 테스트 + core 연결 확인.
import test from 'node:test';
import assert from 'node:assert/strict';
import {Engine,Store} from '../core.mjs';
import {CHAT_LIMIT} from '../fun-pack2.mjs';
import {MBTI_TYPES,IDIOMS,ENGLISH,mbtiText,idiomText,englishText} from '../fun-pack4.mjs';

const len=s=>[...s].length;

test('MBTI 목록: 16개 유형이 빠짐없이 한 번씩, 짝이 서로를 가리킴', () => {
  assert.equal(MBTI_TYPES.length,16);
  const types=MBTI_TYPES.map(t=>t[0]);
  assert.equal(new Set(types).size,16);
  // E/I × N/S × T/F × J/P 모든 조합이 있어야 해요.
  for(const a of 'EI')for(const b of 'NS')for(const c of 'TF')for(const d of 'JP')assert.ok(types.includes(a+b+c+d),a+b+c+d);
  const byType=new Map(MBTI_TYPES.map(t=>[t[0],t]));
  for(const [type,nick,note,match] of MBTI_TYPES){
    assert.ok(nick&&note&&len(note)<=40,type);
    assert.ok(byType.has(match),`${type} 의 짝 ${match} 가 목록에 없음`);
    assert.equal(byType.get(match)[3],type,`${type}↔${match} 짝이 서로를 가리켜야 함`);
    assert.notEqual(match,type);
  }
});

test('사자성어·영어 목록: 중복 없고 길이 안전', () => {
  for(const list of [IDIOMS,ENGLISH]){
    assert.ok(list.length>=10);assert.equal(new Set(list.map(x=>x[0])).size,list.length);
    for(const [a,b] of list){assert.ok(a&&b);assert.ok(len(a)+len(b)<=100,a);}
  }
  for(const [word] of IDIOMS)assert.equal(len(word),4,word); // 사자성어는 네 글자
});

test('MBTI: 유형을 쓰면 설명, 대소문자 무관, 잘못된 형식은 사용법 오류', () => {
  const t=mbtiText('enfp','u1','2026-12-10');
  assert.match(t,/ENFP\(자유로운 영혼\)/);assert.match(t,/잘 맞는 유형: INTJ/);
  assert.equal(t,mbtiText('ENFP','u9','다른날'));            // 유형을 쓰면 사람·날짜와 무관
  for(const bad of ['ABCD','ENF','ENFPX','가나다라','EEEE','1234'])assert.throws(()=>mbtiText(bad,'u1','d'),/알파벳 4글자/,bad);
  for(const [type] of MBTI_TYPES)assert.ok(len(mbtiText(type,'u','d'))<=CHAT_LIMIT);
});

test('MBTI: 유형 없이 쓰면 사람·날짜로 고정된 오늘의 유형', () => {
  const a=mbtiText('','u1','2026-12-10');
  assert.equal(a,mbtiText(undefined,'u1','2026-12-10'));
  assert.equal(a,mbtiText('   ','u1','2026-12-10'));
  assert.match(a,/오늘의 나는 [A-Z]{4}/);
  const seen=new Set();for(let i=0;i<60;i++)seen.add(mbtiText('', 'u'+i,'2026-12-10').match(/나는 ([A-Z]{4})/)[1]);
  assert.ok(seen.size>=8);
});

test('오늘의 사자성어·영어 한마디: 같은 날은 같은 결과, 날이 바뀌면 달라질 수 있음, 200자 안', () => {
  for(const fn of [idiomText,englishText]){
    assert.equal(fn('2026-12-10'),fn('2026-12-10'));
    const seen=new Set();for(let d=1;d<=30;d++)seen.add(fn(`2026-11-${String(d).padStart(2,'0')}`));
    assert.ok(seen.size>5);for(const t of seen)assert.ok(len(t)<=CHAT_LIMIT);
  }
  assert.match(idiomText('2026-12-10'),/오늘의 사자성어/);assert.match(englishText('2026-12-10'),/오늘의 영어 한마디/);
});

// ───── 실제 채팅 흐름(엔진) ─────
function chat() {
  const store=new Store();let time=Date.parse('2026-12-10T12:00:00+09:00'),seq=0;
  const engine=new Engine(store,{now:()=>time,int:a=>a});store.create('a','A');
  return (message,user='u1',nickname='하늘')=>{time+=21000;return engine.handle('a',{id:'m'+(++seq),user:{id:user,nickname},message,isDj:false}).text||'';};
}

test('!mbti(대소문자·한글 이름 포함)·!사자성어·!영어한마디: 채팅에서 답이 나오고 오류는 안내 답변', () => {
  const say=chat();
  assert.match(say('!mbti ENFP'),/ENFP\(/);
  assert.match(say('!MBTI infj'),/INFJ\(/);
  assert.match(say('!엠비티아이 ISTP'),/ISTP\(/);
  assert.match(say('!mbti'),/오늘의 나는/);
  assert.match(say('!mbti 가나다라'),/알파벳 4글자/);
  assert.match(say('!사자성어'),/오늘의 사자성어/);
  assert.equal(say('!영어한마디'),say('!영어한마디','u2','다른사람'));
  assert.match(say('!영어한마디'),/오늘의 영어 한마디/);
});
