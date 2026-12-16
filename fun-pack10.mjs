// ==============================================================================
// fun-pack10.mjs : 계산 · 단위 변환 · 나이/띠 · 글자 수 · 거꾸로 · 윷 · 별점 · 행운 번호 · 이름 궁합 · 올해 · 순서 정하기
// ==============================================================================
// 이 파일이 하는 일
//   채팅창에서 아래 12가지 명령을 쓰면 돌려줄 "한 줄 답변"을 만들어 주는 파일입니다.
//   fun-pack2~9.mjs 와 같은 "순수 함수(pure function)" 모음이에요.
//     · 순수 함수 = 입력만 보고 결과를 만들고, 파일·DB·네트워크를 건드리지 않아요. 그래서 테스트가 쉽고 봇이 재시작돼도 달라지지 않습니다.
//     · 무작위가 필요한 놀이(윷, 순서 정하기)는 함수 안에서 Math.random 을 쓰지 않고,
//       core.mjs 가 "무작위 숫자 뽑기 함수(int)"나 "미리 던진 결과"를 넘겨줍니다. 그래서 테스트에서는 결과를 마음대로 정해 놓고 검사할 수 있어요.
//
// ┌ 명령 ───────────────┬ 하는 일 ─────────────────────────────────────────────────────┬ 결과가 정해지는 기준 ──────┐
// │ !계산 식             │ 사칙연산·나머지(%)·거듭제곱(^)·괄호를 계산                          │ 식(계산 결과는 항상 같음)      │
// │ !단위변환 10km       │ km↔마일, kg↔파운드, cm↔인치, ℃↔℉, 평↔㎡ 등 바꿔 주기               │ 입력(항상 같음)              │
// │ !나이 1995           │ 태어난 해(또는 생일)로 만 나이·세는나이·띠·다음 생일까지 남은 날         │ 입력+오늘 날짜               │
// │ !띠 1995             │ 태어난 해의 띠와 성격 한마디(재미용)                                │ 태어난 해                   │
// │ !글자수 문장         │ 공백 포함/제외 글자 수와 낱말 수 세기                               │ 입력(항상 같음)              │
// │ !거꾸로 문장         │ 글자를 거꾸로 뒤집어 보여 주기                                     │ 입력(항상 같음)              │
// │ !윷                 │ 윷가락 네 개를 던져 도·개·걸·윷·모                                   │ 무작위(core 가 던짐)         │
// │ !오늘의별점 [이름]    │ 연애·재물·건강·일 별점 2~5개(재미용)                                │ 이름+날짜                   │
// │ !행운번호 [이름]      │ 1~45 사이 서로 다른 6개 숫자(재미용, 복권과 무관)                    │ 이름+날짜                   │
// │ !이름궁합 이름 [이름]  │ 두 이름의 궁합 퍼센트(재미용)                                      │ 두 이름(순서와 날짜 무관)      │
// │ !올해               │ 오늘이 올해 몇 일째인지, 진행률, 남은 날                            │ 오늘 날짜                   │
// │ !순서정하기 가 나 다   │ 적은 항목들을 무작위 순서로 섞어 보여 주기                           │ 무작위(core 가 섞음)         │
// └───────────────────┴───────────────────────────────────────────────────────────┴───────────────────────┘
//
// 안전 원칙 (모든 함수 공통)
//   · 사람이 입력한 글자는 그대로 믿지 않고 oneLine() 으로 정리(줄바꿈·제어문자 제거)한 뒤 clip() 으로 잘라서
//     스푼 채팅 한 줄 제한(CHAT_LIMIT=200자)을 넘지 않게 합니다. 아주 긴 입력도 안전해요.
//   · 계산기는 eval/Function 을 "절대" 쓰지 않습니다. 숫자·연산 기호만 직접 읽는 작은 계산 프로그램(재귀 하강 파서)을 따로 만들어서,
//     입력이 코드로 실행될 길이 없습니다. 허용 글자도 숫자와 + - * / % ^ ( ) . 뿐이고 최대 60자예요.
//   · 사람이 쓴 글자를 그대로 되돌려 주는 명령(거꾸로, 순서 정하기, 이름 궁합)은 링크(http·www)가 들어 있으면 거절합니다.
//   · 점수·별점·궁합은 재미용이며 기분 좋은 말만 담아요(의학·금융 조언이나 사람을 평가·비하하는 말은 없음).
//
// 호출 위치: core.mjs 의 handle() — "가볍게 즐기기 8종(fun-pack9)" 처리 바로 뒤(누구나 쓰는 명령 구역).
// 유지보수 팁: 단위를 늘리려면 아래 UNITS 표에, 띠 성격이나 궁합 한마디를 늘리려면 해당 목록에 한 줄만 추가하세요.
//             늘린 뒤 `node --test test/fun-pack10.test.mjs` 가 형식·길이·중복 규칙을 자동으로 검사합니다.

