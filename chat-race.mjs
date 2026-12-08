// 채팅왕 경쟁: 이번 방송에서 청취자별 채팅 수를 세고 순위를 보여 줍니다.
// 도배를 막으려고 2초 안에 다시 친 채팅과 바로 앞과 같은 채팅은 세지 않습니다.
// 50·100·200·300·500·1000개를 넘으면 축하하고(룰렛이 켜져 있으면 룰렛 찬스), 1위가 바뀌면 알려 줍니다.
export const CHAT_MILESTONES=[50,100,200,300,500,1000];
export const CHAT_MIN_GAP_MS=2000;
export const LEADER_NOTICE_GAP_MS=5*60000;
const LEADER_MIN=10;   // 10개 이상부터 1위 변경을 알림
const MAX_PEOPLE=1000;
const RESERVED=new Set(['__proto__','constructor','prototype']);
const own=(o,k)=>Object.hasOwn(o,k);
// 채팅 내용은 저장하지 않고, '바로 앞과 같은 말'인지 비교할 짧은 지문만 남깁니다.
const fingerprint=text=>{let h=2166136261;for(const ch of text){h^=ch.codePointAt(0);h=Math.imul(h,16777619)>>>0;}return h.toString(36);};

// 새 방송이 시작되면(liveSession.start가 바뀌면) 처음부터 다시 셉니다.
export function chatRace(r){
  const since=r.liveSession?.start||0;
  if(!r.chatRace||r.chatRace.since!==since)r.chatRace={since,counts:{},leader:null,leaderNoticeAt:0};
  return r.chatRace;
}

export function ranking(r){
  return Object.entries(chatRace(r).counts).map(([id,c])=>({id,name:c.name,n:c.n})).filter(x=>x.n>0).sort((a,b)=>b.n-a.n||a.name.localeCompare(b.name,'ko'));
}
export function rankOf(r,id){const list=ranking(r),i=list.findIndex(x=>x.id===String(id));return i<0?null:{rank:i+1,list,me:list[i]};}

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

export function rankText(r){
  const list=ranking(r).slice(0,5);
  if(!list.length)return '💬 이번 방송 채팅 순위가 아직 없어요. 채팅을 많이 칠수록 순위가 올라가요!';
  const medal=['🥇','🥈','🥉','4.','5.'];
  return `💬 채팅왕 순위 (이번 방송) ${list.map((x,i)=>`${medal[i]} ${x.name} ${x.n}`).join(' · ')} · 내 순위는 !내채팅`;
}

export function myChatText(r,id,name){
  const found=rankOf(r,id);
  if(!found)return `${name||'청취자'}님은 이번 방송 채팅이 아직 없어요. 채팅을 치면 바로 순위에 올라요!`;
  const {rank,list,me}=found;
  if(rank===1){const second=list[1];return `👑 ${me.name}님 채팅 ${me.n}개로 1위!${second?` 2위 ${second.name}님과 ${me.n-second.n}개 차이`:''}`;}
  const above=list[rank-2];
  return `${me.name}님 채팅 ${me.n}개 · ${rank}위 (${list.length}명 중) · ${rank-1}위 ${above.name}님까지 ${above.n-me.n+1}개!`;
}

export function resetRace(r,now){r.chatRace={since:r.liveSession?.start||0,counts:{},leader:null,leaderNoticeAt:now||0};}
export function forgetChatRace(r,id){if(r.chatRace?.counts&&own(r.chatRace.counts,String(id)))delete r.chatRace.counts[String(id)];if(r.chatRace?.leader===String(id))r.chatRace.leader=null;}
