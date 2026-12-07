import {foodTypes,cafeTypes,diningGuideReply} from './public/dining-guide.mjs';

export const normalizeCommand=value=>String(value??'').normalize('NFKC').trim();
export const diningRegion=value=>normalizeCommand(value).replace(/[\s,、]+/gu,' ').trim();
const aliases={맛집:'맛집',맛집추천:'맛집',추천맛집:'맛집',카페:'카페',카페추천:'카페',추천카페:'카페'};
export function diningRequest(message){
 const match=/^!\s*(맛집추천|추천맛집|카페추천|추천카페|맛집|카페)(?:\s+(.*))?$/u.exec(normalizeCommand(message));
 if(!match)return null;
 const kind=aliases[match[1]],arg=diningRegion(match[2]).replace(/^추천(?:\s|$)/u,'').trim();
 return kind==='맛집'&&/^카페(?:\s|$)/u.test(arg)
  ?{kind:'카페',arg:arg.slice(2).trim()}
  :{kind,arg};
}
export function diningQuery(arg,kind){
 const words=diningRegion(arg).split(' ').filter(Boolean),types=kind==='카페'?cafeTypes:foodTypes;
 const meal=words.find(word=>['아침','점심','저녁'].includes(word))||'';
 const foodType=words.find(word=>types.includes(word))||'';
 return {meal,foodType,region:words.filter(word=>!['아침','점심','저녁','추천','추천해줘','알려줘',foodType].includes(word)).join(' ')};
}
export const diningPrompt=kind=>`지역을 입력해주세요. 예: ${kind==='카페'?'광주, 동구, 동명동 디저트':'경기, 수원시, 영통구, 이의동'}\n2분 안에 답해주세요. !취소로 취소\n전국 ${kind} 탐색: !${kind}추천 전국`;
export function diningGuide(arg,kind){
 arg=diningRegion(arg);
 if(/^(도움말|사용법)$/u.test(arg))return `!${kind}추천 지역 [종류]\n예: !${kind}추천 ${kind==='맛집'?'경기, 수원시, 영통구, 이의동':'광주, 동구, 동명동'}\n!${kind}추천 전국: 추천 · 전국 1: 지역 목록\n지역을 생략하면 2분 안에 답해 주세요. !취소`;
 const page=/^(?:전국 (\d+)|목록(?: (\d+))?)$/u.exec(arg);
 return page?diningGuideReply(Number(page[1]||page[2]||1)).replaceAll('맛집',kind):null;
}