// hashText: 문자열 → 항상 같은 0 이상의 정수("고정된 무작위"의 재료). CHAT_LIMIT: 채팅 한 줄 최대 글자 수(200).
import {hashText,CHAT_LIMIT} from './fun-pack2.mjs';

/**
 * 해시를 한 번 더 "섞어서" 값이 고르게 퍼지게 하는 함수(murmur3 의 마무리 단계 fmix32).
 *  - 왜 필요한가요? fun-pack2 의 hashText 는 글자를 하나씩 곱해 가는 방식이라, 입력의 "맨 끝 글자"만 다르면 결과가 규칙적으로 이어져요.
 *    (예: 끝에 번호 0,1,2… 를 붙여 뽑으면 3·4·5·6·7·8 처럼 연속된 숫자가 나왔어요.)
 *  - 그래서 새 함수들은 hashText 결과에 이 섞기 단계를 한 번 더 거쳐서, 끝 글자 하나만 달라도 전혀 다른 값이 나오게 해요.
 *  - 같은 입력 → 항상 같은 출력이라는 성질은 그대로예요(섞기도 "정해진 계산"이라서요).
 */
const mixHash=text=>{
  let h=hashText(text);
  h^=h>>>16;h=Math.imul(h,0x85ebca6b)>>>0;
  h^=h>>>13;h=Math.imul(h,0xc2b2ae35)>>>0;
  h^=h>>>16;return h>>>0;
};

/** 글자(코드포인트) 단위로 자릅니다. 이모지가 중간에서 깨지지 않게 [...text] 를 쓰고, 넘치면 마지막 칸을 '…' 로 바꿔요. */
const clip=(text,max)=>{const chars=[...String(text)];return chars.length>max?chars.slice(0,max-1).join('')+'…':chars.join('');};
/** 사람이 입력한 한 줄 정리: 제어문자(줄바꿈·탭 등)를 공백으로, 연속 공백을 하나로, 앞뒤 공백 제거. null/undefined 는 빈 문자열. */
const oneLine=text=>String(text??'').replace(/[\u0000-\u001f\u007f]/gu,' ').replace(/\s+/gu,' ').trim();
/** 링크처럼 보이는 글자가 들어 있는지(http:// · https:// · www.). 그대로 되돌려 주는 명령에서 거절하는 데 써요. */
const hasLink=text=>/https?:|www\./iu.test(text);

// ─────────────────────────────────────────────
// 1) 계산기 (!계산 식)
// ─────────────────────────────────────────────

/** 계산 도중의 "사용자에게 보여 줄 오류 문구"를 담는 전용 오류. 이 종류의 오류만 친절한 안내로 바꿔 보여 주고, 나머지는 그대로 던져요. */
class CalcError extends Error{}

/**
 * 식(문자열)을 읽어서 숫자 하나로 계산하는 "재귀 하강 파서".
 *  - 우선순위(낮음 → 높음): 덧셈·뺄셈  <  곱셈·나눗셈·나머지  <  앞의 부호(-, +)  <  거듭제곱(^)  <  괄호·숫자
 *    예) 1+2*3 = 7 (곱셈 먼저), -2^2 = -4 (거듭제곱이 부호보다 먼저), 2^3^2 = 2^(3^2) = 512 (거듭제곱은 오른쪽부터)
 *  - 함수 하나가 한 단계를 맡고, 더 높은 우선순위 단계 함수를 불러서 이어 붙이는 방식이에요(add → term → unary → power → atom).
 *  - 괄호 안은 다시 add() 부터 시작하므로 "괄호 안 먼저" 가 자연스럽게 됩니다. 괄호 깊이는 12단계로 제한해요.
 *  - 0으로 나누기·나머지, 너무 큰 수(무한대)는 CalcError 로 알려 줍니다.
 */
