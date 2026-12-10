// fun-pack3.mjs (별자리 운세 · 닮은 동물 · 오늘의 속담) 단위 테스트 + core 연결 확인.
import test from 'node:test';
import assert from 'node:assert/strict';
import {Engine,Store} from '../core.mjs';
import {CHAT_LIMIT} from '../fun-pack2.mjs';
import {SIGNS,FORTUNES,ANIMALS,PROVERBS,findSignByName,findSignByDate,parseSign,horoscopeText,animalText,proverbText,ANIMAL_NAME_MAX} from '../fun-pack3.mjs';

const len=s=>[...s].length;

test('문구 목록: 중복 없고 길이 안전', () => {
  assert.equal(SIGNS.length,12);
  for(const list of [FORTUNES]){assert.equal(new Set(list).size,list.length);for(const s of list)assert.ok(len(s)<=50,s);}
  assert.equal(new Set(ANIMALS.map(a=>a[0])).size,ANIMALS.length);
  assert.equal(new Set(PROVERBS.map(p=>p[0])).size,PROVERBS.length);
  for(const [a,e,n] of ANIMALS){assert.ok(a&&e&&n);assert.ok(len(n)<=40,n);}
  for(const [s,m] of PROVERBS){assert.ok(s&&m);assert.ok(len(s)+len(m)<=120,s);}
});

test('별자리 경계: 시작일 전날과 시작일', () => {
  const at=(m,d)=>findSignByDate(m,d)[0];
  const expect=[[1,1,'염소자리'],[1,19,'염소자리'],[1,20,'물병자리'],[2,18,'물병자리'],[2,19,'물고기자리'],[3,20,'물고기자리'],[3,21,'양자리'],
    [4,19,'양자리'],[4,20,'황소자리'],[5,20,'황소자리'],[5,21,'쌍둥이자리'],[6,21,'쌍둥이자리'],[6,22,'게자리'],[7,22,'게자리'],[7,23,'사자자리'],
    [8,22,'사자자리'],[8,23,'처녀자리'],[9,22,'처녀자리'],[9,23,'천칭자리'],[10,22,'천칭자리'],[10,23,'전갈자리'],[11,22,'전갈자리'],[11,23,'사수자리'],
    [12,21,'사수자리'],[12,22,'염소자리'],[12,31,'염소자리'],[2,29,'물고기자리']];
  for(const [m,d,name] of expect)assert.equal(at(m,d),name,`${m}/${d}`);
});

test('별자리: 모든 날짜가 별자리 하나에 속하고, 없는 날짜는 null', () => {
  const days=[31,29,31,30,31,30,31,31,30,31,30,31];
  for(let m=1;m<=12;m++)for(let d=1;d<=days[m-1];d++)assert.ok(findSignByDate(m,d),`${m}/${d}`);
  for(const [m,d] of [[2,30],[4,31],[13,1],[0,1],[1,0],[1.5,1]])assert.equal(findSignByDate(m,d),null,`${m}/${d}`);
});

test('별자리 입력 해석: 이름·줄임말·여러 날짜 형식, 오류는 사용법', () => {
  assert.equal(findSignByName('양')[0],'양자리');assert.equal(findSignByName('쌍둥이자리')[0],'쌍둥이자리');assert.equal(findSignByName('없음'),null);
  for(const x of ['3/21','3-21','3.21','3월 21일','3 21'])assert.equal(parseSign(x)[0],'양자리',x);
  assert.throws(()=>parseSign(''),/알려/);assert.throws(()=>parseSign(undefined),/알려/);
  assert.throws(()=>parseSign('abc'),/못 알아/);assert.throws(()=>parseSign('13/1'),/없는 날짜/);assert.throws(()=>parseSign('2/30'),/없는 날짜/);
});

test('별자리 운세: 같은 별자리·날은 같은 결과, 행운 숫자 1~45, 200자 안', () => {
  const t=horoscopeText('양','2026-12-10');
  assert.equal(t,horoscopeText('3/21','2026-12-10'));
  const lucky=Number(t.match(/행운 숫자 (\d+)/)[1]);assert.ok(lucky>=1&&lucky<=45);
  const seen=new Set();for(let d=1;d<=28;d++)seen.add(horoscopeText('양',`2026-11-${String(d).padStart(2,'0')}`));assert.ok(seen.size>3);
  for(const [name] of SIGNS)assert.ok(len(horoscopeText(name,'2026-12-10'))<=CHAT_LIMIT);
});

test('닮은 동물: 같은 이름·날은 같은 동물, 빈 이름은 청취자, 긴 이름은 잘림', () => {
  assert.equal(animalText('바다','d1'),animalText('바다','d1'));
  assert.ok(animalText('','d1').includes('청취자님'));
  assert.ok(animalText('가'.repeat(100),'d1').includes('가'.repeat(ANIMAL_NAME_MAX-1)+'…'));
  const seen=new Set();for(let i=0;i<60;i++)seen.add(animalText('n'+i,'d1').match(/은 (\S+)!/)[1]);assert.ok(seen.size>=6);
  for(let i=0;i<ANIMALS.length*3;i++)assert.ok(len(animalText('x'.repeat(200)+i,'d'+i))<=CHAT_LIMIT);
});

test('오늘의 속담: 같은 날은 같은 속담, 날이 바뀌면 달라질 수 있음, 200자 안', () => {
  assert.equal(proverbText('2026-12-10'),proverbText('2026-12-10'));
  const seen=new Set();for(let d=1;d<=30;d++)seen.add(proverbText(`2026-11-${String(d).padStart(2,'0')}`));assert.ok(seen.size>5);
  for(const t of seen)assert.ok(len(t)<=CHAT_LIMIT);
});

// ───── 실제 채팅 흐름(엔진) ─────
function chat() {
  const store=new Store();let time=Date.parse('2026-12-10T12:00:00+09:00'),seq=0;
  const engine=new Engine(store,{now:()=>time,int:a=>a});store.create('a','A');
  return (message,user='u1',nickname='하늘')=>{time+=21000;return engine.handle('a',{id:'m'+(++seq),user:{id:user,nickname},message,isDj:false}).text||'';};
}

test('!별자리·!닮은동물·!오늘의속담: 채팅에서 답이 나오고 오류는 안내 답변', () => {
  const say=chat();
  assert.match(say('!별자리 양자리'),/양자리 오늘의 운세/);
  assert.match(say('!별자리'),/별자리나 생일/);
  assert.match(say('!별자리 2/30'),/없는 날짜/);
  assert.match(say('!닮은동물'),/하늘님의 오늘의 닮은 동물/);
  assert.match(say('!닮은동물 바다'),/바다님의/);
  assert.match(say('!오늘의속담'),/오늘의 속담/);
  assert.equal(say('!오늘의속담'),say('!오늘의속담','u2','다른사람'));
});
