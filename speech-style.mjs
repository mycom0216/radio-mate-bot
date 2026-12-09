// speech-style.mjs : 봇의 "말씨" — 존댓말 / 반말 / 반항 / 섞기 (!말씨 로 방마다 설정, DJ 전용)
// ==============================================================================
// 봇이 채팅에 보내는 문장의 말끝을 규칙으로 바꿉니다. 문장의 "내용"은 그대로 두고 말끝과 약간의 추임새만 바꿉니다.
//
//   존댓말(기본) : 바꾸지 않음 (귀여운 말투 !귀염 이 만든 해요체 그대로)
//   반말         : "저장했어요~ 🌸" -> "저장했어~ 🌸",  "신청곡이에요" -> "신청곡이야",  "하세요" -> "해",  "저는" -> "나는"
//   반항         : 반말 + 퉁명스러운(살짝 삐친) 추임새.  "흥, 저장했어. 이 정도는 껌이거든?"  — 욕설·비하는 쓰지 않는 "귀여운 반항"입니다.
//   섞기         : 문장마다 "존댓말하다가 가끔 반말이 튀어나오게". 문장 해시로 정해서 같은 문장은 항상 같은 결과(약 35%가 반말).
//   친해지기     : 처음엔 존댓말, 시간이 지날수록 점점 반말이 늘어남(60분에 걸쳐 0% → 70%). "친해지면 말을 놓는" 느낌. 고른 시각(speechSince)부터 셉니다.
//
// 적용 위치: outbox.mjs 가 귀여운 말투(cute-tone.mjs)를 입힌 "다음에" styleText() 를 한 번 더 부릅니다.
//   그래서 !귀염 이 만든 "해요~ 🌸" 도, 귀염을 끈 "합니다." 도 모두 처리합니다. 이모티콘·"~"는 그대로 남습니다.
// 안전장치: 주소(URL)가 든 문장은 손대지 않고, 길이 제한(200자)을 넘기게 되면 추임새를 빼고, 그래도 넘으면 원문을 돌려줍니다.
// 한계: 규칙 기반이라 모든 한국어 문장을 완벽히 바꾸지는 못합니다(예: "필요"처럼 요로 끝나는 낱말은 예외 목록으로 보호).
import {createHash} from 'node:crypto';

/** 말씨 이름(설정값). 첫째가 기본(존댓말). */
export const STYLES=['존댓말','반말','반항','섞기','친해지기'];

/** 섞기에서 반말로 튀어나올 확률(%). */
export const MIX_PERCENT=35;

/** 친해지기: 이 시간(분)에 걸쳐 반말 확률이 0%에서 최대치까지 올라갑니다. 최대치는 100%가 아니라서 끝까지 가끔은 존댓말이 섞여 "아직 예의는 남아 있는" 느낌이 납니다. */
export const WARM_RAMP_MIN=60;
export const WARM_MAX_PERCENT=70;

/** 친해지기에서 지금 반말이 나올 확률(%). since(시작 시각 ms)가 없으면 0. */
export function warmPercent(now,since){
  if(!since)return 0;
  const minutes=Math.max(0,now-since)/60000;
  return Math.min(WARM_MAX_PERCENT,Math.floor(minutes/WARM_RAMP_MIN*WARM_MAX_PERCENT));
}

/** 반항 추임새: 문장 앞에 붙이는 말 / 뒤에 붙이는 말. 문장 해시로 고르므로 같은 문장은 항상 같은 조합입니다. */
export const REBEL_PREFIX=['흥, ','쳇, ','아 진짜, ','…뭐, ','하여튼, '];
// 어떤 문장 뒤에 붙어도 어색하지 않게 "내용과 상관없는" 짧은 삐침만 씁니다.
export const REBEL_SUFFIX=[' 흥.',' 칫.',' 뭐, 별거 아니거든.',' 알았어, 알았다고.',' 두 번은 말 안 해.'];

// 한글 음절의 중성/종성 인덱스 (cute-tone.mjs 와 같은 계산). 한글이 아니면 -1 / 0.
const jungOf=ch=>{const c=ch?.codePointAt(0)-0xAC00;return c>=0&&c<=11171?Math.floor(c%588/28):-1;};
const jongOf=ch=>{const c=ch?.codePointAt(0)-0xAC00;return c>=0&&c<=11171?c%28:0;};
const BRIGHT=new Set([0,2,8,9,12]); // ㅏ ㅑ ㅗ ㅘ ㅛ → "-아", 그 밖에는 "-어"
const digestOf=text=>createHash('sha256').update(text).digest();

