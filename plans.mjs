// 요금제(플랜): 방(DJ)마다 "무료 / 프로"를 두고, 일부 기능만 프로 전용으로 잠그는 구조입니다. (결제 연동은 아직 없음 — 운영자가 직접 부여)
//
// 핵심 원칙
//   1) 기본은 "잠금 꺼짐". 환경변수 PLANS_ENFORCED=1 일 때만 잠급니다. 그래서 이 코드를 배포해도 지금 쓰는 DJ의 기능은 하나도 사라지지 않고,
//      운영자가 준비됐을 때 스위치를 켭니다. (꺼져 있을 때 !플랜은 "지금은 모두 무료, 프로 전용 예정 기능" 목록만 보여 줌)
//   2) 무료로 남기는 것: 출석·신청곡·게임·퀴즈·메뉴판·도움말·빠른 설정·시작 마법사·도배 방지·봇 말수 조절(!봇상한 숫자)·백업 복원 등 "방송 운영의 기본".
//      프로 전용은 "있으면 편한 운영 도구"만(PRO_FEATURES). 새 프로 기능을 더하려면 PRO_FEATURES 에 한 줄 + 그 기능 입구에서 hasFeature() 검사 한 줄.
//   3) 상태는 방 데이터에 저장: r.plan('free'|'pro'), r.planUntil(만료 시각 ms, 0=무기한). 만료되면 저절로 무료로 취급합니다(데이터 삭제 없음).
//
// 쓰이는 곳
//   · core.mjs  → 프로 기능 명령의 입구(!사용현황, !설정되돌리기, !신규안내 켜기, !봇상한 추천)와 !플랜 명령, 신규 안내 자동 발송
//   · server.mjs → POST /api/operator/plan (운영자 전용: 플랜 부여·해제), safeRoom 의 plan 요약(관리 화면 "내 플랜" 카드·잠금 표시)
//
// 순수 함수 위주라 테스트하기 쉽습니다. enforced() 만 환경변수를 읽습니다.

/** 플랜 표시 이름. */
export const PLAN_NAMES={free:'무료',pro:'프로'};

/** 프로 전용 기능 목록: 키 → 사람이 읽는 이름. (잠금 안내 문구와 관리 화면 목록에 그대로 쓰임) */
export const PRO_FEATURES={
  usage:'명령어 사용 현황',
  undo:'설정 되돌리기',
  newcomer:'신규 청취자 안내',
  capAdvice:'봇 말수 상한 추천'
};

/** 무료 체험 기간(일). 방마다 딱 1번만 쓸 수 있습니다(r.trialUsed). */
export const TRIAL_DAYS=7;

/** 만료가 이 일수 이내로 남으면 안내에 "곧 끝나요"를 붙입니다. */
export const EXPIRY_WARN_DAYS=7;

/** 부여 기간 상한(일). 실수로 너무 큰 값을 넣는 것을 막습니다. */
export const MAX_PLAN_DAYS=3650;

/** 잠금이 켜져 있는지. 꺼져 있으면(기본) 모든 방이 모든 기능을 씁니다. */
export function enforced(){
  return process.env.PLANS_ENFORCED==='1';
}

/**
 * 이 방의 "지금 유효한" 플랜. 프로이고 만료 전이면 'pro', 아니면 'free'.
 * (잠금이 꺼져 있어도 저장된 값 그대로 돌려줍니다 — 기능 허용 여부는 hasFeature 가 따로 판단)
 */
export function planOf(r,now=Date.now()){
  const until=Number(r.planUntil)||0;
  return r.plan==='pro'&&(!until||until>now)?'pro':'free';
}

/** 이 방이 해당 프로 기능을 써도 되는지. 잠금이 꺼져 있거나 프로면 true. */
export function hasFeature(r,feature,now=Date.now()){
  if(!Object.hasOwn(PRO_FEATURES,feature))throw Error('알 수 없는 프로 기능: '+feature);
  return !enforced()||planOf(r,now)==='pro';
}

/** 잠겨 있을 때 채팅으로 보낼 안내(80자 이내). */
export function lockedText(feature){
  return `🔒 '${PRO_FEATURES[feature]}'은(는) 프로 플랜 기능이에요. 내 플랜 확인: !플랜`;
}

/** 'YYYY-MM-DD' (한국 시간). */
function kstDate(ms){
  return new Date(ms+9*3600000).toISOString().slice(0,10);
}

/**
 * 플랜 부여/해제 (운영자 전용 API가 호출). 기간은 "지금(또는 현재 만료일 중 더 늦은 때)부터" 더해져서 연장이 자연스럽습니다.
 * @param {object} r     방 상태(직접 고침)
 * @param {'free'|'pro'} plan
 * @param {number|null} days 1~MAX_PLAN_DAYS, pro 에서 null/0 이면 무기한. free 에서는 무시.
 * @returns {{plan,until}}
 */
