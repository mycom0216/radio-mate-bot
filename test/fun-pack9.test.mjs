// fun-pack9.mjs (이름 풀이 · 하루 점수 · 오늘의 색 조합) 단위 테스트 + core 연결 확인.
// 읽는 법: test('설명', () => { ... }) 한 덩어리가 "확인 하나"예요. assert.* 가 하나라도 틀리면 그 테스트가 실패합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {Engine,Store} from '../core.mjs';
import {CHAT_LIMIT} from '../fun-pack2.mjs';
import {NAME_TRAITS,NAME_ADVICE,DAY_NOTES,COLOR_SETS,nameText,scoreNote,dayScoreText,colorSetText} from '../fun-pack9.mjs';

// 글자 수를 이모지까지 정확히 세는 도우미([...s] 는 글자 하나를 한 칸으로 셉니다).
const len=s=>[...s].length;

test('문구 목록: 중복 없고 길이 안전, 점수 구간은 큰 점수부터', () => {
  assert.equal(new Set(NAME_TRAITS).size,NAME_TRAITS.length);for(const t of NAME_TRAITS)assert.ok(len(t)<=25,t);
  assert.equal(new Set(NAME_ADVICE).size,NAME_ADVICE.length);for(const t of NAME_ADVICE)assert.ok(len(t)<=25,t);
  // find() 가 "위에서부터 처음 맞는 구간"을 고르므로 최소점수가 큰 순서(내림차순)여야 합니다.
  for(let i=1;i<DAY_NOTES.length;i++)assert.ok(DAY_NOTES[i-1][0]>DAY_NOTES[i][0]);
  assert.equal(DAY_NOTES[DAY_NOTES.length-1][0],60,'가장 낮은 구간은 60점부터');
  assert.equal(new Set(COLOR_SETS.map(c=>c[0]+c[1])).size,COLOR_SETS.length);
  for(const [a,b,tip] of COLOR_SETS){assert.ok(a&&b&&tip);assert.ok(len(tip)<=30,tip);}
});

test('이름 풀이: 같은 이름은 항상 같고, 이름마다 다양, 날짜와 무관', () => {
  assert.equal(nameText('민지'),nameText('민지'));
  assert.match(nameText('민지'),/^🔤 민지님은 .*재미로 보는 풀이예요\)$/u);
  assert.match(nameText(''),/청취자님/u);
  const seen=new Set();for(let i=0;i<60;i++)seen.add(nameText(`이름${i}`));
  assert.ok(seen.size>=8,'이름이 다르면 풀이가 다양해야 함');
  assert.ok(len(nameText('가'.repeat(400)))<=CHAT_LIMIT);
  // 줄바꿈이 섞인 이름도 한 줄로 정리됩니다.
  assert.ok(!/\n/u.test(nameText('민\n지')));
});

test('하루 점수: 60~100 범위, 같은 이름·날은 같고 이름/날짜가 바뀌면 다양', () => {
  assert.equal(dayScoreText('민지',5),dayScoreText('민지',5));
  const scores=new Set();
  for(let i=0;i<80;i++){
    const t=dayScoreText(`이름${i}`,5);
    const m=t.match(/(\d+)점/u);assert.ok(m,t);
    const s=Number(m[1]);assert.ok(s>=60&&s<=100,`${s}점`);scores.add(s);
  }
  assert.ok(scores.size>=10,'점수가 한 값에 몰리면 안 됨');
  const byDay=new Set();for(let d=0;d<40;d++)byDay.add(dayScoreText('민지',d));
  assert.ok(byDay.size>=5);
  assert.ok(len(dayScoreText('가'.repeat(400),1))<=CHAT_LIMIT);
});

test('점수 한마디: 구간 경계가 맞다', () => {
  assert.equal(scoreNote(100),DAY_NOTES[0][1]);assert.equal(scoreNote(95),DAY_NOTES[0][1]);
  assert.equal(scoreNote(94),DAY_NOTES[1][1]);assert.equal(scoreNote(60),DAY_NOTES[4][1]);
  assert.equal(scoreNote(10),DAY_NOTES[4][1],'범위 밖이어도 에러 없이 가장 낮은 구간');
});

test('오늘의 색 조합: 방 전체 같은 결과, 날짜마다 다양', () => {
  assert.equal(colorSetText(9),colorSetText(9));
  const seen=new Set();
  for(let d=0;d<60;d++){const t=colorSetText(d);assert.ok(len(t)<=CHAT_LIMIT);assert.match(t,/^🎨 오늘의 색 조합: .* \+ /u);seen.add(t);}
  assert.ok(seen.size>=5);
});

test('core 연결: 세 명령이 실제 채팅 흐름에서 답한다(이름 없으면 호출한 사람)', () => {
  const store=new Store(':memory:');
  let now=Date.parse('2026-12-10T03:00:00Z');
  const engine=new Engine(store,{now:()=>now,int:a=>a});
  store.create('a','A');
  const say=(id,message,nickname='민지')=>{now+=21000;return engine.handle('a',{id,user:{id:'u1',nickname},message,isDj:false}).text;};
  assert.match(say('e1','!이름풀이'),/^🔤 민지님은 /u);
  assert.match(say('e2','!이름풀이 철수'),/^🔤 철수님은 /u);
  assert.match(say('e3','!하루점수'),/^💯 민지님의 오늘 하루 점수는 \d+점!/u);
  assert.match(say('e4','!하루점수 철수'),/^💯 철수님의/u);
  assert.match(say('e5','!오늘의색조합'),/^🎨 오늘의 색 조합: /u);
});