function evaluate(src){
  let pos=0,depth=0;                                           // pos: 지금 읽는 위치, depth: 괄호 깊이
  const skip=()=>{while(src[pos]===' ')pos++;};                // 공백 건너뛰기
  const need=value=>{if(!Number.isFinite(value))throw new CalcError('결과가 너무 커요');return value;};   // 무한대·NaN 막기
  const number=()=>{                                           // 숫자 읽기: 12, 3.5, .5
    skip();
    const hit=/^(?:\d+(?:\.\d+)?|\.\d+)/u.exec(src.slice(pos));
    if(!hit)throw new CalcError('식이 올바르지 않아요');
    pos+=hit[0].length;return Number(hit[0]);
  };
  const atom=()=>{                                             // 괄호 또는 숫자
    skip();
    if(src[pos]==='('){
      if(++depth>12)throw new CalcError('괄호가 너무 깊어요');
      pos++;const value=add();skip();
      if(src[pos]!==')')throw new CalcError('괄호가 짝이 맞지 않아요');
      pos++;depth--;return value;
    }
    return number();
  };
  const power=()=>{                                            // 거듭제곱: 오른쪽 결합(2^3^2 → 2^(3^2))
    const base=atom();skip();
    if(src[pos]==='^'){pos++;return need(base**unary());}
    return base;
  };
  const unary=()=>{                                            // 앞의 부호: -3, +3, --3
    skip();
    if(src[pos]==='-'){pos++;return -unary();}
    if(src[pos]==='+'){pos++;return unary();}
    return power();
  };
  const term=()=>{                                             // 곱셈·나눗셈·나머지
    let value=unary();
    for(;;){
      skip();const op=src[pos];
      if(op!=='*'&&op!=='/'&&op!=='%')return value;
      pos++;const right=unary();
      if((op==='/'||op==='%')&&right===0)throw new CalcError('0으로는 나눌 수 없어요');
      value=need(op==='*'?value*right:op==='/'?value/right:value%right);
    }
  };
  const add=()=>{                                              // 덧셈·뺄셈
    let value=term();
    for(;;){
      skip();const op=src[pos];
      if(op!=='+'&&op!=='-')return value;
      pos++;const right=term();
      value=need(op==='+'?value+right:value-right);
    }
  };
  const result=add();skip();
  if(pos<src.length)throw new CalcError('식이 올바르지 않아요');   // 다 읽었는데 글자가 남았다면 잘못된 식
  return result;
}

/** 계산 사용법 안내(식이 비었거나 허용되지 않는 글자가 있을 때). */
const CALC_USAGE='사용법: !계산 12*(3+4) (더하기 + 빼기 - 곱하기 * 나누기 / 나머지 % 거듭제곱 ^ 괄호 사용 가능)';

/**
 * !계산 : 식 → "🧮 식 = 결과" 한 줄.
 *  - ×, ÷ 는 *, / 로 바꾸고, 1,000 처럼 천 단위 쉼표는 지워서 사람이 쓰던 모양 그대로 받아 줘요.
 *  - 소수점 오차(0.1+0.2=0.30000000000000004)는 소수 10자리에서 반올림해 0.3 으로 보여 줍니다.
 *  - 결과가 ±1,000조(1e15) 이상이면 "너무 커요" 로 막아요(채팅에 긴 숫자가 쏟아지는 것 방지).
 */
export function calcText(arg){
  const expr=oneLine(arg).replace(/×/gu,'*').replace(/÷/gu,'/').replace(/(?<=\d),(?=\d{3})/gu,'');
  if(!expr||expr.length>60||!/^[\d+\-*/%^().\s]+$/u.test(expr))return CALC_USAGE;
  try{
    const value=evaluate(expr);
    if(Math.abs(value)>=1e15)return '🧮 결과가 너무 커요(±1,000조 미만만 계산해요)';
    const shown=Number(value.toFixed(10)).toLocaleString('ko-KR',{maximumFractionDigits:10});
    return clip(`🧮 ${expr} = ${shown}`,CHAT_LIMIT);
  }catch(error){
    if(error instanceof CalcError)return `🧮 ${error.message}. ${CALC_USAGE}`;
    throw error;
  }
}

// ─────────────────────────────────────────────
// 2) 단위 변환 (!단위변환 10km)
// ─────────────────────────────────────────────

/**
 * 단위 표. 한 줄 = "이 이름들로 쓴 단위 → 짝꿍 단위로 바꾸는 방법".
 *  - names : 사람이 쓸 수 있는 이름들(소문자로 비교하므로 KM·Km 도 됩니다).
 *  - to    : 결과에 붙일 짝꿍 단위 이름.
 *  - fn    : 숫자를 짝꿍 단위 값으로 바꾸는 계산식.
 *  - 양방향이 되도록 짝꿍을 서로 한 줄씩 적어 둡니다(km→마일, 마일→km).
 */
