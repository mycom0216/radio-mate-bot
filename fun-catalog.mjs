// ==============================================================================
// fun-catalog.mjs : "표 하나로 명령 만들기" — 가볍게 즐기기 카탈로그 (140개 이상 명령)
// ==============================================================================
// fun-pack2~8.mjs 는 명령마다 함수를 따로 만들었어요. 이 파일은 같은 종류의 놀이를 "표(데이터)"로 한 번에 정의합니다.
// 명령을 하나 늘리려면 fun-catalog-data-*.mjs 의 배열에 항목 하나만 추가하면 돼요. 코드를 고칠 필요가 없습니다.
//
// ── 항목(entry) 모양 ────────────────────────────────────────────
//   {cmd:'오늘의음료', icon:'🥤', title:'음료', scope:'day', items:['…', '…', …]}
//   cmd   : 채팅에서 쓰는 명령(앞의 ! 는 뺌). 한글 2~8자, 다른 명령과 겹치면 안 돼요(테스트가 확인).
//   icon  : 답변 맨 앞에 붙는 이모지 한 개.
//   title : 답변 문장에 들어가는 이름(8자 이하). 예) "오늘의 음료".
//   scope : 결과가 누구 기준으로 정해지는지.
//           'day'    → 날짜 기준. 방 전체가 같은 날 같은 결과(예: !오늘의음료).
//           'person' → 사람+날짜 기준. 같은 날 같은 사람은 같은 결과, 사람마다 달라요.
//           'name'   → 이름+날짜 기준. 명령 뒤에 이름을 쓰면 그 사람 결과(없으면 나). 예) !오늘의간식 철수
//   items : 문구 목록(8~14개, 서로 달라야 하고 40자 이하, 기분 좋은 표현).
//
// ── 답변 모양 ──────────────────────────────────────────────────
//   day    : "🥤 오늘의 음료: 따뜻한 차 한 잔"
//   person : "🥤 민지님의 오늘의 음료: 따뜻한 차 한 잔"
//   name   : person 과 같지만 이름을 직접 쓸 수 있음
//
// 같은 입력이면 항상 같은 결과가 나오도록 fun-pack2.mjs 의 hashText(문자열 → 고정된 숫자)로 "고정된 무작위"를 만듭니다.
// 저장하는 상태가 없고 채팅·DB를 건드리지 않는 순수 함수라서 테스트하기 쉬워요.
//
// 호출 위치: core.mjs 의 handle() — "같이 놀기 3종" 처리 바로 앞(누구나 쓰는 명령 구역).
// 문구 데이터: fun-catalog-data-a/b/c/d/e/f.mjs (각 파일이 항목 배열을 default 로 내보냄. 지금 146개).
import {hashText,CHAT_LIMIT} from './fun-pack2.mjs';
import dataA from './fun-catalog-data-a.mjs';
import dataB from './fun-catalog-data-b.mjs';
import dataC from './fun-catalog-data-c.mjs';
import dataD from './fun-catalog-data-d.mjs';
import dataE from './fun-catalog-data-e.mjs';   // 배움·취미·몸 돌보기·일·공부 (23개)
import dataF from './fun-catalog-data-f.mjs';   // 마음 나누기·상상 놀이 (19개)

/** 모든 항목(배열). 테스트와 문서 생성이 이 목록을 그대로 읽어요. 새 데이터 파일을 만들면 위에서 불러와 여기에 한 줄만 더하면 됩니다. */
export const CATALOG_ENTRIES=[...dataA,...dataB,...dataC,...dataD,...dataE,...dataF];

/** 명령 이름 → 항목. core.mjs 가 cmd 로 바로 찾을 때 씁니다(Map 이라 빠르고, 중복 이름은 테스트가 막아요). */
export const FUN_CATALOG=new Map(CATALOG_ENTRIES.map(entry=>[entry.cmd,entry]));

/** core.mjs 의 KNOWN_COMMANDS(오타 추천·도움말에 쓰는 "아는 명령" 목록)에 더할 이름들. */
export const CATALOG_COMMANDS=CATALOG_ENTRIES.map(entry=>entry.cmd);

/** 글자(코드포인트) 단위로 자릅니다. 이모지가 중간에서 깨지지 않게 [...text] 를 씁니다. */
const clip=(text,max)=>{const chars=[...String(text)];return chars.length>max?chars.slice(0,max-1).join('')+'…':chars.join('');};
/** 사람이 입력한 한 줄을 안전하게 정리: 제어문자 제거, 연속 공백 하나로, 앞뒤 공백 제거. */
const oneLine=text=>String(text??'').replace(/[\u0000-\u001f\u007f]/gu,' ').replace(/\s+/gu,' ').trim();

/**
 * 항목 하나의 답변 문장을 만듭니다.
 * @param entry  카탈로그 항목
 * @param ctx    {arg: 명령 뒤에 쓴 글, me: 호출한 사람 이름, userId: 호출한 사람 고유 번호, day: 오늘 날짜(숫자 또는 문자열)}
 */
export function catalogText(entry,{arg='',me='',userId='',day=''}={}){
  const who=oneLine(scopeIsName(entry)?(arg||me):me)||'청취자';
  // scope 별로 "무엇으로 고정할지"가 달라요: 날짜만 / 사람 번호+날짜 / 이름+날짜.
  const key=entry.scope==='day'?`cat|${entry.cmd}|${day}`
    :entry.scope==='person'?`cat|${entry.cmd}|${userId}|${day}`
    :`cat|${entry.cmd}|${who}|${day}`;
  const item=entry.items[hashText(key)%entry.items.length];
  const head=entry.scope==='day'?`${entry.icon} 오늘의 ${entry.title}: `:`${entry.icon} ${who}님의 오늘의 ${entry.title}: `;
  return clip(head+item,CHAT_LIMIT);
}

/** scope 가 'name'(이름을 직접 쓸 수 있는 놀이)인지. */
function scopeIsName(entry){return entry.scope==='name';}
