// [dining.mjs] "!맛집 …", "!카페 …" 명령(채팅 명령)을 해석하는 순수 함수 모음입니다. 외부 요청·DB 접근은 없습니다.
//  주요 export: normalizeCommand, diningRegion, diningRequest(명령 → {kind,arg}), diningQuery(인자 → {meal,foodType,region}),
//    diningPrompt(지역을 안 썼을 때 되묻는 문구), diningGuide(도움말·지역 목록 응답)
//  실제 네이버 지역 검색 호출은 lifestyle.mjs(places/nationwideDining)가 하고, 음식·카페 종류 목록과 전국 지역 목록은
//    public/dining-guide.mjs(앱 화면과 공유)에서 가져옵니다.
//  별칭: 맛집추천·추천맛집 → 맛집, 카페추천·추천카페 → 카페 로 통일합니다.
import {foodTypes,cafeTypes,diningGuideReply} from './public/dining-guide.mjs';

//  NFKC 정규화: 전각 문자·호환 문자를 일반 문자로 바꿔 "！맛집"처럼 입력해도 명령으로 알아봅니다. 앞뒤 공백도 제거.
export const normalizeCommand=value=>String(value??'').normalize('NFKC').trim();
//  지역 문자열의 공백·쉼표(,)·모점(、)을 한 칸 공백으로 통일합니다. 예: "경기, 수원시,  영통구" → "경기 수원시 영통구"
export const diningRegion=value=>normalizeCommand(value).replace(/[\s,、]+/gu,' ').trim();
const aliases={맛집:'맛집',맛집추천:'맛집',추천맛집:'맛집',카페:'카페',카페추천:'카페',추천카페:'카페'};
//  "!맛집 광주 동명동" → {kind:'맛집',arg:'광주 동명동'}. 맞는 명령이 아니면 null(호출한 쪽이 다른 명령으로 넘김).
//  "!맛집 카페 광주"처럼 맛집 뒤에 '카페'가 바로 오면 카페 검색으로 바꿔 줍니다(arg의 앞 '카페' 두 글자는 잘라냄).
export function diningRequest(message){
 const match=/^!\s*(맛집추천|추천맛집|카페추천|추천카페|맛집|카페)(?:\s+(.*))?$/u.exec(normalizeCommand(message));
 if(!match)return null;
 const kind=aliases[match[1]],arg=diningRegion(match[2]).replace(/^추천(?:\s|$)/u,'').trim();
 return kind==='맛집'&&/^카페(?:\s|$)/u.test(arg)
  ?{kind:'카페',arg:arg.slice(2).trim()}
  :{kind,arg};
}
//  인자에서 식사시간(아침·점심·저녁)과 음식/카페 종류를 골라내고, 나머지 낱말을 지역으로 봅니다.
//  예: diningQuery('광주 동명동 점심 국밥','맛집') → {meal:'점심', foodType:'국밥', region:'광주 동명동'}
//  '추천'·'알려줘' 같은 군더더기 낱말은 지역에서 뺍니다. 지역이 비면 호출한 쪽이 diningPrompt로 되묻습니다.
export function diningQuery(arg,kind){
 const words=diningRegion(arg).split(' ').filter(Boolean),types=kind==='카페'?cafeTypes:foodTypes;
 const meal=words.find(word=>['아침','점심','저녁'].includes(word))||'';
 const foodType=words.find(word=>types.includes(word))||'';
 return {meal,foodType,region:words.filter(word=>!['아침','점심','저녁','추천','추천해줘','알려줘',foodType].includes(word)).join(' ')};
}
//  지역 없이 명령만 쓴 경우의 안내 문구입니다. "2분 안에 답해주세요"는 엔진이 대기 상태를 2분 유지하는 것과 맞춘 안내입니다.
export const diningPrompt=kind=>`지역을 입력해주세요. 예: ${kind==='카페'?'광주, 동구, 동명동 디저트':'경기, 수원시, 영통구, 이의동'}\n2분 안에 답해주세요. !취소로 취소\n전국 ${kind} 탐색: !${kind}추천 전국`;
//  "!맛집 도움말" → 사용법, "!맛집 전국 2"·"!맛집 목록 2" → 전국 지역 목록의 해당 페이지(diningGuideReply). 해당 없으면 null.
//  목록 문구는 '맛집' 기준으로 만들어져 있어 카페일 때는 replaceAll로 단어를 바꿉니다.
export function diningGuide(arg,kind){
 arg=diningRegion(arg);
 if(/^(도움말|사용법)$/u.test(arg))return `!${kind}추천 지역 [종류]\n예: !${kind}추천 ${kind==='맛집'?'경기, 수원시, 영통구, 이의동':'광주, 동구, 동명동'}\n!${kind}추천 전국: 추천 · 전국 1: 지역 목록\n지역을 생략하면 2분 안에 답해 주세요. !취소`;
 const page=/^(?:전국 (\d+)|목록(?: (\d+))?)$/u.exec(arg);
 return page?diningGuideReply(Number(page[1]||page[2]||1)).replaceAll('맛집',kind):null;
}
