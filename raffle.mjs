// !추첨: DJ가 최근에 채팅한 청취자 중에서 당첨자를 무작위로 뽑습니다.
// !뭐먹지: 메뉴를 하나 골라 줍니다. (맛집 검색은 !맛집 지역 으로 이어서)
import {foodTypes} from './public/dining-guide.mjs';

export const RAFFLE_KEEP_MINUTES=120;
export const RAFFLE_DEFAULT_MINUTES=30;
const RAFFLE_MAX_WINNERS=5;
const RECENT_MAX=300;

// 채팅한 청취자를 기억합니다. (DJ 제외, 2시간 지나면 지움)
export function noteChatter(r,{id,name},now){
  if(!id)return;
  const list=r.chatRecent&&typeof r.chatRecent==='object'?r.chatRecent:{};
  list[String(id)]={name:String(name||'청취자').slice(0,20),at:now};
  for(const [key,value] of Object.entries(list))if(now-value.at>RAFFLE_KEEP_MINUTES*60000)delete list[key];
  const keys=Object.keys(list);
  if(keys.length>RECENT_MAX)keys.sort((a,b)=>list[a].at-list[b].at).slice(0,keys.length-RECENT_MAX).forEach(key=>delete list[key]);
  r.chatRecent=list;
}

export function forgetChatter(r,id){if(r.chatRecent)delete r.chatRecent[String(id)];}

// "!추첨", "!추첨 3", "!추첨 2 10분" → {count, minutes}
export function parseRaffle(arg){
  const text=String(arg||'').trim();
  if(!text)return {count:1,minutes:RAFFLE_DEFAULT_MINUTES};
  const m=text.match(/^(\d{1,2})\s*(?:명)?(?:\s+(\d{1,3})\s*분)?$/u)||text.match(/^()(\d{1,3})\s*분$/u);
  if(!m)throw Error('사용법: !추첨 (최근 30분 채팅한 청취자 1명) · !추첨 3 · !추첨 2 10분');
  const count=m[1]?Number(m[1]):1,minutes=m[2]?Number(m[2]):RAFFLE_DEFAULT_MINUTES;
  if(count<1||count>RAFFLE_MAX_WINNERS)throw Error(`당첨자는 1~${RAFFLE_MAX_WINNERS}명까지 뽑을 수 있어요.`);
  if(minutes<1||minutes>RAFFLE_KEEP_MINUTES)throw Error(`기간은 1~${RAFFLE_KEEP_MINUTES}분까지 정할 수 있어요.`);
  return {count,minutes};
}

// 최근 minutes분 안에 채팅한 청취자 중 count명을 뽑습니다. int(min,max)는 엔진의 난수 함수입니다.
export function drawRaffle(r,{count,minutes},now,int){
  const pool=Object.entries(r.chatRecent||{}).filter(([,v])=>now-v.at<=minutes*60000).map(([id,v])=>({id,name:v.name}));
  if(!pool.length)throw Error(`최근 ${minutes}분 동안 채팅한 청취자가 없어요.`);
  const winners=[];
  while(winners.length<count&&pool.length)winners.push(pool.splice(int(0,pool.length-1),1)[0]);
  return {winners,total:winners.length+pool.length};
}

export function raffleText({winners,total},{count,minutes}){
  const names=winners.map(w=>`${w.name}님`).join(', ');
  const short=winners.length<count?` (참여자가 ${total}명뿐이라 ${winners.length}명만 뽑았어요)`:'';
  return `🎉 추첨 결과! 최근 ${minutes}분 채팅한 ${total}명 중 당첨: ${names} 축하드려요!${short}`;
}

const MEAL_WORDS={아침:['백반','브런치','베이커리','국밥'],점심:null,저녁:null,야식:['치킨','피자','분식','면요리'],간식:['디저트','베이커리','분식']};
const MENU_LINES=['오늘은 {f} 어때요? 😋','{f} 먹으면 기분 좋아질 것 같아요!','고민될 땐 {f}! 🍽','{f} 당첨! 맛있게 드세요 ♡'];

// "!뭐먹지", "!뭐먹지 야식" → 메뉴 한 줄. 최근 고른 5개는 피합니다.
export function pickMenu(r,arg,int){
  const word=String(arg||'').trim();
  if(word&&!Object.hasOwn(MEAL_WORDS,word))throw Error('사용법: !뭐먹지 · !뭐먹지 아침/점심/저녁/야식/간식');
  const options=MEAL_WORDS[word]||foodTypes.filter(f=>!['베이커리','디저트','브런치'].includes(f));
  const recent=Array.isArray(r.menuRecent)?r.menuRecent:[];
  const pool=options.filter(f=>!recent.includes(f));
  const food=(pool.length?pool:options)[int(0,(pool.length?pool:options).length-1)];
  r.menuRecent=[...recent,food].slice(-5);
  const line=MENU_LINES[int(0,MENU_LINES.length-1)].replace('{f}',food);
  return `${word?`${word} 메뉴 추천: `:''}${line} · 근처 가게는 !맛집 지역 ${food}`;
}
