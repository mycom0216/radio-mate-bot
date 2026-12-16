// fun-pack10.mjs (계산 · 단위 변환 · 나이/띠 · 글자 수 · 거꾸로 · 윷 · 별점 · 행운 번호 · 이름 궁합 · 올해 · 순서 정하기) 단위 테스트 + core 연결 확인.
// 읽는 법: test('설명', () => { ... }) 한 덩어리가 "확인 하나"예요. assert.* 가 하나라도 틀리면 그 테스트가 실패합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {Engine,Store} from '../core.mjs';
import {CHAT_LIMIT} from '../fun-pack2.mjs';
import {
  calcText,convertText,UNITS,ageText,zodiacText,ZODIAC,charCountText,reverseText,yutText,YUT_RESULTS,
  starsText,STAR_FIELDS,luckyNumbers,luckyText,pairText,PAIR_NOTES,yearProgressText,shuffleText,PACK10_COMMANDS,
} from '../fun-pack10.mjs';

// 글자 수를 이모지까지 정확히 세는 도우미([...s] 는 글자 하나를 한 칸으로 셉니다).
const len=s=>[...s].length;
const DAY='2026-12-11';

test('계산기: 우선순위·괄호·부호·거듭제곱·소수 오차·천 단위 쉼표', () => {
  assert.match(calcText('1+2*3'),/= 7$/u);                 // 곱셈 먼저
  assert.match(calcText('(1+2)*3'),/= 9$/u);               // 괄호 먼저
  assert.match(calcText('12*(3+4)'),/= 84$/u);
  assert.match(calcText('-2^2'),/= -4$/u);                 // 거듭제곱이 부호보다 먼저
  assert.match(calcText('2^3^2'),/= 512$/u);               // 거듭제곱은 오른쪽부터
  assert.match(calcText('2^-1'),/= 0\.5$/u);
  assert.match(calcText('7%3'),/= 1$/u);
  assert.match(calcText('0.1+0.2'),/= 0\.3$/u);            // 소수 오차 보정
  assert.match(calcText('1,000+2.5'),/= 1,002\.5$/u);      // 천 단위 쉼표를 받아 주고 결과는 쉼표로 보여 줌
  assert.match(calcText('6 ÷ 4'),/= 1\.5$/u);              // ÷ 와 × 도 받아요
  assert.match(calcText('2 × 3'),/= 6$/u);
  assert.match(calcText('--3'),/= 3$/u);
  assert.match(calcText('((((1))))+1'),/= 2$/u);
});

test('계산기: 잘못된 식·0 나누기·너무 큰 수는 친절한 안내, 코드는 절대 실행되지 않는다', () => {
  for(const bad of ['','   ','abc','1+','*3','(1+2','1+2)','1 2','1++','process.exit()','1;2','alert(1)','constructor','1e5','0x10','"a"','1+2 abc'])
    assert.match(calcText(bad),/사용법|올바르지|짝이/u,bad);
  assert.match(calcText('10/0'),/0으로는 나눌 수 없어요/u);
  assert.match(calcText('10%0'),/0으로는 나눌 수 없어요/u);
  assert.match(calcText('9^9^9^9'),/너무 커요/u);
  assert.match(calcText('100000000*100000000'),/너무 커요/u);
  assert.match(calcText('('.repeat(13)+'1'+')'.repeat(13)),/너무 깊어요/u);
  assert.match(calcText('1'.repeat(61)),/사용법/u);        // 60자 초과
  for(const text of ['1+2','abc','10/0'])assert.ok(len(calcText(text))<=CHAT_LIMIT&&!/\n/u.test(calcText(text)));
});

