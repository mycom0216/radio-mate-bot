// 인사 없이 바로 나간 청취자 기록 (DJ가 설정에서 켰을 때만 동작)
// 스푼 봇 API에는 강퇴 기능과 퇴장 이벤트가 없습니다. 그래서 입장 이벤트를 받은 뒤 채팅이 없는 청취자를 기억해 두고,
// 1분마다 확인하는 청취자 목록에서 사라졌는지로 퇴장을 알아내 대시보드 목록에만 남깁니다. (채팅으로는 알리지 않음)
export const HIT_RUN_GRACE_MS=20000;   // 입장 직후 목록에 아직 안 보일 수 있어 20초는 기다립니다.
export const HIT_RUN_POLL_MS=60000;    // 청취자 목록 확인 간격
const LIST_MAX=100,PENDING_MAX=300,KEEP_MS=7*86400000;

const state=r=>r.hitRun&&typeof r.hitRun==='object'?r.hitRun:(r.hitRun={pending:{},list:[]});

// 입장: 매니저는 빼고, 채팅할 때까지 기다립니다.
export function trackJoin(r,user,now){
  if(!r.settings?.hitRunEnabled||!r.live||!user?.id||user.isManager)return false;
  const s=state(r),id=String(user.id);
  s.pending[id]={name:String(user.nickname||'청취자').slice(0,20),joinedAt:now};
  const keys=Object.keys(s.pending);
  if(keys.length>PENDING_MAX)keys.sort((a,b)=>s.pending[a].joinedAt-s.pending[b].joinedAt).slice(0,keys.length-PENDING_MAX).forEach(k=>delete s.pending[k]);
  return true;
}

// 채팅을 한 번이라도 치면 인사한 것으로 봅니다.
export function noteGreeting(r,id){if(r.hitRun?.pending)delete r.hitRun.pending[String(id)];}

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

export function forgetHitRun(r,id){if(!r.hitRun)return;delete r.hitRun.pending?.[String(id)];if(Array.isArray(r.hitRun.list))r.hitRun.list=r.hitRun.list.filter(x=>x.id!==String(id));}