export const UNITS=[
  {names:['km','킬로','킬로미터'],to:'mi',fn:v=>v*0.621371},{names:['mi','마일'],to:'km',fn:v=>v*1.609344},
  {names:['m','미터'],to:'ft',fn:v=>v*3.28084},{names:['ft','피트'],to:'m',fn:v=>v*0.3048},
  {names:['cm','센티','센티미터'],to:'in',fn:v=>v*0.393701},{names:['in','inch','인치'],to:'cm',fn:v=>v*2.54},
  {names:['kg','킬로그램'],to:'lb',fn:v=>v*2.204623},{names:['lb','lbs','파운드'],to:'kg',fn:v=>v*0.453592},
  {names:['g','그램'],to:'oz',fn:v=>v*0.035274},{names:['oz','온스'],to:'g',fn:v=>v*28.3495},
  {names:['c','℃','°c','섭씨'],to:'℉',fn:v=>v*9/5+32},{names:['f','℉','°f','화씨'],to:'℃',fn:v=>(v-32)*5/9},
  {names:['평'],to:'㎡',fn:v=>v*3.305785},{names:['㎡','m2','제곱미터'],to:'평',fn:v=>v*0.3025},
];
/** 이름 → 단위 항목을 바로 찾기 위한 Map(처음 한 번 만들어 둠). */
const UNIT_BY_NAME=new Map(UNITS.flatMap(unit=>unit.names.map(name=>[name,unit])));
/** 단위 변환 사용법 안내. */
const UNIT_USAGE='사용법: !단위변환 10km (km↔마일 · m↔피트 · cm↔인치 · kg↔파운드 · g↔온스 · ℃↔℉ · 평↔㎡)';

/** 숫자를 "소수 둘째 자리까지, 끝의 0은 없이" 보기 좋게(예: 6.2137 → 6.21, 3 → 3). */
const pretty=value=>Number(value.toFixed(2)).toLocaleString('ko-KR',{maximumFractionDigits:2});

/**
 * !단위변환 : "숫자+단위" → "📏 10km ≈ 6.21mi".
 *  - 숫자와 단위 사이 공백은 있어도 없어도 되고, 음수(-5℃)와 소수(36.5c)도 받아요.
 *  - 목록에 없는 단위이거나 숫자가 너무 크면(10억 초과) 사용법을 알려 줍니다.
 */
export function convertText(arg){
  const hit=/^(-?\d+(?:\.\d+)?)\s*([A-Za-z가-힣℃℉㎡°\d]+)$/u.exec(oneLine(arg));
  if(!hit)return UNIT_USAGE;
  const value=Number(hit[1]),typed=hit[2],unit=UNIT_BY_NAME.get(typed.toLowerCase());
  if(!unit||Math.abs(value)>1e9)return UNIT_USAGE;
  return clip(`📏 ${pretty(value)}${typed} ≈ ${pretty(unit.fn(value))}${unit.to}`,CHAT_LIMIT);
}

// ─────────────────────────────────────────────
// 3) 나이 · 띠 (!나이 1995 / !띠 1995)
// ─────────────────────────────────────────────

/** 십이지 띠 이름과 이모지. 순서가 중요해요: (태어난 해 − 4) % 12 가 0이면 쥐띠(예: 1996, 2008, 2020년생). */
export const ZODIAC=[
  ['쥐','🐭','영리하고 눈치가 빠른'],['소','🐮','묵묵히 끝까지 해내는'],['호랑이','🐯','용기 있고 당당한'],
  ['토끼','🐰','다정하고 섬세한'],['용','🐲','큰 꿈을 품은'],['뱀','🐍','신중하고 지혜로운'],
  ['말','🐴','자유롭고 활기찬'],['양','🐑','온화하고 따뜻한'],['원숭이','🐵','재치 넘치고 호기심 많은'],
  ['닭','🐔','성실하고 꼼꼼한'],['개','🐶','의리 있고 믿음직한'],['돼지','🐷','복스럽고 마음 넉넉한'],
];
/** 태어난 해 → 띠 항목. 연도를 12로 나눈 나머지로 고릅니다((year-4)+120 은 아주 이른 해에도 음수가 되지 않게 하려는 안전장치). */
const zodiacOf=year=>ZODIAC[((year-4)%12+12)%12];