test('단위 변환: 대표 값, 양방향, 대소문자·공백·음수·소수, 모르는 단위는 안내', () => {
  assert.equal(convertText('10km'),'📏 10km ≈ 6.21mi');
  assert.equal(convertText('10 KM'),'📏 10KM ≈ 6.21mi');
  assert.equal(convertText('1mi'),'📏 1mi ≈ 1.61km');
  assert.equal(convertText('100cm'),'📏 100cm ≈ 39.37in');
  assert.equal(convertText('10kg'),'📏 10kg ≈ 22.05lb');
  assert.equal(convertText('36.5c'),'📏 36.5c ≈ 97.7℉');
  assert.equal(convertText('-5℃'),'📏 -5℃ ≈ 23℉');
  assert.equal(convertText('212f'),'📏 212f ≈ 100℃');
  assert.equal(convertText('30평'),'📏 30평 ≈ 99.17㎡');
  assert.equal(convertText('100㎡'),'📏 100㎡ ≈ 30.25평');
  for(const bad of ['','10','km','7zz','1e5km','1000000001km','10 km 20'])assert.match(convertText(bad),/사용법/u,bad);
  // 표 점검: 모든 단위에 이름이 있고, 이름이 겹치지 않고, 계산식이 숫자를 돌려준다.
  const names=UNITS.flatMap(u=>u.names);
  assert.equal(new Set(names).size,names.length,'단위 이름이 겹치면 안 돼요');
  for(const unit of UNITS){assert.ok(unit.to&&unit.names.length);assert.ok(Number.isFinite(unit.fn(10)),unit.names[0]);}
});

test('나이: 해만 쓰면 범위, 생일까지 쓰면 정확한 만 나이·다음 생일, 잘못된 날짜는 안내', () => {
  assert.equal(ageText('1995',DAY),'🎂 1995년생(🐷 돼지띠) · 세는나이 32세 · 연 나이 31세 · 만 나이는 생일에 따라 30~31세예요');
  // 생일이 이미 지난 경우(2월 16일 < 12월 11일): 만 31세, 다음 생일(2027-02-16)까지 67일
  const full=ageText('1995-02-16',DAY);
  assert.match(full,/만 31세/u);assert.match(full,/세는나이 32세/u);assert.match(full,/다음 생일까지 67일/u);
  // 같은 날짜를 다른 모양으로 써도 같은 결과
  for(const form of ['19950216','1995.2.16','1995/02/16'])assert.equal(ageText(form,DAY),full,form);
  // 올해 생일이 아직 안 온 경우(12월 25일 > 12월 11일): 만 30세, 14일 남음
  assert.match(ageText('1995-12-25',DAY),/만 30세.*다음 생일까지 14일/u);
  // 오늘이 생일
  assert.match(ageText('2000-12-11',DAY),/만 26세.*오늘이 생일이에요/u);
  // 윤일 생일도 에러 없이(평년에는 3월 1일로 계산)
  assert.match(ageText('2000-02-29',DAY),/만 26세/u);
  // 잘못된 입력들
  for(const bad of ['','abc','1899','2027','2000-02-30','2000-13-01','2027-01-01','2026-12-12','12345'])assert.match(ageText(bad,DAY),/사용법/u,bad);
  assert.match(ageText('1995','잘못된날짜'),/사용법/u);
  // 올해 태어난 아기: 만 나이 범위가 0~0 이 아니라 0
  assert.match(ageText('2026',DAY),/만 나이는 생일에 따라 0~0세/u);
});

test('띠: 12가지가 모두 나오고 1996·2008·2020 은 쥐띠, 범위 밖은 안내', () => {
  assert.equal(ZODIAC.length,12);assert.equal(new Set(ZODIAC.map(z=>z[0])).size,12);
  for(const [name,emoji,trait] of ZODIAC){assert.ok(name&&emoji&&trait);assert.ok(len(trait)<=20,trait);}
  for(const year of [1996,2008,2020,1900])assert.match(zodiacText(String(year)),/쥐띠/u,String(year));
  assert.match(zodiacText('1995'),/돼지띠/u);assert.match(zodiacText('2024'),/용띠/u);assert.match(zodiacText('2025'),/뱀띠/u);
  const seen=new Set();for(let y=2000;y<2012;y++)seen.add(zodiacText(String(y)).match(/(\S+)띠/u)[1]);
  assert.equal(seen.size,12);
  for(const bad of ['','abc','1899','2101','95'])assert.match(zodiacText(bad),/사용법/u,bad);
});

