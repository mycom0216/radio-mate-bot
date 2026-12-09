// 명령어 사용 현황: 어떤 채팅 명령어가 얼마나 쓰이는지 날짜별로 세어 둡니다.
// "안 쓰이는 기능"과 "인기 있는 기능"을 알면 도움말·설정·메뉴판을 어디부터 손봐야 할지 판단할 수 있습니다.
//
// 쓰이는 곳
//   · core.mjs handle()   → 청취자·DJ가 `!명령어`를 치고 봇이 답했을 때 recordUsage() 로 1회 기록
//   · core.mjs !사용현황 (DJ 전용) → usageText() 한 줄 요약
//   · 관리 화면 기록 탭 "명령어 사용 현황" 카드 → room.cmdUsage(날짜별 집계)를 그대로 받아 usageTotals() 와 같은 방식으로 합산
//
// 저장 형태: r.cmdUsage = { '2026-12-09': { '출석': 12, '신청곡': 7 }, ... }  (최근 14일치만 보관, 한국 시간 날짜 기준)
// 개인정보: "누가" 썼는지는 저장하지 않고 "어떤 명령이 몇 번"만 셉니다.

/** 보관 일수. 이보다 오래된 날짜는 기록할 때마다 자동으로 지웁니다. */
export const USAGE_KEEP_DAYS=14;

/** 요약에서 기본으로 보는 기간(일). */
export const USAGE_SUMMARY_DAYS=7;

/**
 * "이 기능을 아직 안 쓰고 있어요"라고 알려 줄 때 확인하는 대표 명령어들 [명령어, 기능 이름].
 * 최근 기간에 한 번도 안 쓰인 것만 힌트로 보여 줍니다. (너무 많으면 읽기 어려우니 대표만)
 */
export const FEATURE_CHECKS=[
  ['출석','출석'],['신청곡','신청곡'],['퀴즈','퀴즈'],['초성','초성 퀴즈'],['낚시','낚시'],['복권','복권'],
  ['메뉴판','메뉴판'],['운세','운세'],['끝말잇기','끝말잇기']
];

/** 한국 시간 기준 날짜 문자열 'YYYY-MM-DD'. (core.mjs 의 dates() 와 같은 결과, 순환 import 를 피하려고 여기에 따로 둡니다) */
export function kstDay(ms){
  return new Date(ms+9*3600000).toISOString().slice(0,10);
}

/**
 * 명령어 한 번 사용을 기록합니다.
 * @param {object} r   방 상태(여기에 cmdUsage 를 직접 씁니다)
 * @param {string} cmd 명령어 이름('!' 뺀 첫 낱말, 예: '출석')
 * @param {number} now 현재 시각(ms)
 */
export function recordUsage(r,cmd,now){
  if(!cmd)return;
  const usage=r.cmdUsage&&typeof r.cmdUsage==='object'?r.cmdUsage:(r.cmdUsage={});
  const day=kstDay(now);
  const today=usage[day]??(usage[day]={});
  today[cmd]=(today[cmd]||0)+1;
  // 오래된 날짜 정리: 기준일(보관 일수 전)보다 이전 키는 지웁니다. 'YYYY-MM-DD' 문자열은 사전순 비교가 곧 날짜순입니다.
  const oldest=kstDay(now-(USAGE_KEEP_DAYS-1)*86400000);
  for(const key of Object.keys(usage))if(key<oldest)delete usage[key];
}

/**
 * 최근 days 일 동안의 명령어별 사용 횟수를 많은 순으로 돌려줍니다.
 * 반환: {total:전체 횟수, list:[{cmd,count}…]}  (횟수가 같으면 이름순)
 */
export function usageTotals(r,now,days=USAGE_SUMMARY_DAYS){
  const usage=r.cmdUsage||{};
  const first=kstDay(now-(days-1)*86400000);
  const sums=new Map();
  for(const [day,commands] of Object.entries(usage)){
    if(day<first)continue;
    for(const [cmd,count] of Object.entries(commands))sums.set(cmd,(sums.get(cmd)||0)+count);
  }
  const list=[...sums].map(([cmd,count])=>({cmd,count})).sort((a,b)=>b.count-a.count||a.cmd.localeCompare(b.cmd,'ko'));
  return {total:list.reduce((n,x)=>n+x.count,0),list};
}

/** 최근 기간에 한 번도 안 쓰인 대표 기능 이름들. 예) ['낚시','끝말잇기'] */
export function unusedFeatures(r,now,days=USAGE_SUMMARY_DAYS){
  const used=new Set(usageTotals(r,now,days).list.map(x=>x.cmd));
  return FEATURE_CHECKS.filter(([cmd])=>!used.has(cmd)).map(([,name])=>name);
}

/**
 * !사용현황 한 줄(200자 이내).
 * 예) "📈 최근 7일 명령어 TOP5: !출석 42 · !신청곡 30 · !복권 12 (총 120회) · 안 쓰인 기능: 낚시·초성 퀴즈"
 */
export function usageText(r,now,days=USAGE_SUMMARY_DAYS){
  const {total,list}=usageTotals(r,now,days);
  if(!total)return `📈 최근 ${days}일 동안 기록된 명령어가 아직 없어요. 청취자가 !출석 · !신청곡 같은 명령을 쓰면 여기에 쌓여요.`;
  const top=list.slice(0,5).map(x=>`!${x.cmd} ${x.count}`).join(' · ');
  const unused=unusedFeatures(r,now,days);
  const tail=unused.length?` · 안 쓰인 기능: ${unused.slice(0,4).join('·')}`:'';
  return `📈 최근 ${days}일 명령어 TOP${Math.min(5,list.length)}: ${top} (총 ${total}회)${tail}`.slice(0,200);
}
