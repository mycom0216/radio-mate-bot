// fun-catalog.mjs (표로 만드는 가볍게 즐기기 100개+) 검증 테스트: 모든 항목의 형식·중복·길이를 자동으로 검사하고 core 연결을 확인합니다.
// 문구를 추가했을 때 이 테스트가 통과하면 형식은 안전해요.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Engine,Store} from '../core.mjs';
import {CHAT_LIMIT} from '../fun-pack2.mjs';
import {CATALOG_ENTRIES,FUN_CATALOG,CATALOG_COMMANDS,catalogText} from '../fun-catalog.mjs';

const len=s=>[...s].length;
const coreSource=readFileSync(new URL('../core.mjs',import.meta.url),'utf8');
// 이모지 1개(키캡·국기 제외한 일반 이모지 시퀀스 포함)를 느슨하게 확인: 한글·영문·숫자가 아니고 1~8 코드포인트.
const iconOk=icon=>typeof icon==='string'&&len(icon)>=1&&len(icon)<=8&&!/[가-힣A-Za-z0-9\s]/u.test(icon);

test('카탈로그 규모: 명령 100개 이상', () => {
  assert.ok(CATALOG_ENTRIES.length>=100,`현재 ${CATALOG_ENTRIES.length}개`);
  assert.equal(FUN_CATALOG.size,CATALOG_ENTRIES.length,'명령 이름이 중복되면 Map 크기가 줄어요');
});

test('모든 항목의 형식: 이름·아이콘·제목·범위·문구 개수·길이·중복', () => {
  const problems=[];
  for(const e of CATALOG_ENTRIES){
    const id=e?.cmd??'(이름 없음)';
    if(!/^[가-힣]{2,8}$/u.test(e.cmd||''))problems.push(`${id}: 명령은 한글 2~8자`);
    if(!iconOk(e.icon))problems.push(`${id}: icon 은 이모지만`);
    if(!e.title||len(e.title)>8||/[!@#]/u.test(e.title))problems.push(`${id}: title 은 8자 이하`);
    if(!['day','person','name'].includes(e.scope))problems.push(`${id}: scope 는 day/person/name`);
    if(!Array.isArray(e.items)||e.items.length<8||e.items.length>14)problems.push(`${id}: 문구는 8~14개(현재 ${e.items?.length})`);
    else{
      if(new Set(e.items).size!==e.items.length)problems.push(`${id}: 문구 중복`);
      for(const item of e.items){
        if(typeof item!=='string'||!item.trim()||len(item)>40)problems.push(`${id}: 문구는 1~40자 → ${item}`);
        else if(/https?:|www\.|@|\n/u.test(item)||item!==item.trim())problems.push(`${id}: 링크·@·줄바꿈·앞뒤 공백 금지 → ${item}`);
      }
    }
  }
  assert.deepEqual(problems,[]);
});

test('다른 명령과 이름이 겹치지 않음(core.mjs 에 따옴표로 쓰인 이름이면 충돌)', () => {
  const clash=CATALOG_COMMANDS.filter(cmd=>coreSource.includes(`'${cmd}'`)||coreSource.includes(`"${cmd}"`));
  assert.deepEqual(clash,[],'core.mjs 가 이미 쓰는 명령 이름이에요. 다른 이름으로 바꿔 주세요');
  // 같은 이름에 "오늘의" 가 붙은/빠진 변형이 이미 있는지는 사람이 검토하지만, 최소한 !소문자 별칭과 겹치지 않게 대소문자도 확인.
  assert.equal(new Set(CATALOG_COMMANDS.map(c=>c.toLowerCase())).size,CATALOG_COMMANDS.length);
});

test('답변: scope 별 고정성과 길이', () => {
  for(const e of CATALOG_ENTRIES){
    const a=catalogText(e,{arg:'철수',me:'민지',userId:'u1',day:5}),b=catalogText(e,{arg:'철수',me:'민지',userId:'u1',day:5});
    assert.equal(a,b,e.cmd);
    assert.ok(a.startsWith(e.icon)&&len(a)<=CHAT_LIMIT,e.cmd);
    if(e.scope==='day')assert.ok(a.includes(`오늘의 ${e.title}: `)&&!a.includes('님'),e.cmd);
    if(e.scope==='name'){assert.match(a,/철수님의/u);assert.match(catalogText(e,{me:'민지',userId:'u1',day:5}),/민지님의/u);}
    if(e.scope==='person')assert.match(catalogText(e,{arg:'무시',me:'민지',userId:'u1',day:5}),/민지님의/u);
    // 아주 긴 이름도 채팅 한도 안.
    assert.ok(len(catalogText(e,{arg:'가'.repeat(400),me:'나'.repeat(400),userId:'u',day:1}))<=CHAT_LIMIT,e.cmd);
  }
});

test('결과가 날짜·사람에 따라 다양하게 나옴(한 가지로 굳지 않음)', () => {
  for(const e of CATALOG_ENTRIES){
    const seen=new Set();
    for(let i=0;i<60;i++)seen.add(catalogText(e,{arg:`이름${i}`,me:`나${i}`,userId:`u${i}`,day:i}));
    assert.ok(seen.size>=3,`${e.cmd}: 60번 중 ${seen.size}종만 나옴`);
  }
});

test('core 연결: 모든 카탈로그 명령이 실제 채팅에서 답함', () => {
  const store=new Store();store.create('a','A');
  let now=Date.parse('2026-12-10T03:00:00Z');
  const engine=new Engine(store,{now:()=>now,int:a=>a});
  let id=0;const say=message=>{now+=21000;return engine.handle('a',{id:String(++id),user:{id:`u${id}`,nickname:'민지'},message,isDj:false}).text;};
  for(const e of CATALOG_ENTRIES){
    const text=say(`!${e.cmd}`);
    assert.ok(text&&text.startsWith(e.icon),`${e.cmd} → ${text}`);
    assert.ok(text.includes(e.scope==='day'?`오늘의 ${e.title}`:`민지님의 오늘의 ${e.title}`),e.cmd);
  }
  assert.match(say('!오늘의영화'),/민지님은 오늘/u); // 기존 fun-pack 명령과 함께 동작
});

test('명령어 목록(app.js)과 문서(COMMANDS.md)에 모든 카탈로그 명령이 들어 있음', () => {
  const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
  const doc=readFileSync(new URL('../docs/COMMANDS.md',import.meta.url),'utf8');
  const missingApp=CATALOG_COMMANDS.filter(cmd=>!app.includes(`'!${cmd}`));
  assert.deepEqual(missingApp,[],'public/app.js 의 명령어 그룹에 없는 명령');
  const missingDoc=CATALOG_COMMANDS.filter(cmd=>!doc.includes(`!${cmd}`));
  assert.deepEqual(missingDoc,[],'docs/COMMANDS.md 에 없는 명령(node docs/build-commands.mjs 로 다시 만드세요)');
});