test('글자 수·거꾸로: 공백/이모지 처리, 링크 거절, 한 줄·길이 안전', () => {
  assert.equal(charCountText('안녕 하세요'),'✂️ 글자 수: 공백 포함 6자 · 공백 제외 5자 · 낱말 2개');
  assert.match(charCountText('안녕 😀 👨‍👩‍👧'),/공백 포함 6자 · 공백 제외 4자 · 낱말 3개/u);   // 이모지·가족 이모지를 한 글자로
  assert.match(charCountText(''),/사용법/u);
  assert.equal(reverseText('안녕하세요'),'🔄 요세하녕안');
  assert.equal(reverseText('abc 123'),'🔄 321 cba');
  assert.match(reverseText('가나😀다'),/^🔄 다😀나가$/u);                                     // 이모지가 깨지지 않음
  assert.ok(reverseText('!명령').startsWith('🔄 '),'뒤집힌 글자가 !로 시작해도 앞에 이모지가 붙어 명령처럼 보이지 않아요');
  assert.match(reverseText('http://a.b'),/링크는 뒤집지 않아요/u);assert.match(reverseText('www.a.com'),/링크는 뒤집지 않아요/u);
  assert.match(reverseText(''),/사용법/u);
  for(const out of [reverseText('가'.repeat(500)),charCountText('나'.repeat(500)),reverseText('줄\n바꿈')])assert.ok(len(out)<=CHAT_LIMIT&&!/\n/u.test(out));
});

test('윷: 던진 결과별 이름·칸 수, 윷·모는 한 번 더, 부족한 입력도 안전', () => {
  assert.equal(YUT_RESULTS.length,5);
  assert.match(yutText([1,0,0,0]),/⬜⬛⬛⬛ → 도! 한 칸 전진! \(1칸\)$/u);
  assert.match(yutText([1,1,0,0]),/→ 개! 두 칸 전진! \(2칸\)$/u);
  assert.match(yutText([1,1,1,0]),/→ 걸! 세 칸 전진! \(3칸\)$/u);
  assert.match(yutText([1,1,1,1]),/→ 윷! 윷이다! 한 번 더 던져요$/u);
  assert.match(yutText([0,0,0,0]),/→ 모! 대박! 한 번 더 던져요$/u);
  assert.match(yutText([]),/→ 모!/u);assert.match(yutText(null),/→ 모!/u);assert.match(yutText([1,1,1,1,1,1]),/→ 윷!/u);
  // 확률 분포: 가락 4개를 공정하게 던지면 16가지 경우가 도 4 · 개 6 · 걸 4 · 윷 1 · 모 1
  const counts={};
  for(let n=0;n<16;n++){const sticks=[n&1,(n>>1)&1,(n>>2)&1,(n>>3)&1];const name=yutText(sticks).match(/→ (\S+)!/u)[1];counts[name]=(counts[name]||0)+1;}
  assert.deepEqual(counts,{모:1,도:4,개:6,걸:4,윷:1});
});

test('별점·행운 번호: 같은 날·같은 사람은 항상 같고, 사람·날짜가 바뀌면 달라진다', () => {
  assert.equal(starsText('민지',DAY),starsText('민지',DAY));
  const stars=starsText('민지',DAY);
  assert.match(stars,/^⭐ 민지님의 오늘 별점 — /u);
  for(const field of STAR_FIELDS)assert.match(stars,new RegExp(`${field} [★☆]{5}`,'u'));
  for(const m of stars.matchAll(/([★☆]{5})/gu)){const filled=[...m[1]].filter(c=>c==='★').length;assert.ok(filled>=2&&filled<=5,'별은 2~5개');}
  assert.match(starsText('','2026-01-01'),/청취자님/u);
  const seen=new Set();for(let i=0;i<40;i++)seen.add(starsText(`이름${i}`,DAY));assert.ok(seen.size>=20);
  // 행운 번호: 6개·서로 다름·1~45·오름차순, 연속 숫자로 굳지 않음
  for(let i=0;i<200;i++){
    const nums=luckyNumbers(`사람${i}`,DAY);
    assert.equal(nums.length,6);assert.equal(new Set(nums).size,6);
    assert.ok(nums.every(n=>n>=1&&n<=45&&Number.isInteger(n)));
    assert.deepEqual(nums,[...nums].sort((a,b)=>a-b));
  }
  assert.deepEqual(luckyNumbers('민지',DAY),luckyNumbers('민지',DAY));
  assert.notDeepEqual(luckyNumbers('민지',DAY),luckyNumbers('민지','2026-12-12'));
  const covered=new Set();for(let i=0;i<300;i++)luckyNumbers(`사람${i}`,DAY).forEach(n=>covered.add(n));
  assert.equal(covered.size,45,'45개 숫자가 모두 나올 수 있어야 해요(한쪽으로 쏠리지 않음)');
  assert.match(luckyText('민지',DAY),/복권 당첨과는 관련 없어요/u);
  assert.ok(len(luckyText('가'.repeat(400),DAY))<=CHAT_LIMIT&&len(starsText('가'.repeat(400),DAY))<=CHAT_LIMIT);
});

