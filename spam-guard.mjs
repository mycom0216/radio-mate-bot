// ==============================================================================
// spam-guard.mjs : 채팅 도배 방지 (메모리 전용)
// ==============================================================================
// 청취자가 같은 말을 반복하거나 매우 빠르게 채팅하면 60초 동안 봇이 그 사람에게 응답하지 않게 합니다(DJ는 검사 제외).
// 판정 예시 (사람별로 계산)
//   - 30초 안에 "똑같은 말(공백/대소문자 무시)"이 5번째 -> 도배(같은 말 반복)
//   - 5초 안에 서로 다른 말이라도 8번째 -> 도배(너무 빠른 연속 채팅)
//   도배로 판정된 "그 순간"에만 경고(warn)를 돌려주고, 이후 60초는 경고 없이 조용히 차단(warn:null).
// 기록은 서버 메모리에만 있어 재시작하면 초기화됩니다. 사용자 수는 5000명으로 제한(가장 먼저 들어온 것부터 제거).
// 호출 위치: core.mjs 의 채팅 처리 초입(SpamGuard.check), 상수는 설정 화면/안내에도 사용.
// 채팅 도배 방지: 같은 사람이 같은 말을 연달아 보내거나 너무 빨리 많이 보내면 잠시 봇이 응답하지 않습니다.
// 기록은 메모리에만 두고(재시작하면 초기화), DJ는 검사하지 않습니다.
// 같은 말 5번 / 30초 창.
export const SPAM_SAME_COUNT=5;      // 같은 말을 이만큼 보내면
export const SPAM_SAME_WINDOW=30000;  // 이 시간(ms) 안에서 도배로 봅니다
// 연속 8개 / 5초 창.
export const SPAM_BURST_COUNT=8;     // 서로 다른 말이라도 이만큼 보내면
export const SPAM_BURST_WINDOW=5000;  // 이 시간(ms) 안에서 도배로 봅니다
// 도배 판정 시 60초 무응답.
export const SPAM_MUTE_MS=60000;     // 도배로 판단되면 이 시간 동안 응답하지 않습니다
// 비교용 정규화: 소문자, 연속 공백을 한 칸으로, 앞뒤 공백 제거.
const squash=text=>String(text||'').toLowerCase().replace(/\s+/gu,' ').trim();

// 방(roomId)+사용자(userId) 단위로 최근 채팅 기록(log)과 차단 해제 시각(mutedUntil)을 보관.
export class SpamGuard{
  constructor(){this.users=new Map();}
  // check: 채팅 1건 검사. 빈 메시지/사용자 id 없음은 통과.
  // 차단 중이면 {block:true, warn:null, mutedMs:남은 ms}. 새로 도배 판정되면 {block:true, reason, warn:경고문, mutedMs:60000} 후 기록 초기화.
  // 통과면 {block:false}. 주의: 30초보다 오래된 기록은 매번 버려서 같은 말 카운트는 최근 30초만 셉니다.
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
  // 도배 차단/기록 해제(DJ가 풀어줄 때). 기록이 있었으면 true.
  release(roomId,userId){return this.users.delete(`${roomId}|${userId}`);}
  // 지금 차단 중인지.
  isMuted(roomId,userId,now){return (this.users.get(`${roomId}|${userId}`)?.mutedUntil||0)>now;}
  // 그 방에서 현재 차단 중인 사람 수.
  mutedCount(roomId,now){let c=0;for(const [k,u] of this.users)if(k.startsWith(roomId+'|')&&u.mutedUntil>now)c++;return c;}
  // 그 방의 모든 기록 삭제(방송 종료/초기화 시).
  clear(roomId){for(const k of [...this.users.keys()])if(k.startsWith(roomId+'|'))this.users.delete(k);}
}
