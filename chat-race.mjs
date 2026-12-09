// ==============================================================================
// chat-race.mjs : 채팅왕 경쟁 (!채팅순위 / !내채팅 류 명령 + 자동 축하·1위 변경 알림)
// ==============================================================================
// 청취자 관점: 이번 방송에서 채팅을 많이 칠수록 순위가 오릅니다. 봇은 채팅 수가 마일스톤
// (50/100/200/300/500/1000)에 닿으면 축하하고, 1위가 바뀌면 알려 줍니다.
//
// 방 상태 r 필드
//   r.liveSession.start   방송 시작 시각. 이 값이 바뀌면(새 방송) 집계를 처음부터 다시 시작
//   r.chatRace            {since, counts:{사용자id:{name,n,last,lastText}}, leader, leaderNoticeAt}
// 호출 위치: core.mjs 의 모든 일반 채팅 처리 경로(countChat), 순위/내채팅 명령(rankText/myChatText),
//           방송 시작/리셋(resetRace), 청취자 데이터 삭제(forgetChatRace)
//
// 도배 방지 규칙 (세지 않는 채팅)
//   - 이전 채팅 후 2초(CHAT_MIN_GAP_MS) 안에 친 채팅
//   - 바로 앞 채팅과 똑같은 내용(공백 정리 후 비교)
//   단, 그 사람의 "첫 채팅"은 시간 간격 검사를 하지 않습니다(c.n===0).
//   채팅 원문은 저장하지 않고 해시 지문(fingerprint)만 저장해 개인정보/용량 부담을 줄입니다.
// 1위 변경 알림: 1위가 된 사람의 채팅 수가 10개(LEADER_MIN) 이상이고, 직전 1위가 있었으며,
//   마지막 알림으로부터 5분(LEADER_NOTICE_GAP_MS)이 지난 경우에만 알립니다(자주 뒤바뀔 때 도배 방지).
// 채팅왕 경쟁: 이번 방송에서 청취자별 채팅 수를 세고 순위를 보여 줍니다.
// 도배를 막으려고 2초 안에 다시 친 채팅과 바로 앞과 같은 채팅은 세지 않습니다.
// 50·100·200·300·500·1000개를 넘으면 축하하고(룰렛이 켜져 있으면 룰렛 찬스), 1위가 바뀌면 알려 줍니다.
// 채팅 수 축하 구간.
export const CHAT_MILESTONES=[50,100,200,300,500,1000];
// 같은 사람의 연속 채팅을 세는 최소 간격(2초).
export const CHAT_MIN_GAP_MS=2000;
// 1위 변경 알림 사이 최소 간격(5분).
export const LEADER_NOTICE_GAP_MS=5*60000;
const LEADER_MIN=10;   // 10개 이상부터 1위 변경을 알림
const MAX_PEOPLE=1000;
// 객체 키로 쓰면 프로토타입 오염 위험이 있는 예약어 id 는 거부(counts 가 일반 객체라서).
const RESERVED=new Set(['__proto__','constructor','prototype']);
// 상속된 속성이 아닌 "자기 자신의" 키인지 검사.
const own=(o,k)=>Object.hasOwn(o,k);
// FNV-1a 32비트 해시를 36진수 문자열로. 같은 말 반복 여부만 알면 되므로 원문 저장은 불필요합니다.
// 채팅 내용은 저장하지 않고, '바로 앞과 같은 말'인지 비교할 짧은 지문만 남깁니다.
const fingerprint=text=>{let h=2166136261;for(const ch of text){h^=ch.codePointAt(0);h=Math.imul(h,16777619)>>>0;}return h.toString(36);};

// 새 방송이 시작되면(liveSession.start가 바뀌면) 처음부터 다시 셉니다.
// 현재 방송의 집계 객체를 돌려줌(없거나 방송이 바뀌었으면 새로 만듦). since 와 liveSession.start 를 비교해 방송별로 분리.
export function chatRace(r){
  const since=r.liveSession?.start||0;
  if(!r.chatRace||r.chatRace.since!==since)r.chatRace={since,counts:{},leader:null,leaderNoticeAt:0};
  return r.chatRace;
}