// ㅂ받침 + 니다 (씁니다·바꿉니다·보냅니다·남깁니다 …)를 반말로: ㅂ을 떼고 모음을 맞춥니다.
//   ㅡ→ㅓ(씁→써)  ㅜ→ㅝ(바꿉→바꿔)  ㅣ→ㅕ(남깁→남겨)  ㅗ→ㅘ(놉→놔)  그 밖(ㅐ·ㅔ·ㅓ·ㅏ …)은 ㅂ만 뗌(보냅→보내, 셉→세).
//   ㄹ 불규칙·특수형은 표로 따로 처리합니다. 한글이 아니거나 받침이 ㅂ(종성 17)이 아니면 그대로 둡니다.
const B_SPECIAL={만듭:'만들어',고릅:'골라',다릅:'달라',너뜁:'너뛰어',겨룹:'겨뤄'}; // 두 글자짜리 어간(앞 글자까지 봐야 하는 것)
const B_VOWEL={20:6,13:14,18:4,8:9}; // 중성 인덱스 변환표 (ㅣ→ㅕ, ㅜ→ㅝ, ㅡ→ㅓ, ㅗ→ㅘ)
function dropB(syllable){
  const code=syllable.codePointAt(0)-0xAC00;if(code<0||code>11171||code%28!==17)return null;
  const cho=Math.floor(code/588),jung=Math.floor(code%588/28);
  return String.fromCodePoint(0xAC00+(cho*21+(B_VOWEL[jung]??jung))*28);
}

/**
 * 존댓말 → 반말. 위에서 아래로 "특수한 말끝 → 일반 말끝" 순서로 바꿉니다(순서가 중요: 구체적인 것을 먼저).
 * 문장 끝(마침표·물음표·느낌표·"~"·공백·글 끝) 앞의 말끝만 바꾸므로 문장 중간의 낱말은 건드리지 않습니다.
 */
export function banmal(text){
  const END='(?=[~.!?,\\s]|$)';
  let out=String(text)
    // 1) 합쇼체(딱딱한 말끝)
    .replace(/드립니다/gu,'드려').replace(/바랍니다/gu,'바라')
    .replace(/합니다/gu,'해').replace(/됩니다/gu,'돼')
    .replace(/입니다/gu,(m,off,str)=>jongOf(str[off-1])?'이야':'야')
    .replace(/습니다/gu,(m,off,str)=>{const prev=str[off-1];return !'았었겠'.includes(prev)&&BRIGHT.has(jungOf(prev))?'아':'어';})
    // ㅂ 받침 동사(집·갑·옵·줍·봅·립) + 니다: "만들어집니다"→"만들어져" 처럼 흔한 것만 바꾸고, 그 밖의 드문 형태는 그대로 둡니다(틀리게 바꾸는 것보다 낫기 때문).
    .replace(/집니다/gu,'져').replace(/갑니다/gu,'가').replace(/옵니다/gu,'와').replace(/줍니다/gu,'줘').replace(/봅니다/gu,'봐').replace(/립니다/gu,'려')
    .replace(new RegExp('('+Object.keys(B_SPECIAL).join('|')+')니다','gu'),(m,stem)=>B_SPECIAL[stem])
    .replace(/([가-힣])니다/gu,(m,syl)=>dropB(syl)??m)
    .replace(/합니까/gu,'해').replace(/습니까/gu,'어')
    // 2) 해요체 특수형
    .replace(/아니에요/gu,'아니야').replace(/이에요/gu,'이야').replace(/(?<=[가-힣])예요/gu,'야')
    .replace(/하세요/gu,'해').replace(/주세요/gu,'줘').replace(/보세요/gu,'봐').replace(/오세요/gu,'와').replace(/가세요/gu,'가')
    .replace(new RegExp('세요'+END,'gu'),'어')
    // 3) 감탄·확인 말끝
    .replace(new RegExp('네요'+END,'gu'),'네').replace(new RegExp('군요'+END,'gu'),'군').replace(new RegExp('죠'+END,'gu'),'지')
    // 4) 나머지 해요체: 말끝의 "요"를 뗍니다. "필요·중요·주요·수요·긴요" 같은 낱말은 보호합니다.
    .replace(new RegExp('(?<=[가-힣])(?<![필중주수긴])요'+END,'gu'),'')
    // 5) 1인칭: 저 → 나, 제가 → 내가 (조사 앞에서만)
    .replace(/(?<![가-힣])저(?=는|도|를|가|랑|한테|에게|의|만)/gu,'나').replace(/(?<![가-힣])제가/gu,'내가');
  return out;
}