/**
 * "YYYY-MM-DD" 형태의 오늘 날짜 문자열을 숫자 3개로 쪼갭니다. core 의 dates(now).day 가 이 모양이에요.
 *  - 모양이 다르면 null 을 돌려줘서 호출한 쪽이 안전하게 처리합니다.
 */
function parseDay(day){
  const hit=/^(\d{4})-(\d{2})-(\d{2})$/u.exec(String(day));
  return hit?{year:Number(hit[1]),month:Number(hit[2]),date:Number(hit[3])}:null;
}

/** 나이 사용법 안내. */
const AGE_USAGE='사용법: !나이 1995 또는 !나이 1995-02-16 (태어난 해 또는 생일을 써 주세요)';

/**
 * !나이 : 태어난 해(1995) 또는 생일(1995-02-16 · 19950216 · 1995.2.16)로 나이를 알려 줘요.
 *  - 해만 쓰면: 세는나이(= 올해 − 태어난 해 + 1)와 연 나이(= 올해 − 태어난 해), 만 나이가 있을 수 있는 범위를 알려 줘요.
 *    (만 나이는 생일이 지났는지에 따라 달라서 해만으로는 한 숫자로 정할 수 없어요.)
 *  - 생일까지 쓰면: 정확한 만 나이와 다음 생일까지 남은 날수를 알려 줘요.
 *  - day 는 오늘 날짜("YYYY-MM-DD"). 1900년 이전이거나 미래의 날짜는 사용법을 안내해요.
 */
export function ageText(arg,day){
  const today=parseDay(day);
  const text=oneLine(arg);
  if(!today||!text)return AGE_USAGE;
  // 입력 모양 3가지를 차례로 시도: 구분 기호 있는 생일 → 8자리 숫자 생일 → 4자리 연도.
  const full=/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/u.exec(text)||/^(\d{4})(\d{2})(\d{2})$/u.exec(text);
  const only=/^(\d{4})$/u.exec(text);
  const year=Number((full||only||[])[1]);
  if(!(full||only)||year<1900||year>today.year)return AGE_USAGE;
  const [name,emoji]=zodiacOf(year);
  const korean=today.year-year+1,yearAge=today.year-year;
  if(only)return clip(`🎂 ${year}년생(${emoji} ${name}띠) · 세는나이 ${korean}세 · 연 나이 ${yearAge}세 · 만 나이는 생일에 따라 ${Math.max(0,yearAge-1)}~${yearAge}세예요`,CHAT_LIMIT);
  const month=Number(full[2]),date=Number(full[3]);
  // 실제로 있는 날짜인지 확인: 2월 30일처럼 없는 날짜는 JS 가 다음 달로 넘겨 버리므로 되돌려서 비교해요.
  const born=new Date(Date.UTC(year,month-1,date));
  if(born.getUTCMonth()!==month-1||born.getUTCDate()!==date)return AGE_USAGE;
  const todayUtc=Date.UTC(today.year,today.month-1,today.date);
  if(born.getTime()>todayUtc)return AGE_USAGE;                                   // 미래 생일은 거절
  // 만 나이 = 올해 − 태어난 해, 단 올해 생일이 아직 안 지났으면 1살 덜.
  const passed=today.month>month||(today.month===month&&today.date>=date);
  const manAge=yearAge-(passed?0:1);
  // 다음 생일: 올해 생일이 오늘보다 앞서면 내년 생일. (2월 29일생은 평년에는 3월 1일로 계산됩니다.)
  let next=Date.UTC(today.year,month-1,date);if(next<todayUtc)next=Date.UTC(today.year+1,month-1,date);
  const left=Math.round((next-todayUtc)/86400000);
  const birthday=left===0?'오늘이 생일이에요! 🎉':`다음 생일까지 ${left}일`;
  return clip(`🎂 ${year}-${String(month).padStart(2,'0')}-${String(date).padStart(2,'0')}생 · 만 ${manAge}세 · 세는나이 ${korean}세 · ${emoji} ${name}띠 · ${birthday}`,CHAT_LIMIT);
}

/**
 * !띠 : 태어난 해(4자리)로 띠와 성격 한마디. 재미용입니다.
 *  - 음력 설·입춘 기준이 아니라 "해(年)" 기준으로만 계산해서, 1~2월 초 출생은 실제 띠와 다를 수 있다고 밝혀요.
 */
