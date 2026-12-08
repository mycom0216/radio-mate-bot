// 청취자 방문 기록: 한국 날짜로 하루 한 번 '방문'을 세고, 입장 인사를 상황에 맞게 바꿉니다.
// r.visits[청취자ID] = {first:'2026-12-08', last:'2026-12-08', days:1}
// - 처음 온 청취자 → 첫 방문 환영 / 14일 이상 만에 온 청취자 → 오랜만 인사 / 10·30·50·100…번째 방문일 → 감사 인사
export const VISIT_MAX=3000;
export const RETURN_DAYS=14;
export const MILESTONES=[10,30,50,100,200,300,500,1000];
export const LEARN_DAYS=7; // 기록을 시작한 뒤 이 기간에는 '처음 오셨네요'를 쓰지 않습니다. (예전부터 오던 청취자를 첫 방문으로 착각하지 않도록)
const DAY=86400000,KST=9*3600000;
const kstDay=now=>new Date(now+KST).toISOString().slice(0,10);
const between=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/DAY);

// 방문을 기록하고 인사 종류를 돌려줍니다: {kind:'first'|'return'|'milestone'|'normal', days, gap}
export function recordVisit(r,user,now){
  const id=String(user.id),day=kstDay(now);
  r.visitsStarted??=now;
  r.visits??={};
  const entry=Object.hasOwn(r.visits,id)?r.visits[id]:null;
  if(!entry){
    const known=Object.hasOwn(r.users||{},id)||Object.hasOwn(r.seen||{},id);
    r.visits[id]={first:day,last:day,days:1};
    prune(r);
    return {kind:!known&&now-r.visitsStarted>=LEARN_DAYS*DAY?'first':'normal',days:1,gap:0};
  }
  if(entry.last===day)return {kind:'normal',days:entry.days,gap:0};
  const gap=between(entry.last,day);
  entry.days=Math.min(99999,(entry.days||0)+1);entry.last=day;
  if(gap>=RETURN_DAYS)return {kind:'return',days:entry.days,gap};
  if(MILESTONES.includes(entry.days))return {kind:'milestone',days:entry.days,gap};
  return {kind:'normal',days:entry.days,gap};
}
function prune(r){
  const ids=Object.keys(r.visits);
  if(ids.length<=VISIT_MAX)return;
  for(const old of ids.sort((a,b)=>r.visits[a].last.localeCompare(r.visits[b].last)).slice(0,ids.length-VISIT_MAX))delete r.visits[old];
}

// 입장 인사 문구. 기본 인사(설정 welcome)가 비어 있으면 인사하지 않고, 상황별 인사가 꺼져 있으면 기본 인사만 씁니다.
export function welcomeText(settings,visit,name){
  const base=typeof settings.welcome==='string'?settings.welcome.trim():'';
  if(!base)return '';
  const plain=base.replaceAll('{name}',name);
  if(settings.smartWelcome===false||!visit)return plain;
  if(visit.kind==='first')return `${name}님, 처음 오셨네요! 환영해요 🎉 편하게 채팅해 주시고, 봇 사용법은 !도움말 로 볼 수 있어요.`;
  if(visit.kind==='return')return `${name}님, 오랜만이에요! ${visit.gap}일 만이네요 😊 다시 와 주셔서 반가워요 ♡`;
  if(visit.kind==='milestone')return `${name}님, 오늘로 ${visit.days}번째 방문이에요! 🎉 늘 함께해 주셔서 고마워요 ♡`;
  return plain;
}

export function visitSummary(entry,name){
  if(!entry)return `${name}님 방문 기록이 아직 없어요. 다음 방송부터 세어 드릴게요!`;
  const [y,m,d]=entry.first.split('-').map(Number);
  const next=MILESTONES.find(n=>n>entry.days);
  return `📒 ${name}님은 지금까지 ${entry.days}일 방문했어요 (첫 기록: ${y}년 ${m}월 ${d}일)${next?` · ${next}번째 방문까지 ${next-entry.days}일 남았어요`:''}`;
}