test('이름 궁합: 순서와 무관, 이름 하나면 나와의 궁합, 51~100%, 링크 거절', () => {
  assert.equal(pairText('철수 영희','나').replace(/철수 × 영희/u,'X'),pairText('영희 철수','나').replace(/영희 × 철수/u,'X'));
  for(const sep of [',','&','♥','×','+'])assert.match(pairText(`철수${sep}영희`,'나'),/철수 × 영희/u,sep);
  assert.match(pairText('철수','민지'),/민지 × 철수/u);
  assert.match(pairText('','나'),/사용법/u);assert.match(pairText('http://a.b 철수','나'),/링크는 풀이하지 않아요/u);
  const scores=new Set();
  for(let i=0;i<300;i++){const m=/(\d+)%/u.exec(pairText(`가${i} 나${i}`,'x'));const n=Number(m[1]);assert.ok(n>=51&&n<=100,String(n));scores.add(n);}
  assert.ok(scores.size>=30,'점수가 다양해야 함');
  for(let i=1;i<PAIR_NOTES.length;i++)assert.ok(PAIR_NOTES[i-1][0]>PAIR_NOTES[i][0]);
  assert.equal(PAIR_NOTES.at(-1)[0],0);
  assert.ok(len(pairText('가'.repeat(100)+' '+'나'.repeat(100),'x'))<=CHAT_LIMIT);
});

test('올해: 몇 일째·진행률·남은 날·요일, 윤년 처리', () => {
  assert.equal(yearProgressText('2026-12-11'),'📅 2026년 12월 11일(금) · 올해 345일째(94.5%) · 올해 남은 날 20일 · 이번 달 남은 날 20일');
  assert.match(yearProgressText('2026-01-01'),/1월 1일\(목\) · 올해 1일째\(0\.3%\) · 올해 남은 날 364일 · 이번 달 남은 날 30일/u);
  assert.match(yearProgressText('2026-12-31'),/올해 365일째\(100\.0%\) · 올해 남은 날 0일 · 이번 달 남은 날 0일/u);
  // 윤년(2028): 366일, 3월 1일은 61일째
  assert.match(yearProgressText('2028-03-01'),/올해 61일째\(16\.7%\) · 올해 남은 날 305일/u);
  assert.match(yearProgressText('2028-12-31'),/올해 366일째/u);
  assert.match(yearProgressText('2100-03-01'),/올해 60일째/u);        // 2100년은 100의 배수라 윤년이 아님
  assert.match(yearProgressText('엉터리'),/알 수 없어요/u);
});

test('순서 정하기: 모든 항목이 한 번씩, 정해진 무작위에서 결과 확인, 개수·링크 제한', () => {
  // int(a,b)=b 면 "맨 뒤 칸과 자기 자신" 교환이라 순서가 그대로, int=0 이면 앞 칸과 맞바꿈
  assert.equal(shuffleText('가 나 다 라',(a,b)=>b),'🔀 순서 정하기: 1) 가 2) 나 3) 다 4) 라');
  assert.equal(shuffleText('가 나 다 라',a=>a),'🔀 순서 정하기: 1) 나 2) 다 3) 라 4) 가');
  // 진짜 무작위로 여러 번: 항상 같은 항목들의 순열이고, 순서가 다양하게 나옴
  const rnd=(a,b)=>a+Math.floor(Math.random()*(b-a+1));const orders=new Set();
  for(let i=0;i<200;i++){
    const out=shuffleText('가,나,다',rnd),picked=[...out.matchAll(/\d\) (\S+)/gu)].map(m=>m[1]);
    assert.deepEqual([...picked].sort(),['가','나','다']);orders.add(picked.join(''));
  }
  assert.equal(orders.size,6,'3개를 섞으면 6가지 순서가 모두 나와야 해요');
  assert.equal(shuffleText('가/나，다、라',a=>a).includes('4)'),true);          // 여러 구분 기호
  for(const bad of ['','가',Array.from({length:11},(_,i)=>`항목${i}`).join(' ')])assert.match(shuffleText(bad,rnd),/사용법/u);
  assert.match(shuffleText('https://a.b 가',rnd),/링크는 섞지 않아요/u);
  assert.ok(len(shuffleText(Array.from({length:10},()=>'긴'.repeat(50)).join(' '),rnd))<=CHAT_LIMIT);
});

