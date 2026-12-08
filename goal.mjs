// 스푼 목표 게이지: DJ가 !목표 1000 생일 케이크 처럼 목표를 정하면, 그 뒤 들어오는 후원을 모아
// 50%·100%에 도달할 때 채팅으로 알려 줍니다. 누구나 !목표 로 진행 상황을 볼 수 있습니다.
const GOAL_MAX=10000000;
const MILESTONES=[50,100];

export function parseGoal(arg){
  const m=String(arg||'').trim().match(/^([\d,]{1,12})\s*(?:스푼)?(?:\s+(.+))?$/u);
  if(!m)throw Error('사용법: !목표 1000 생일 케이크 (목표 스푼과 이름) · !목표 끝');
  const target=Number(m[1].replace(/,/g,''));
  if(!Number.isSafeInteger(target)||target<1||target>GOAL_MAX)throw Error('목표는 1~10,000,000 스푼 사이로 정해 주세요.');
  const title=(m[2]||'').trim();
  if([...title].length>30)throw Error('목표 이름은 30자 이내로 정해 주세요.');
  return {target,title};
}

export function setGoal(r,{target,title},now){
  r.spoonGoal={target,title,spoons:0,startedAt:now,announced:[],seen:[]};
  return r.spoonGoal;
}

export function clearGoal(r){const goal=r.spoonGoal;delete r.spoonGoal;return goal||null;}

const fmt=n=>n.toLocaleString('ko-KR');
const percent=goal=>Math.min(100,Math.floor(goal.spoons*100/goal.target));
const bar=goal=>{const filled=Math.min(10,Math.floor(goal.spoons*10/goal.target));return '▓'.repeat(filled)+'░'.repeat(10-filled);};
const label=goal=>goal.title?`목표 '${goal.title}'`:'스푼 목표';

export function goalText(goal){
  if(!goal)return '진행 중인 스푼 목표가 없어요. DJ가 !목표 1000 처럼 정할 수 있어요.';
  const left=goal.target-goal.spoons;
  return `🎯 ${label(goal)} ${bar(goal)} ${fmt(goal.spoons)}/${fmt(goal.target)} 스푼 (${percent(goal)}%)${left>0?` · ${fmt(left)} 스푼 남았어요`:' · 달성 완료! 🎉'}`;
}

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