// 채팅 수 내림차순 순위 [{id,name,n}] (0개는 제외, 동점이면 이름 가나다순).
export function ranking(r){
  return Object.entries(chatRace(r).counts).map(([id,c])=>({id,name:c.name,n:c.n})).filter(x=>x.n>0).sort((a,b)=>b.n-a.n||a.name.localeCompare(b.name,'ko'));
}
// 한 사람의 순위 정보 {rank(1부터), list(전체 순위), me}. 순위에 없으면 null. id 는 문자열로 비교.
export function rankOf(r,id){const list=ranking(r),i=list.findIndex(x=>x.id===String(id));return i<0?null:{rank:i+1,list,me:list[i]};}

// 반환: 세지 않았으면 null. 셌으면 {count(누적), name, milestone(마일스톤 도달 시 그 수, 아니면 null), newLeader({name,n} 또는 null)}.
// 주의: 도배로 세지 않은 경우에도 lastText 는 갱신됩니다(같은 말 반복 연타를 계속 막기 위해).
// 최대 1000명(MAX_PEOPLE)까지만 새로 기록하고, 이미 있는 사람은 계속 셉니다.
// 채팅 한 줄을 셉니다. 세지 않았으면 null, 셌으면 {count, milestone, newLeader}.
export function countChat(r,{id,name},message,now){
  const raw=String(message||'').trim().replace(/\s+/gu,' '),text=raw&&fingerprint(raw);
  const key=String(id||'');
  if(!key||!text||RESERVED.has(key))return null;
  const race=chatRace(r);
  if(!own(race.counts,key)&&Object.keys(race.counts).length>=MAX_PEOPLE)return null;
  if(!own(race.counts,key))race.counts[key]={name:'청취자',n:0,last:0,lastText:''};
  const c=race.counts[key];
  c.name=String(name||c.name||'청취자').slice(0,20);
  if(c.n&&now-c.last<CHAT_MIN_GAP_MS||text===c.lastText){c.lastText=text;return null;}
  c.n++;c.last=now;c.lastText=text;
  const milestone=CHAT_MILESTONES.includes(c.n)?c.n:null;
  let newLeader=null;
  const top=ranking(r)[0];
  if(top&&top.id!==race.leader&&top.id===key&&top.n>=LEADER_MIN){
    if(race.leader&&now-race.leaderNoticeAt>=LEADER_NOTICE_GAP_MS){newLeader={name:c.name,n:c.n};race.leaderNoticeAt=now;}
    race.leader=top.id;
  }
  return {count:c.n,name:c.name,milestone,newLeader};
}

// 채팅왕 상위 5명 문구. 아직 없으면 안내 문구.
export function rankText(r){
  const list=ranking(r).slice(0,5);
  if(!list.length)return '💬 이번 방송 채팅 순위가 아직 없어요. 채팅을 많이 칠수록 순위가 올라가요!';
  const medal=['🥇','🥈','🥉','4.','5.'];
  return `💬 채팅왕 순위 (이번 방송) ${list.map((x,i)=>`${medal[i]} ${x.name} ${x.n}`).join(' · ')} · 내 순위는 !내채팅`;
}

// "내 채팅" 문구. 1위면 2위와의 차이, 아니면 바로 윗순위까지 필요한 개수(동점이면 순위가 같이 올라가므로 +1: 윗사람 n - 내 n + 1)를 알려 줍니다.
export function myChatText(r,id,name){
  const found=rankOf(r,id);
  if(!found)return `${name||'청취자'}님은 이번 방송 채팅이 아직 없어요. 채팅을 치면 바로 순위에 올라요!`;
  const {rank,list,me}=found;
  if(rank===1){const second=list[1];return `👑 ${me.name}님 채팅 ${me.n}개로 1위!${second?` 2위 ${second.name}님과 ${me.n-second.n}개 차이`:''}`;}
  const above=list[rank-2];
  return `${me.name}님 채팅 ${me.n}개 · ${rank}위 (${list.length}명 중) · ${rank-1}위 ${above.name}님까지 ${above.n-me.n+1}개!`;
}

// 집계를 즉시 0으로 초기화(DJ 명령/새 방송). leaderNoticeAt 을 now 로 두어 초기화 직후 1위 알림이 터지지 않게 합니다.
export function resetRace(r,now){r.chatRace={since:r.liveSession?.start||0,counts:{},leader:null,leaderNoticeAt:now||0};}
// 특정 청취자의 집계 삭제(청취자 데이터 삭제 요청 처리). 1위였다면 leader 도 비웁니다.
export function forgetChatRace(r,id){if(r.chatRace?.counts&&own(r.chatRace.counts,String(id)))delete r.chatRace.counts[String(id)];if(r.chatRace?.leader===String(id))r.chatRace.leader=null;}
