// 채팅 도배 방지: 같은 사람이 같은 말을 연달아 보내거나 너무 빨리 많이 보내면 잠시 봇이 응답하지 않습니다.
// 기록은 메모리에만 두고(재시작하면 초기화), DJ는 검사하지 않습니다.
export const SPAM_SAME_COUNT=5;      // 같은 말을 이만큼 보내면
export const SPAM_SAME_WINDOW=30000;  // 이 시간(ms) 안에서 도배로 봅니다
export const SPAM_BURST_COUNT=8;     // 서로 다른 말이라도 이만큼 보내면
export const SPAM_BURST_WINDOW=5000;  // 이 시간(ms) 안에서 도배로 봅니다
export const SPAM_MUTE_MS=60000;     // 도배로 판단되면 이 시간 동안 응답하지 않습니다
const squash=text=>String(text||'').toLowerCase().replace(/\s+/gu,' ').trim();

export class SpamGuard{
  constructor(){this.users=new Map();}
  // 반환: {block:false} | {block:true,warn:'경고 문구'|null}  (경고는 도배로 판단된 첫 순간에만 한 번)
  check(roomId,userId,message,now,name='청취자'){
    const text=squash(message);if(!text||userId===undefined||userId===null)return {block:false};
    const key=`${roomId}|${userId}`;
    let u=this.users.get(key);
    if(!u){if(this.users.size>=5000)this.users.delete(this.users.keys().next().value);u={log:[],mutedUntil:0};this.users.set(key,u);}
    if(u.mutedUntil>now)return {block:true,warn:null,mutedMs:u.mutedUntil-now};
    u.log=u.log.filter(x=>now-x.t<=SPAM_SAME_WINDOW);u.log.push({t:now,text});
    const same=u.log.filter(x=>x.text===text).length,burst=u.log.filter(x=>now-x.t<=SPAM_BURST_WINDOW).length;
    if(same>=SPAM_SAME_COUNT||burst>=SPAM_BURST_COUNT){
      u.mutedUntil=now+SPAM_MUTE_MS;u.log=[];
      return {block:true,reason:same>=SPAM_SAME_COUNT?'같은 말 반복':'너무 빠른 연속 채팅',warn:`⚠️ ${String(name).slice(0,20)}님, 채팅이 너무 빠르게 반복돼요. ${SPAM_MUTE_MS/60000}분 동안 봇이 응답하지 않아요. 천천히 이야기해요!`,mutedMs:SPAM_MUTE_MS};
    }
    return {block:false};
  }
  release(roomId,userId){return this.users.delete(`${roomId}|${userId}`);}
  isMuted(roomId,userId,now){return (this.users.get(`${roomId}|${userId}`)?.mutedUntil||0)>now;}
  mutedCount(roomId,now){let c=0;for(const [k,u] of this.users)if(k.startsWith(roomId+'|')&&u.mutedUntil>now)c++;return c;}
  clear(roomId){for(const k of [...this.users.keys()])if(k.startsWith(roomId+'|'))this.users.delete(k);}
}