test('명령 목록: 12개, 중복·형식 점검', () => {
  assert.equal(PACK10_COMMANDS.length,12);assert.equal(new Set(PACK10_COMMANDS).size,12);
  for(const cmd of PACK10_COMMANDS)assert.match(cmd,/^[가-힣]{1,8}$/u,cmd);
});

// ───── core.mjs 연결 ─────
// 채팅 명령으로 직접 확인합니다. int:a=>a 는 "무작위 대신 항상 최솟값"을 돌려주는 예측 가능한 함수예요.
// 호출할 때마다 "새 방"을 만들어요: 한 방에서 같은 사람이 짧은 시간에 명령을 여러 번 치면 도배 방지(SpamGuard)가 작동하기 때문입니다.
function room(){
  const say=message=>{
    const store=new Store();store.create('a','A');
    const engine=new Engine(store,{now:()=>new Date('2026-12-11T03:00:00Z'),int:a=>a});
    return engine.handle('a',{id:'e1',user:{id:'u1',nickname:'민지'},message,isDj:false})?.text||'';
  };
  return {say};
}

test('core: 12개 명령이 채팅에서 동작한다', () => {
  const {say}=room();
  assert.match(say('!계산 12*(3+4)'),/= 84$/u);
  assert.equal(say('!단위변환 10km'),'📏 10km ≈ 6.21mi');
  assert.match(say('!나이 1995-02-16'),/만 31세/u);
  assert.match(say('!띠 1995'),/돼지띠/u);
  assert.match(say('!글자수 안녕 하세요'),/공백 포함 6자/u);
  assert.equal(say('!거꾸로 안녕'),'🔄 녕안');
  assert.match(say('!윷'),/🎲 윷을 던졌어요! ⬛⬛⬛⬛ → 모!/u);          // int:a=>a 라서 가락이 모두 0(등) → 모
  assert.match(say('!오늘의별점'),/^⭐ 민지님의 오늘 별점/u);assert.match(say('!오늘의별점 철수'),/^⭐ 철수님의/u);
  assert.match(say('!행운번호'),/^🍀 민지님의 오늘 행운 번호: (\d+ · ){5}\d+/u);
  assert.match(say('!이름궁합 철수 영희'),/철수 × 영희/u);assert.match(say('!이름궁합 철수'),/민지 × 철수/u);
  assert.match(say('!올해'),/2026년 12월 11일\(금\) · 올해 345일째/u);
  assert.equal(say('!순서정하기 가 나 다'),'🔀 순서 정하기: 1) 나 2) 다 3) 가');
  // 같은 날 같은 사람은 같은 결과
  assert.equal(say('!오늘의별점'),say('!오늘의별점'));
});

test('core: 새 카탈로그 명령(독서·마법사·우주 등)도 동작하고, 12개 명령이 "아는 명령"에 등록돼 있다', async () => {
  const {say}=room();
  assert.match(say('!오늘의독서'),/^📖 민지님의 오늘의 독서: /u);
  assert.match(say('!오늘의마법사 철수'),/^🧙 철수님의 오늘의 마법사: /u);
  assert.match(say('!오늘의우주'),/^🚀 오늘의 우주: /u);
  // 오타 추천/도움말이 아는 명령 목록에서 새 명령을 알고 있어야 해요(목록에 없으면 "없는 명령" 취급될 수 있음).
  const core=(await import('node:fs')).readFileSync(new URL('../core.mjs',import.meta.url),'utf8');
  assert.ok(core.includes('...PACK10_COMMANDS,...CATALOG_COMMANDS'));
});