export function grantPlan(r,plan,days,now=Date.now()){
  if(!Object.hasOwn(PLAN_NAMES,plan))throw Error('플랜은 free 또는 pro 입니다.');
  if(plan==='free'){r.plan='free';r.planUntil=0;return {plan:'free',until:0};}
  if(days!=null&&days!==0&&(!Number.isInteger(days)||days<1||days>MAX_PLAN_DAYS))throw Error(`기간은 1~${MAX_PLAN_DAYS}일의 정수이거나 비워 무기한으로 하세요.`);
  const base=Math.max(now,planOf(r,now)==='pro'?Number(r.planUntil)||0:0);
  r.plan='pro';
  r.planUntil=days?base+days*86400000:0;
  return {plan:'pro',until:r.planUntil};
}

/** 프로의 남은 일수(올림). 무기한이거나 프로가 아니면 null. */
export function daysLeft(r,now=Date.now()){
  const until=Number(r.planUntil)||0;
  return planOf(r,now)==='pro'&&until?Math.ceil((until-now)/86400000):null;
}

/**
 * 무료 체험을 지금 시작할 수 없는 이유(없으면 빈 문자열).
 * 잠금이 꺼져 있을 땐 체험이 필요 없고, 이미 프로이거나 예전에 체험을 썼다면 안 됩니다.
 */
export function trialBlock(r,now=Date.now()){
  if(!enforced())return '지금은 잠금이 없어서 모든 기능을 이미 쓸 수 있어요.';
  if(planOf(r,now)==='pro')return '이미 프로 플랜이에요.';
  if(r.trialUsed)return '무료 체험은 방마다 한 번만 쓸 수 있어요. 프로 이용은 운영자에게 문의해 주세요.';
  return '';
}

/** 무료 체험 시작: TRIAL_DAYS 일 동안 프로로 만들고 사용 표시를 남깁니다. 호출 전에 trialBlock 이 빈 문자열인지 확인하세요. */
export function startTrial(r,now=Date.now()){
  const granted=grantPlan(r,'pro',TRIAL_DAYS,now);
  r.trialUsed=now;
  return granted;
}

/** 관리 화면에 내려줄 요약. {enforced, plan, until, features:[{key,name,locked}]} */
export function planSummary(r,now=Date.now()){
  const plan=planOf(r,now),on=enforced();
  return {
    enforced:on,plan,name:PLAN_NAMES[plan],until:plan==='pro'?Number(r.planUntil)||0:0,daysLeft:daysLeft(r,now),canTrial:on&&!trialBlock(r,now),
    features:Object.entries(PRO_FEATURES).map(([key,name])=>({key,name,locked:on&&plan!=='pro'}))
  };
}

/** !플랜 답변(200자 이내). */
export function planText(r,now=Date.now()){
  const sum=planSummary(r,now),list=Object.values(PRO_FEATURES).join('·');
  if(!sum.enforced)return `💎 지금은 모든 기능을 무료로 쓸 수 있어요. 앞으로 프로 전용이 될 수 있는 기능: ${list}`.slice(0,200);
  if(sum.plan==='pro'){
    const soon=sum.daysLeft!==null&&sum.daysLeft<=EXPIRY_WARN_DAYS?` ⏰ ${sum.daysLeft}일 남았어요`:'';
    return `💎 현재 플랜: 프로 (${sum.until?kstDate(sum.until)+'까지':'기간 제한 없음'})${soon}. 프로 기능: ${list}`.slice(0,200);
  }
  if(sum.canTrial)return `💎 현재 플랜: 무료. 프로 기능(${list})을 ${TRIAL_DAYS}일 무료로 써 보려면 !플랜 체험 (방마다 1회)`.slice(0,200);
  return `💎 현재 플랜: 무료. 프로 전용 기능: ${list}. 프로 이용은 운영자에게 문의해 주세요.`.slice(0,200);
}

/**
 * 운영자용 방 목록 한 줄씩. rooms: [{id,name,plan,planUntil,trialUsed}] (방 상태 그대로 넘기면 됨).
 * 정렬: 만료가 가까운 프로 → 무기한 프로 → 무료(이름순). 운영자가 "누구에게 곧 연락해야 하나"를 한눈에 보게 하려는 순서입니다.
 * 방 이름·플랜 정보 외에는 아무것도 내보내지 않습니다(토큰·청취자 정보 없음).
 */
export function operatorRows(rooms,now=Date.now()){
  const rows=rooms.map(r=>({room:r.id,name:String(r.name||''),plan:planOf(r,now),until:planOf(r,now)==='pro'?Number(r.planUntil)||0:0,daysLeft:daysLeft(r,now),trialUsed:!!r.trialUsed}));
  const rank=x=>x.plan==='pro'?(x.until?0:1):2;
  return rows.sort((a,b)=>rank(a)-rank(b)||(a.until-b.until)||a.name.localeCompare(b.name,'ko'));
}
