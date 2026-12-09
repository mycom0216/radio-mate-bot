// ==============================================================================
// visits.mjs : 청취자 방문 기록과 맞춤 입장 인사
// ==============================================================================
// 방송이 여러 번이어도 한국(KST) 날짜 기준으로 "하루 1번"만 방문 1회로 셉니다.
//   r.visits[청취자ID] = {first:'2026-12-08', last:'2026-12-08', days:누적 방문일}
//   r.visitsStarted = 기록을 처음 시작한 시각(ms), r.users / r.seen = 이미 알고 있는 청취자(과거 데이터)
// 인사 종류(kind)
//   first     : 처음 온 사람(환영)
//   return    : 마지막 방문 후 14일 이상 지난 사람(오랜만)
//   milestone : 누적 방문일이 10/30/50/100/200/300/500/1000일이 된 날(감사)
//   normal    : 그 외(기본 인사)
// 우선순위: return > milestone. (14일 만에 와서 마침 10번째여도 "오랜만" 인사)
// 함정: 기록 기능을 막 켰을 때 예전부터 오던 사람을 "처음 오셨네요"로 오해하지 않도록,
//       기록 시작 후 7일(LEARN_DAYS)이 지나기 전이거나 이미 알려진 사람이면 first 대신 normal 로 처리합니다.
// 호출 위치: core.mjs 의 입장 이벤트(recordVisit -> welcomeText), "!방문" 류 조회(visitSummary).
// 청취자 방문 기록: 한국 날짜로 하루 한 번 '방문'을 세고, 입장 인사를 상황에 맞게 바꿉니다.
// r.visits[청취자ID] = {first:'2026-12-08', last:'2026-12-08', days:1}
// - 처음 온 청취자 → 첫 방문 환영 / 14일 이상 만에 온 청취자 → 오랜만 인사 / 10·30·50·100…번째 방문일 → 감사 인사
// 기록할 청취자 최대 3000명. 넘으면 마지막 방문이 가장 오래된 사람부터 삭제(prune).
export const VISIT_MAX=3000;
// "오랜만" 기준 14일.
export const RETURN_DAYS=14;
// 방문 기념 횟수(일).
export const MILESTONES=[10,30,50,100,200,300,500,1000];
// 학습 기간 7일 (위 "함정" 설명 참고).
export const LEARN_DAYS=7; // 기록을 시작한 뒤 이 기간에는 '처음 오셨네요'를 쓰지 않습니다. (예전부터 오던 청취자를 첫 방문으로 착각하지 않도록)
// 하루(ms), KST 오프셋(ms).
const DAY=86400000,KST=9*3600000;
// KST 날짜 YYYY-MM-DD.
const kstDay=now=>new Date(now+KST).toISOString().slice(0,10);
// 두 YYYY-MM-DD 사이 일수(b - a). 둘 다 UTC 자정으로 파싱되어 정확한 정수가 나옵니다.
const between=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/DAY);

// 방문 1회 기록 후 {kind, days, gap(직전 방문과의 일수 간격)} 반환.
// 같은 KST 날짜에 다시 부르면 days 를 올리지 않고 normal(하루 1회 규칙). 방문일 수는 99999 상한.
// 예) 마지막 방문 12-01, 오늘 12-20 -> gap 19 -> kind "return".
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
// 3000명 초과분을 정리(마지막 방문이 오래된 순).
function prune(r){
  const ids=Object.keys(r.visits);
  if(ids.length<=VISIT_MAX)return;
  for(const old of ids.sort((a,b)=>r.visits[a].last.localeCompare(r.visits[b].last)).slice(0,ids.length-VISIT_MAX))delete r.visits[old];
}

// 입장 인사 문장 결정. settings.welcome 이 비어 있으면 "" (인사 안 함), "{name}" 은 닉네임으로 치환.
// settings.smartWelcome===false 면 상황별 인사 없이 기본 인사만.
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

// "내 방문 기록" 응답: 누적 방문일, 첫 기록일, 다음 기념 횟수까지 남은 일수. 기록이 없으면 안내.
export function visitSummary(entry,name){
  if(!entry)return `${name}님 방문 기록이 아직 없어요. 다음 방송부터 세어 드릴게요!`;
  const [y,m,d]=entry.first.split('-').map(Number);
  const next=MILESTONES.find(n=>n>entry.days);
  return `📒 ${name}님은 지금까지 ${entry.days}일 방문했어요 (첫 기록: ${y}년 ${m}월 ${d}일)${next?` · ${next}번째 방문까지 ${next-entry.days}일 남았어요`:''}`;
}