export function zodiacText(arg){
  const hit=/^(\d{4})$/u.exec(oneLine(arg));
  const year=hit?Number(hit[1]):0;
  if(year<1900||year>2100)return '사용법: !띠 1995 (태어난 해 4자리를 써 주세요)';
  const [name,emoji,trait]=zodiacOf(year);
  return clip(`${emoji} ${year}년생은 ${name}띠! ${trait} 사람이래요 (재미로 보는 풀이, 해 기준으로 계산해요)`,CHAT_LIMIT);
}

// ─────────────────────────────────────────────
// 4) 글자 수 세기 · 거꾸로 (!글자수 문장 / !거꾸로 문장)
// ─────────────────────────────────────────────

/**
 * 글자를 "사람이 보는 한 글자" 단위로 나눕니다.
 *  - Intl.Segmenter 는 이모지·결합 문자(👨‍👩‍👧 같은 가족 이모지, 받침 결합 한글 등)를 한 글자로 묶어서 세어 줘요.
 *  - 만약 이 기능이 없는 환경이면 [...text](코드포인트 단위)로 대신합니다.
 */
const graphemes=text=>typeof Intl?.Segmenter==='function'
  ?[...new Intl.Segmenter('ko',{granularity:'grapheme'}).segment(text)].map(part=>part.segment)
  :[...text];

/** !글자수 : 공백 포함/제외 글자 수와 낱말 수. 최대 500자까지만 세요(그 이상은 안내). */
export function charCountText(arg){
  const text=oneLine(arg);
  if(!text)return '사용법: !글자수 세어 볼 문장 (공백 포함/제외 글자 수와 낱말 수를 알려 줘요)';
  const all=graphemes(text),withoutSpace=all.filter(ch=>!/^\s$/u.test(ch));
  const words=text.split(' ').filter(Boolean).length;
  return clip(`✂️ 글자 수: 공백 포함 ${all.length}자 · 공백 제외 ${withoutSpace.length}자 · 낱말 ${words}개`,CHAT_LIMIT);
}

/**
 * !거꾸로 : 글자를 뒤집어서 보여 줘요(80자까지, 링크가 있으면 거절).
 *  - 맨 앞에 🔄 이모지를 붙여서, 뒤집힌 글자가 "!" 로 시작해 다른 명령처럼 보이는 일을 막아요.
 */
export function reverseText(arg){
  const text=oneLine(arg);
  if(!text)return '사용법: !거꾸로 뒤집을 문장 (글자를 거꾸로 보여 줘요)';
  if(hasLink(text))return '🔄 링크는 뒤집지 않아요. 다른 글자를 써 주세요';
  return clip(`🔄 ${graphemes(clip(text,80)).reverse().join('')}`,CHAT_LIMIT);
}

// ─────────────────────────────────────────────
// 5) 윷 던지기 (!윷)
// ─────────────────────────────────────────────

/**
 * 윷 결과표. 인덱스 = "배(평평한 면)가 위로 나온 가락 수".
 *  - 0개 = 모(5칸), 1개 = 도(1칸), 2개 = 개(2칸), 3개 = 걸(3칸), 4개 = 윷(4칸). 윷·모는 한 번 더 던질 수 있어요.
 *  - [이름, 칸 수, 한 번 더?, 한마디]
 */
export const YUT_RESULTS=[
  ['모',5,true,'대박! 한 번 더 던져요'],['도',1,false,'한 칸 전진!'],['개',2,false,'두 칸 전진!'],
  ['걸',3,false,'세 칸 전진!'],['윷',4,true,'윷이다! 한 번 더 던져요'],
];

/**
 * !윷 : 윷가락 네 개를 던진 결과를 만들어요.
 *  - sticks : 가락 네 개의 결과 배열(각각 1=배가 위, 0=등이 위). core.mjs 가 무작위로 뽑아 넘겨 줍니다.
 *    (이 함수가 직접 무작위를 만들지 않아서, 테스트에서는 [1,1,0,0] 처럼 원하는 결과를 넣어 확인할 수 있어요.)
 *  - 확률: 가락마다 반반이라 도 25% · 개 37.5% · 걸 25% · 윷 6.25% · 모 6.25% 로 진짜 윷놀이와 같은 분포예요.
 */
