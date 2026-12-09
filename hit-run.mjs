// ==============================================================================
// hit-run.mjs : "인사 없이 바로 나간 청취자" 기록 (DJ가 설정 hitRunEnabled 를 켠 경우만)
// ==============================================================================
// 배경: Spoon 봇 API 에는 강퇴 기능도 퇴장 이벤트도 없습니다. 그래서
//   1) 입장 이벤트에서 "아직 채팅 안 한 청취자"를 pending 에 기억하고,
//   2) 채팅을 치면 pending 에서 제거(인사한 것으로 봄),
//   3) 1분마다 받아오는 청취자 목록에서 pending 인 사람이 사라지면 "퇴장"으로 추정해 list 에 기록합니다.
//   결과는 대시보드 목록에만 남고 채팅으로는 알리지 않습니다.
// 방 상태 r 필드: r.hitRun = {pending:{id:{name,joinedAt}}, list:[{id,name,joinedAt,checkedAt}]}
//   r.settings.hitRunEnabled(켜기), r.settings.hitRunMinutes(기준 시간, 기본 3분), r.live(방송 중)
// 호출 위치: core.mjs 입장 이벤트(trackJoin), 채팅(noteGreeting), 청취자 목록 갱신(checkLeavers),
//           청취자 데이터 삭제(forgetHitRun)
// 인사 없이 바로 나간 청취자 기록 (DJ가 설정에서 켰을 때만 동작)
// 스푼 봇 API에는 강퇴 기능과 퇴장 이벤트가 없습니다. 그래서 입장 이벤트를 받은 뒤 채팅이 없는 청취자를 기억해 두고,
// 1분마다 확인하는 청취자 목록에서 사라졌는지로 퇴장을 알아내 대시보드 목록에만 남깁니다. (채팅으로는 알리지 않음)
// 입장 직후에는 청취자 목록에 아직 안 보일 수 있어 20초 동안은 "사라짐" 판정을 보류.
export const HIT_RUN_GRACE_MS=20000;   // 입장 직후 목록에 아직 안 보일 수 있어 20초는 기다립니다.
// 청취자 목록 확인 간격(1분). 판정 허용 오차에도 사용.
export const HIT_RUN_POLL_MS=60000;    // 청취자 목록 확인 간격
// list 최대 100개, 대기자 최대 300명, 기록 보관 7일.
const LIST_MAX=100,PENDING_MAX=300,KEEP_MS=7*86400000;

// r.hitRun 을 가져오되 없으면 빈 구조로 만들어 붙임.
const state=r=>r.hitRun&&typeof r.hitRun==='object'?r.hitRun:(r.hitRun={pending:{},list:[]});

// 입장 기록. 설정 꺼짐/방송 아님/id 없음/매니저면 false(기록 안 함). 대기자가 300명을 넘으면 오래 기다린 순으로 삭제.
// 입장: 매니저는 빼고, 채팅할 때까지 기다립니다.
export function trackJoin(r,user,now){
  if(!r.settings?.hitRunEnabled||!r.live||!user?.id||user.isManager)return false;
  const s=state(r),id=String(user.id);
  s.pending[id]={name:String(user.nickname||'청취자').slice(0,20),joinedAt:now};
  const keys=Object.keys(s.pending);
  if(keys.length>PENDING_MAX)keys.sort((a,b)=>s.pending[a].joinedAt-s.pending[b].joinedAt).slice(0,keys.length-PENDING_MAX).forEach(k=>delete s.pending[k]);
  return true;
}

// 채팅하면 인사한 것으로 보고 대기 목록에서 제거.
// 채팅을 한 번이라도 치면 인사한 것으로 봅니다.
export function noteGreeting(r,id){if(r.hitRun?.pending)delete r.hitRun.pending[String(id)];}

// 청취자 목록(listeners: [{id,...}])에서 사라진 대기자를 찾아 반환([{id,name,joinedAt,checkedAt}]).
// 판정: 목록에 있으면 계속 대기(단, 기준 시간(분) 넘게 머물렀으면 "충분히 들은 사람"이라 대기에서 제외) /
// 목록에 없고 입장 20초 미만이면 보류 / 없고 입장 후 (기준시간+1분) 이내면 "바로 나감" 확정 / 그보다 오래 있다 간 사람은 조용히 제거.
// 설정이 꺼져 있으면 대기자를 모두 비움. list 는 최신순, 7일 지난 것은 삭제, 100개 상한.
// 청취자 목록을 받으면, 기다리던 청취자 중 목록에서 사라진 사람을 찾습니다.
export function checkLeavers(r,listeners,now){
  if(!r.hitRun)return [];
  const s=state(r);
  if(!r.settings?.hitRunEnabled){s.pending={};return [];}
  const present=new Set((listeners||[]).map(l=>String(l?.id??'')));
  const windowMs=(r.settings.hitRunMinutes||3)*60000,found=[];
  for(const [id,p] of Object.entries(s.pending)){
    const age=now-p.joinedAt;
    if(present.has(id)){if(age>windowMs)delete s.pending[id];continue;}  // 정해진 시간 넘게 머물렀으면 대상 아님
    if(age<HIT_RUN_GRACE_MS)continue;
    delete s.pending[id];
    if(age<=windowMs+HIT_RUN_POLL_MS)found.push({id,name:p.name,joinedAt:p.joinedAt,checkedAt:now});
  }
  s.list=[...found.reverse(),...(Array.isArray(s.list)?s.list:[])].filter(x=>now-x.checkedAt<=KEEP_MS).slice(0,LIST_MAX);
  return found;
}

// 청취자 한 명의 기록(대기/목록) 삭제.
export function forgetHitRun(r,id){if(!r.hitRun)return;delete r.hitRun.pending?.[String(id)];if(Array.isArray(r.hitRun.list))r.hitRun.list=r.hitRun.list.filter(x=>x.id!==String(id));}
