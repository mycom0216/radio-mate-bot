// ==============================================================================
// cute-tone.mjs : 봇 말투를 "귀엽게" 다듬는 후처리 (!귀염 ... 로 방마다 설정)
// ==============================================================================
// 봇이 채팅에 보내는 문장을 규칙 기반으로 부드럽게 바꿉니다(문장 내용은 바꾸지 않고 말끝·이모티콘만).
//   변환 예)
//     "저장했습니다."   -> "저장했어요~ 🌸"
//     "신청곡입니다."   -> "신청곡이에요~ ✨"   (받침 있으면 "이에요", 없으면 "예요": 가수입니다 -> 가수예요)
//     "좋습니다."       -> "좋아요~"            (ㅏㅑㅗㅘㅛ 모음 뒤 습니다 -> 아요, 그 외 -> 어요. 단 았/었/겠 뒤는 항상 "어요")
//   - URL 이 들어 있으면 손대지 않음(주소가 깨지지 않도록)
//   - 이모티콘이 이미 있으면 새로 붙이지 않음, 이모티콘은 문장 해시로 골라 같은 문장은 항상 같은 이모티콘
//   - 결과가 limit(기본 200자)를 넘으면 마지막 이모티콘을 떼고, 그래도 넘으면 원문 그대로 반환(길이 제한이 최우선)
// level: 약하게(말투만, 이모티콘 없음) / 보통(기본, 이모티콘 1개) / 강하게(이모티콘 2개) / 최강(이모티콘 3개 + "~"를 "~~"로 늘림 + 애교 접두·접미 더 많이)
// 호출 위치: core.mjs 가 응답을 보내기 직전에 cuteText 를, 봇이 먼저 말을 걸 때는 aegyoText 를 적용.
// 귀엽고 사랑스럽고 여성스러운 말투: 봇이 채팅에 보내는 답을 부드럽게 다듬습니다.
// - 딱딱한 끝맺음(합니다·입니다·습니다)을 해요체(해요·이에요·어요)로 바꾸고, 문장 끝 '요.'는 '요~'로 바꿔요.
// - 이모티콘이 하나도 없는 답에는 귀여운 이모티콘을 하나 붙여요. (같은 문장에는 같은 이모티콘)
// - 주소(URL)가 들어 있거나 이미 다듬은 문장은 그대로 두고, 길이 제한(200자)을 넘기지 않아요.
// DJ는 !귀염 끄기 로 끌 수 있어요. (방마다 따로)
import {createHash} from 'node:crypto';
// 단계 이름(설정값).
// !귀염 의 단계 이름 목록. 설정 저장값(roomData.cuteLevel)과 같은 문자열이며, 기본은 '보통' 입니다(outbox.mjs enqueue 에서 cuteLevel 이 없으면 '보통').
export const CUTE_LEVELS=['약하게','보통','강하게','최강'];
// 붙일 이모티콘 후보.
// 붙일 이모티콘 후보. 8개이므로 해시 % 8 로 고릅니다. 주의: aegyoText 의 꼬리 이모티콘 제거 정규식에 같은 8개가 하드코딩되어 있으니 목록을 바꾸면 그 정규식도 같이 고치세요.
export const CUTE_EMOJI=['💕','🌸','✨','🩷','🎀','🐰','🍓','🌷'];
// 이모지/그림문자 포함 여부 검사용.
// 문장에 이미 이모티콘이 있는지 검사합니다(있으면 새로 붙이지 않음).
const PICTO=/\p{Extended_Pictographic}/u;
// 한글 음절의 중성(가운데 모음) 인덱스, 한글이 아니면 -1. (코드-0xAC00)%588/28
// 한글 음절 = 0xAC00 + (초성*21 + 중성)*28 + 종성 이므로, (코드-0xAC00)%588 를 28로 나누면 중성입니다. 한글이 아니면 -1(BRIGHT 에 없으므로 '어요' 쪽으로 갑니다).
const jungOf=ch=>{const c=ch?.codePointAt(0)-0xAC00;return c>=0&&c<=11171?Math.floor(c%588/28):-1;};
// 한글 음절의 종성(받침) 인덱스, 0 이면 받침 없음 / 한글이 아니면 0.
const jongOf=ch=>{const c=ch?.codePointAt(0)-0xAC00;return c>=0&&c<=11171?c%28:0;};
// 밝은 모음(양성 모음) 중성 인덱스: ㅏ(0) ㅑ(2) ㅗ(8) ㅘ(9) ㅛ(12). "-아요" 를 붙이는 기준.
// '습니다' 앞 글자의 모음이 이 집합이면 '아요', 아니면 '어요' (예: 좋습니다->좋아요, 먹습니다->먹어요).
const BRIGHT=new Set([0,2,8,9,12]); // ㅏ ㅑ ㅗ ㅘ ㅛ

