// ==============================================================================
// goal.mjs : 스푼 목표 게이지 (!목표 1000 생일 케이크)
// ==============================================================================
// DJ가 목표 스푼 수와 이름을 정하면 이후 들어오는 후원 스푼을 합산해 50%, 100% 도달 때 채팅으로 알립니다.
// 누구나 "!목표"로 진행 상황 확인, DJ는 "!목표 끝"으로 해제.
// 방 상태 r 필드: r.spoonGoal = {target, title, spoons, startedAt, announced:[50,100 중 이미 알린 단계],
//                               seen:[이미 센 후원 해시 최근 200개]}
// 호출 위치: core.mjs 의 !목표 처리(parseGoal/setGoal/clearGoal/goalText)와 후원 이벤트 처리(addGoalDonation).
// 규칙: 목표 1~10,000,000 스푼, 이름 30자 이내. 같은 후원 이벤트(hash)가 재전송돼도 한 번만 반영(중복 방지).
// 스푼 목표 게이지: DJ가 !목표 1000 생일 케이크 처럼 목표를 정하면, 그 뒤 들어오는 후원을 모아
// 50%·100%에 도달할 때 채팅으로 알려 줍니다. 누구나 !목표 로 진행 상황을 볼 수 있습니다.
// 목표 상한 1천만 스푼.
const GOAL_MAX=10000000;
// 알림 단계(%).
const MILESTONES=[50,100];

// "1000 생일 케이크", "1,000스푼" 형태 파싱 -> {target, title}. 숫자는 쉼표 허용(최대 12글자까지만 받음).
// 범위(1~10,000,000)나 이름 길이(30자) 위반은 Error.
export function parseGoal(arg){
  const m=String(arg||'').trim().match(/^([\d,]{1,12})\s*(?:스푼)?(?:\s+(.+))?$/u);
  if(!m)throw Error('사용법: !목표 1000 생일 케이크 (목표 스푼과 이름) · !목표 끝');
  const target=Number(m[1].replace(/,/g,''));
  if(!Number.isSafeInteger(target)||target<1||target>GOAL_MAX)throw Error('목표는 1~10,000,000 스푼 사이로 정해 주세요.');
  const title=(m[2]||'').trim();
  if([...title].length>30)throw Error('목표 이름은 30자 이내로 정해 주세요.');
  return {target,title};
}

// 새 목표 시작(이전 목표는 덮어씀). 반환: 저장된 목표 객체.
export function setGoal(r,{target,title},now){
  r.spoonGoal={target,title,spoons:0,startedAt:now,announced:[],seen:[]};
  return r.spoonGoal;
}

// 목표 해제. 해제된 목표를 돌려주고(없으면 null) 안내 문구 용도로 쓰게 합니다.
export function clearGoal(r){const goal=r.spoonGoal;delete r.spoonGoal;return goal||null;}

// 천 단위 쉼표(한국 로케일).
const fmt=n=>n.toLocaleString('ko-KR');
// 달성률(%) 정수, 100 상한(초과 후원해도 100%). 소수점 버림.
const percent=goal=>Math.min(100,Math.floor(goal.spoons*100/goal.target));
// 10칸 진행 막대. 예: 35% -> "▓▓▓░░░░░░░" (칸 수는 floor(스푼*10/목표)).
const bar=goal=>{const filled=Math.min(10,Math.floor(goal.spoons*10/goal.target));return '▓'.repeat(filled)+'░'.repeat(10-filled);};
// 제목이 있으면 "목표 '이름'", 없으면 "스푼 목표".
const label=goal=>goal.title?`목표 '${goal.title}'`:'스푼 목표';

// !목표 응답: 막대, 현재/목표, 퍼센트, 남은 스푼(달성했으면 완료 문구). 목표가 없으면 안내.
export function goalText(goal){
  if(!goal)return '진행 중인 스푼 목표가 없어요. DJ가 !목표 1000 처럼 정할 수 있어요.';
  const left=goal.target-goal.spoons;
  return `🎯 ${label(goal)} ${bar(goal)} ${fmt(goal.spoons)}/${fmt(goal.target)} 스푼 (${percent(goal)}%)${left>0?` · ${fmt(left)} 스푼 남았어요`:' · 달성 완료! 🎉'}`;
}

// 후원 1건 반영. 반환: 새로 넘은 단계가 있으면 알림 문구, 없으면 null.
// 무시 조건: 목표 없음, amount 가 1 이상의 안전한 정수가 아님, 이미 센 hash.
// 100%와 50%를 한 번에 넘기면(큰 후원) 100% 문구만 보냅니다(마지막 후원자 이름 포함).
// seen 은 200개까지만 보관(오래된 것부터 버림).
// 후원 한 건을 목표에 더합니다. 같은 후원(hash)은 한 번만 셉니다. 새로 넘은 단계가 있으면 알림 문구를 돌려줍니다.
export function addGoalDonation(r,hash,amount,user){
  const goal=r.spoonGoal;
  if(!goal||!Number.isSafeInteger(amount)||amount<1||goal.seen.includes(hash))return null;
  goal.seen.push(hash);if(goal.seen.length>200)goal.seen.shift();
  goal.spoons=Math.min(Number.MAX_SAFE_INTEGER,goal.spoons+amount);
  const reached=MILESTONES.filter(step=>percent(goal)>=step&&!goal.announced.includes(step));
  if(!reached.length)return null;
  goal.announced.push(...reached);
  const name=String(user?.nickname||'청취자').slice(0,20);
  if(reached.includes(100))return `🎉 ${label(goal)} 달성! ${fmt(goal.spoons)}/${fmt(goal.target)} 스푼 · 마지막 한 걸음은 ${name}님! 모두 감사합니다 ♡`;
  return `🎯 ${label(goal)} 절반 돌파! ${bar(goal)} ${fmt(goal.spoons)}/${fmt(goal.target)} 스푼 (${percent(goal)}%)`;
}