export function yutText(sticks){
  const list=(Array.isArray(sticks)?sticks:[]).slice(0,4).map(v=>v?1:0);
  while(list.length<4)list.push(0);                                   // 모자라면 등으로 채움(안전장치)
  const up=list.reduce((sum,v)=>sum+v,0);
  const [name,steps,again,note]=YUT_RESULTS[up];
  const view=list.map(v=>v?'⬜':'⬛').join('');                         // ⬜ = 배(평평한 면), ⬛ = 등
  return clip(`🎲 윷을 던졌어요! ${view} → ${name}! ${note}${again?'':` (${steps}칸)`}`,CHAT_LIMIT);
}

// ─────────────────────────────────────────────
// 6) 오늘의 별점 · 행운 번호 (이름+날짜)
// ─────────────────────────────────────────────

/** 별점 분야. 순서대로 한 줄에 나와요. */
export const STAR_FIELDS=['연애','재물','건강','일'];

/**
 * !오늘의별점 : 분야마다 별 2~5개를 이름+날짜로 정해요(같은 사람·같은 날은 항상 같음).
 *  - 분야마다 해시 재료에 분야 이름을 넣어서 네 분야가 서로 다르게 나옵니다.
 *  - ★(채움) + ☆(빈 별)을 합쳐 항상 5칸으로 보여 줘요.
 */
export function starsText(name,day){
  const who=clip(oneLine(name)||'청취자',20);
  const row=STAR_FIELDS.map(field=>{
    const n=2+mixHash(`stars|${who}|${day}|${field}`)%4;                  // 2~5개(가장 낮아도 별 2개라 기분 좋은 쪽으로)
    return `${field} ${'★'.repeat(n)}${'☆'.repeat(5-n)}`;
  }).join(' · ');
  return clip(`⭐ ${who}님의 오늘 별점 — ${row} (재미로 보는 별점이에요)`,CHAT_LIMIT);
}

/**
 * 이름+날짜로 1~45 사이 서로 다른 숫자 6개를 고릅니다(작은 수부터 정렬).
 *  - i 를 0,1,2… 늘려 가며 해시로 숫자를 뽑고, 이미 뽑은 숫자면 건너뛰어 중복을 없애요.
 *  - 해시가 우연히 같은 값만 계속 내더라도 끝나도록 반복을 200번으로 막아 둡니다(실제로는 몇 번 안에 끝나요).
 */
export function luckyNumbers(name,day){
  const who=clip(oneLine(name)||'청취자',20),picked=new Set();
  for(let i=0;picked.size<6&&i<200;i++)picked.add(1+mixHash(`lucky|${who}|${day}|${i}`)%45);
  return [...picked].sort((a,b)=>a-b);
}

/** !행운번호 : 오늘의 행운 번호 6개. 재미용이며 복권 당첨과 아무 관련이 없다고 분명히 밝혀요. */
export function luckyText(name,day){
  const who=clip(oneLine(name)||'청취자',20);
  return clip(`🍀 ${who}님의 오늘 행운 번호: ${luckyNumbers(name,day).join(' · ')} (재미용이에요, 복권 당첨과는 관련 없어요)`,CHAT_LIMIT);
}

// ─────────────────────────────────────────────
// 7) 이름 궁합 (!이름궁합 철수 영희)
// ─────────────────────────────────────────────

/** 궁합 점수 구간별 한마디. [최소 점수, 문구] — 큰 점수부터 적어야 해요(위에서부터 처음 맞는 구간을 고름). 마지막은 0점부터. */
export const PAIR_NOTES=[
  [95,'운명 같은 짝꿍이에요!'],[85,'함께하면 웃음이 끊이지 않아요'],[75,'서로를 편하게 해 주는 사이예요'],
  [65,'알아 갈수록 더 잘 맞아요'],[0,'천천히 맞춰 가면 더 좋아져요'],
];

/**
 * !이름궁합 : 이름 두 개의 궁합 퍼센트(51~100%)를 만들어요.
 *  - 이름은 공백·쉼표·&·♥·×·+ 로 나눠요. 이름이 하나만 있으면 "나(me)"와 그 이름의 궁합이에요.
 *  - 두 이름을 가나다순으로 정렬한 뒤 해시를 만들어서 "철수 영희" 와 "영희 철수" 가 같은 결과가 나오고, 날짜와도 무관해요.
 *  - 가장 낮아도 51% 라서 기분이 상하지 않게 했어요.
 */