// 말투 변환 본체. text 가 비었거나 URL 포함이면 원문 그대로.
// 변환 순서가 중요: 드립니다/바랍니다/합니다/됩니다 같은 특수형을 먼저 바꾸고, 일반 입니다/습니다를 처리, 마지막에 문장 끝 "요."/"다." 와 글 끝 "요"를 "~"로.
// 옵션 {limit, level}.
// level: 약하게(말투만 부드럽게, 이모티콘 없음) · 보통(기본) · 강하게(이모티콘을 더 많이) · 최강(이모티콘 3개, 말끝 "~~", 길이가 넘치면 강하게로 물러남)
// 입력: text(원문), limit(최대 글자 수, 기본 200), level(CUTE_LEVELS 중 하나; 모르는 값은 '보통'과 같게 동작하되 이모티콘 개수는 1개).
// 출력: 변환된 문장. 변환 실패·길이 초과 시에는 항상 원문을 돌려주므로 '아무것도 안 보내는' 경우는 없습니다.
export function cuteText(text,{limit=200,level='보통'}={}){
  // 빈 문장이거나 URL 이 있으면(주소가 깨지면 안 되므로) 변환하지 않고 그대로 돌려줍니다.
  const original=String(text??'');if(!original.trim()||/https?:\/\//iu.test(original))return original;
  // 아래 replace 체인은 위에서 아래로 순서대로 적용됩니다. 특수형(드립/바랍/합/됩)을 먼저 처리해야 뒤의 일반 '입니다/습니다' 규칙에 잘못 걸리지 않습니다.
  // '입니다' 는 앞 글자에 받침이 있으면 '이에요', 없으면 '예요'. '습니다' 는 앞 글자가 았/었/겠이면 항상 '어요', 아니면 밝은 모음 여부로 아요/어요.
  let out=original
    .replace(/드립니다/gu,'드려요').replace(/바랍니다/gu,'바라요')
    .replace(/합니다/gu,'해요').replace(/됩니다/gu,'돼요')
    .replace(/입니다/gu,(m,off,str)=>jongOf(str[off-1])?'이에요':'예요')
    .replace(/습니다/gu,(m,off,str)=>{const prev=str[off-1];return !'았었겠'.includes(prev)&&BRIGHT.has(jungOf(prev))?'아요':'어요';})
    .replace(/요\.(?=\s|$)/gu,'요~')
    .replace(/다\.(?=\s|$)/gu,'다~')
    .replace(/요$/u,'요~');
  // 이모티콘 붙이기: 약하게는 생략, 이미 이모티콘이 있어도 생략. 원문의 해시로 고르므로 같은 문장은 항상 같은 이모티콘입니다(+3, +5 는 서로 다른 이모티콘이 나오게 하는 오프셋).
  if(level!=='약하게'&&!PICTO.test(out)){
    const digest=createHash('sha256').update(original).digest(),emoji=CUTE_EMOJI[digest.readUInt32BE(0)%CUTE_EMOJI.length];
    out=`${out} ${emoji}`;
    if(level==='강하게'||level==='최강')out+=CUTE_EMOJI[(digest.readUInt32BE(0)+3)%CUTE_EMOJI.length];
    if(level==='최강')out+=CUTE_EMOJI[(digest.readUInt32BE(0)+5)%CUTE_EMOJI.length]; // 최강은 세 번째 이모티콘까지
  }
  // 최강: 말끝 "~"를 "~~"로 늘려 더 늘어지는 애교 말투로 (이모티콘 앞의 "~"만, 이미 "~~"인 곳은 그대로)
  if(level==='최강')out=out.replace(/(?<!~)~(?=\s|$|\p{Extended_Pictographic})/gu,'~~');
  // 길이 초과 1차 대응: 마지막 단어(대개 방금 붙인 이모티콘)를 떼어 냅니다. 글자 수는 [...out] 로 코드포인트 기준으로 셉니다(이모지 한 글자 = 1).
  if([...out].length>limit)out=out.replace(/ \S+$/u,'');
  // 최강이 길이 제한에 걸리면 강하게로 물러나서 시도(원문 그대로 보내는 것보다 낫게)
  if([...out].length>limit&&level==='최강')return cuteText(original,{limit,level:'강하게'});
  // 최종 안전장치: 그래도 길이를 넘으면 변환하지 않은 원문을 보냅니다(길이 제한이 말투보다 우선).
  return [...out].length>limit?original:out;
}

// 애교 접두/접미 문구. 문장 해시로 골라 같은 문장은 항상 같은 조합, 문장이 달라지면 조합도 달라짐.
// 봇이 먼저 말을 걸 때마다 붙이는 애교 한마디(앞)와 끝맺음. 문장마다 해시로 골라서 매번 조금씩 달라져요.
// 애교 접두(문장 앞에 붙는 말)와 접미(문장 뒤에 붙는 말) 후보 목록. 각각 해시의 서로 다른 바이트(0~3, 4~7)로 골라 조합이 고르게 섞입니다.
export const AEGYO_PREFIX=['저기저기~ ','있잖아요~ ','히히~ ','잠깐만요~ ','두근두근~ ','헤헷~ ','나 여기 있어요~ ','심심했어요~ '];
export const AEGYO_TAIL=['대답해 주면 너무너무 좋아요 🥰','나랑 놀아줘요~ 🩷','보고 싶었어요 💕','헤헷, 사랑해요 🎀'];
// 봇이 먼저 말 걸 때의 애교 버전: [접두] + 귀염 처리한 본문 + [접미](강하게면 💕💕, 최강이면 💕💕💕 + 앞에 "꺄~ " 추가).
// 길이 제한(limit)에 맞춰 줄여 가며 시도: 전체 -> 꼬리 이모지 제외 -> 접두+본문만 -> 그것도 안 되면 일반 cuteText. 약하게면 접두/접미 없이 cuteText 만.
// 입력/출력은 cuteText 와 같습니다. 호출: outbox.mjs enqueue 에서 event key 가 'chat-opener:' 로 시작할 때만(봇이 먼저 말을 거는 문장).
export function aegyoText(text,{limit=200,level='보통'}={}){
  const original=String(text??'');if(!original.trim())return original;
  if(level==='약하게')return cuteText(original,{limit,level});
  // h: 원문 해시. 앞 4바이트로 접두, 다음 4바이트로 접미를 고릅니다. 본문은 접두 길이만큼 한도를 줄여서 cuteText 로 변환합니다.
  const h=createHash('sha256').update(original).digest(),prefix=AEGYO_PREFIX[h.readUInt32BE(0)%AEGYO_PREFIX.length],tail=AEGYO_TAIL[h.readUInt32BE(4)%AEGYO_TAIL.length];
  // 본문 끝에 cuteText 가 붙인 이모티콘은 제거합니다(애교 접미에 이미 이모티콘이 있어 중복되기 때문). 정규식의 이모티콘 목록은 CUTE_EMOJI 와 같아야 합니다.
  const base=cuteText(original,{limit:limit-[...prefix].length}).replace(/ (?:💕|🌸|✨|🩷|🎀|🐰|🍓|🌷)$/u,'');
  // extra: 강하게/최강에서 접미 뒤에 붙는 추가 하트. lead: 최강에서만 문장 맨 앞에 붙는 '꺄~ '.
  const extra=level==='최강'?'💕💕💕':level==='강하게'?'💕💕':'',lead=level==='최강'?'꺄~ ':'';
  // 길이 한도에 들어가는 첫 후보를 선택합니다(앞쪽일수록 더 화려한 버전): 전체 -> 꺄~ 제외 -> 하트(extra) 제외 -> 접미 제외.
  for(const out of [`${lead}${prefix}${base} ${tail}${extra}`,`${prefix}${base} ${tail}${extra}`,`${prefix}${base} ${tail}`,`${prefix}${base}`])if([...out].length<=limit)return out;
  return cuteText(original,{limit});
}