/** 반항: 반말로 바꾼 뒤 퉁명스러운 추임새를 앞/뒤에 붙입니다. 길이를 넘으면 뒤 → 앞 순서로 빼고, 그래도 넘으면 반말만. */
export function rebel(text,{limit=200}={}){
  const base=banmal(text),h=digestOf(String(text)),prefix=REBEL_PREFIX[h.readUInt32BE(0)%REBEL_PREFIX.length],suffix=REBEL_SUFFIX[h.readUInt32BE(4)%REBEL_SUFFIX.length];
  // 이모티콘이 끝에 있으면 추임새는 그 앞에 넣어 이모티콘이 마지막에 남게 합니다.
  const tailMatch=/(\s*(?:\p{Extended_Pictographic}|~)+)$/u.exec(base),body=tailMatch?base.slice(0,tailMatch.index):base,tail=tailMatch?tailMatch[1]:'';
  // 끝의 문장부호: 물음표·느낌표는 그대로 살리고, 그 밖에는 마침표로 맞춥니다.
  const punct=/[?!]/.test(/[~.!?]+$/u.exec(body)?.[0]||'')?/[~.!?]+$/u.exec(body)[0]:'.',plainBody=body.replace(/[~.!?]+$/u,'');
  for(const out of [`${prefix}${plainBody}${punct}${suffix}${tail}`,`${prefix}${base}`,base])if([...out].length<=limit)return out;
  return base;
}

/**
 * 말씨를 적용합니다. 호출 위치: outbox.mjs enqueue (귀염 변환 다음).
 * @param {string} text   보낼 문장
 * @param {string} style  STYLES 중 하나(모르는 값·undefined 는 존댓말로 취급)
 * @param {{limit?:number,key?:string,now?:number,since?:number}} o  limit=글자 수 한도(기본 200), key=섞기·친해지기에서 문장마다 결과를 다르게 하는 이벤트 키, now/since=친해지기용 현재·시작 시각(ms)
 */
export function styleText(text,style,{limit=200,key='',now=Date.now(),since=0}={}){
  const original=String(text??'');
  if(!original.trim()||/https?:\/\//iu.test(original))return original;
  let out=original;
  if(style==='반말')out=banmal(original);
  else if(style==='반항')out=rebel(original,{limit});
  else if(style==='섞기'){if(digestOf(key+'|'+original).readUInt8(0)%100<MIX_PERCENT)out=banmal(original);}
  else if(style==='친해지기'){if(digestOf(key+'|'+original).readUInt8(0)%100<warmPercent(now,since))out=banmal(original);}
  return [...out].length>limit?original:out;
}

/** 현재 말씨 안내 문장(!말씨 상태). 친해지기는 지금 반말 확률도 알려 줍니다. */
export function styleStatusText(style,{now=Date.now(),since=0}={}){
  const current=STYLES.includes(style)?style:'존댓말';
  const warm=current==='친해지기'?` (지금 반말 확률 ${warmPercent(now,since)}%)`:'';
  return `🗣 지금 봇 말씨: ${current}${warm}. 바꾸기: !말씨 존댓말 · 반말 · 반항 · 섞기 · 친해지기 · 미리보기`;
}

/** !말씨 미리보기: 같은 문장을 존댓말·반말·반항으로 보여 줘서 DJ가 고르기 쉽게 합니다(200자 이내). */
export function styleSampleText(){
  const sample='신청곡 접수했어요~ 순서를 기다려 주세요 🌸';
  return `🗣 예시 — 존댓말: ${sample} | 반말: ${banmal(sample)} | 반항: ${rebel(sample)}`.slice(0,200);
}

/**
 * 말씨를 방에 적용합니다(채팅 !말씨 와 관리 화면 버튼이 같이 씀). 존댓말이면 설정을 지우고, 친해지기면 시작 시각(speechSince)을 지금으로 기록합니다.
 * 모르는 말씨면 오류를 던집니다.
 */
export function applyStyle(r,style,now=Date.now()){
  if(!STYLES.includes(style))throw Error('말씨는 존댓말·반말·반항·섞기·친해지기 중에서 고르세요.');
  if(style==='존댓말'){delete r.speechStyle;delete r.speechSince;return;}
  r.speechStyle=style;
  if(style==='친해지기')r.speechSince=now;else delete r.speechSince;
}
