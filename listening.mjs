// ==============================================================================
// listening.mjs : 청취 보상 - 방송을 오래 들으면 복권을 지급
// ==============================================================================
// 방송 중 주기적으로(약 1분마다) 받아오는 청취자 목록(스냅샷)을 이용해 "계속 듣고 있었는지"를 추정합니다.
//   - 직전 스냅샷에도 있던 사람만 대상: 두 스냅샷 사이 시간(delta)이 0 초과 90초 이하일 때만 청취 시간으로 누적.
//     (봇이 꺼져 있던 시간, 방송이 꺼진 시간, 목록을 못 받은 공백은 누적되지 않음 - 보상 부풀리기 방지)
//   - 누적 시간이 listenMinutes(기본 5분)마다 복권 listenTickets(기본 1장). 하루(KST) listenDailyCap(기본 100장)까지.
// 방 상태/설정: r.live, r.settings.{listenRewards, listenMinutes, listenTickets, listenDailyCap}, r.listenerSnapshot {id: 마지막 확인 ms},
//   r.users[id].{listeningMs, listenProgress, listenDay, listenPaid, tickets, ticketRevision, name}
// 호출 위치: core.mjs 가 청취자 목록을 갱신할 때 rewardListening 호출. 반환 [{user, amount, balance}] 로 지급 알림/기록에 사용.
// (영문 원문) 연속된 청취자 스냅샷으로 접속 여부를 추정하며, 공백과 오프라인 시간은 쌓이지 않습니다.
// Consecutive listener snapshots estimate presence; gaps and offline time never accrue.
// 인자: room(=r), listeners(현재 청취자 [{id,nickname}]), now(ms), createUser(id,name)(처음 보는 청취자 객체 생성 함수).
// 방송 중이 아니거나 보상 설정이 꺼져 있으면 스냅샷을 비우고 빈 배열 반환(다시 켤 때 공백이 누적되지 않도록).
// 경계값/함정: id 가 문자열이 아니거나 중복이면 무시 / delta 가 90초 초과면 그 구간은 버림(스냅샷은 갱신) /
//  날짜(KST)가 바뀌면 오늘 지급량(listenPaid) 초기화 / 한 번에 여러 구간이 쌓여도 floor(누적/간격) 만큼 지급하고 나머지는 이월 /
//  지급량 = min(구간 수 x 장수, 오늘 남은 한도) / 복권 보유량이 안전한 정수 범위를 넘으면 지급 안 함.
// 예) 간격 5분·1장·한도 100: 누적 4분 -> 지급 0, 다음 스냅샷에서 5분 도달 -> 1장 지급 후 진행도 0.
export function rewardListening(room,listeners,now,createUser){
 const settings=room.settings,previous=room.listenerSnapshot||{},next={};
 if(!room.live||!settings.listenRewards){room.listenerSnapshot={};return [];}
 const day=new Date(now+9*3600000).toISOString().slice(0,10),rewards=[];
 for(const listener of listeners){
  if(!listener||typeof listener.id!=='string'||!listener.id||Object.hasOwn(next,listener.id))continue;
  const id=listener.id;next[id]=now;
  const u=room.users[id]||(room.users[id]=createUser(id,listener.nickname||'청취자'));
  u.name=listener.nickname||u.name;
  const delta=now-previous[id];if(!Number.isFinite(delta)||delta<=0||delta>90000)continue;
  u.listeningMs=(u.listeningMs||0)+delta;u.listenProgress=(u.listenProgress||0)+delta;
  if(u.listenDay!==day){u.listenDay=day;u.listenPaid=0;}
  const interval=settings.listenMinutes*60000,periods=Math.floor(u.listenProgress/interval);u.listenProgress%=interval;
  const amount=Math.min(periods*settings.listenTickets,Math.max(0,settings.listenDailyCap-(u.listenPaid||0)));
  if(amount&&Number.isSafeInteger(u.tickets+amount)){u.tickets+=amount;u.ticketRevision=(u.ticketRevision||0)+1;u.listenPaid=(u.listenPaid||0)+amount;rewards.push({user:id,amount,balance:u.tickets});}
 }
 room.listenerSnapshot=next;return rewards;
}