export function pairText(arg,me){
  const text=oneLine(arg);
  if(hasLink(text))return '💞 링크는 풀이하지 않아요. 이름만 써 주세요';
  const names=text.split(/[\s,&♥❤×+]+/u).filter(Boolean).map(n=>clip(n,12));
  const list=names.length>=2?names.slice(0,2):names.length===1?[clip(oneLine(me)||'청취자',12),names[0]]:[];
  if(list.length<2)return '사용법: !이름궁합 철수 영희 (이름 하나만 쓰면 나와의 궁합이에요)';
  const [a,b]=[...list].sort();
  const score=51+mixHash(`pair|${a}|${b}`)%50;
  const note=(PAIR_NOTES.find(([min])=>score>=min)||PAIR_NOTES.at(-1))[1];
  return clip(`💞 ${list[0]} × ${list[1]} 이름 궁합은 ${score}%! ${note} (재미로 보는 풀이예요)`,CHAT_LIMIT);
}

// ─────────────────────────────────────────────
// 8) 올해 진행률 (!올해)
// ─────────────────────────────────────────────

/** 요일 이름. JS 의 getUTCDay() 는 일요일이 0 입니다. */
const WEEKDAYS=['일','월','화','수','목','금','토'];

/**
 * !올해 : 오늘이 올해 몇 일째인지, 진행률(%), 올해·이번 달 남은 날수를 알려 줘요.
 *  - 날짜 계산은 모두 UTC 로 해서 서버의 시간대(한국/외국)에 따라 하루가 어긋나는 일이 없어요.
 *  - 윤년(2월이 29일까지 있는 해)이면 올해 총 일수를 366으로 계산합니다: 4의 배수이면서 100의 배수가 아니거나, 400의 배수.
 */
export function yearProgressText(day){
  const today=parseDay(day);
  if(!today)return '📅 오늘 날짜를 알 수 없어요';
  const {year,month,date}=today;
  const leap=(year%4===0&&year%100!==0)||year%400===0,total=leap?366:365;
  const nth=Math.round((Date.UTC(year,month-1,date)-Date.UTC(year,0,1))/86400000)+1;     // 1월 1일 = 1일째
  const percent=(nth/total*100).toFixed(1);
  const monthDays=new Date(Date.UTC(year,month,0)).getUTCDate();                          // 다음 달 0일 = 이번 달 마지막 날
  const weekday=WEEKDAYS[new Date(Date.UTC(year,month-1,date)).getUTCDay()];
  return clip(`📅 ${year}년 ${month}월 ${date}일(${weekday}) · 올해 ${nth}일째(${percent}%) · 올해 남은 날 ${total-nth}일 · 이번 달 남은 날 ${monthDays-date}일`,CHAT_LIMIT);
}

// ─────────────────────────────────────────────
// 9) 순서 정하기 (!순서정하기 가 나 다)
// ─────────────────────────────────────────────

/**
 * !순서정하기 : 적은 항목 2~10개를 무작위 순서로 섞어서 "1) … 2) …" 로 보여 줘요(발표 순서, 청소 당번 등).
 *  - 항목은 공백·쉼표·/ 로 나누고, 항목 하나는 12자까지만 보여 줘요.
 *  - 섞는 방법은 "피셔–예이츠 셔플": 맨 뒤 칸부터 앞쪽 아무 칸(자기 자신 포함)과 자리를 바꿔요. 모든 순서가 같은 확률로 나오는 정석 방법이에요.
 *  - int(a,b) : a 이상 b 이하의 정수를 무작위로 돌려주는 함수(core.mjs 의 this.int). 테스트에서는 예측 가능한 함수를 넣어요.
 */
export function shuffleText(arg,int){
  const text=oneLine(arg);
  if(hasLink(text))return '🔀 링크는 섞지 않아요. 이름이나 짧은 말만 써 주세요';
  const items=text.split(/[\s,，、/]+/u).filter(Boolean).map(item=>clip(item,12));
  if(items.length<2||items.length>10)return '사용법: !순서정하기 철수 영희 민지 (2~10개를 공백이나 쉼표로 나눠 써 주세요)';
  for(let i=items.length-1;i>0;i--){
    const j=int(0,i);
    [items[i],items[j]]=[items[j],items[i]];
  }
  return clip(`🔀 순서 정하기: ${items.map((item,i)=>`${i+1}) ${item}`).join(' ')}`,CHAT_LIMIT);
}

/** core.mjs 의 KNOWN_COMMANDS(오타 추천·도움말에 쓰는 "아는 명령" 목록)에 더할 이름들. */
export const PACK10_COMMANDS=['계산','단위변환','나이','띠','글자수','거꾸로','윷','오늘의별점','행운번호','이름궁합','올해','순서정하기'];
