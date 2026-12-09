// ==============================================================================
// regular-schedule.mjs : 방송 기록으로 DJ의 "정규 방송 시간" 자동 추정 (!정규시간 / !다음방송)
// ==============================================================================
// DJ가 직접 정한 정규시간(!정규시간 설정)이 없을 때, 봇이 연결돼 있던 방송 기록으로 요일·시작 시각·길이를 추정합니다.
// 방 상태 r 필드: r.liveSlots = [{start,end}] (방송 시작/끝 ms, 35일 보관, 최대 120개), r.offDays(휴방일: dj-tools.mjs)
// 추정 방식 (최근 28일 = AUTO_WINDOW_DAYS)
//   1) 30분 미만 방송은 정규 방송으로 보지 않음(잠깐 켠 연결 잡음 제거)
//   2) 요일(KST)별로 시작 시각과 길이를 모음. 그 요일에 2회 이상 방송했을 때만 "정규 요일"
//   3) 시작 시각/길이는 중앙값(이상치에 강함)을 30분 단위로 반올림
//   4) 시각·길이가 같은 요일들은 한 줄로 합침. 예) "매주 월·수·금 밤 10시~밤 11시 30분 / 매주 토 저녁 8시~밤 10시"
// 함정: 자정을 넘겨 시작하는 방송(새벽 0~6시 시작)은 시작 분에 1440(=24시간)을 더해 "전날 밤의 연장"처럼 계산합니다.
//       그렇지 않으면 밤 11시 50분과 새벽 0시 10분 방송의 중앙값이 한낮(12시)으로 튀기 때문입니다.
// 호출 위치: core.mjs regularScheduleReply (recordLiveSlot: 방송 종료 시 기록, autoRegularSchedule/nextRegularBroadcast: 조회 시)
// 봇이 연결돼 있던 방송 기록(시작·끝 시각)으로 DJ의 정규 방송 시간을 자동으로 알아냅니다.
// DJ가 !정규시간 설정으로 직접 정한 값이 있으면 그것을 먼저 씁니다. (core.mjs regularScheduleReply)
// 하루(ms), KST 오프셋(ms).
const DAY=86400000,KST=9*3600000;
// 방송 기록 35일 보관 / 계산에는 최근 28일 / 30분 미만은 제외 / 같은 요일 2회 이상이어야 정규 요일.
export const SLOT_KEEP_DAYS=35;      // 방송 기록 보관 기간
export const AUTO_WINDOW_DAYS=28;    // 정규시간 계산에 쓰는 최근 기간 (4주)
export const AUTO_MIN_MINUTES=30;    // 이보다 짧은 방송은 정규 방송으로 보지 않음
export const AUTO_MIN_PER_DAY=2;     // 같은 요일에 최근 4주 동안 이만큼은 방송해야 정규 요일
// Date.getUTCDay() 순서(일=0). ORDER 는 표시 순서(월~토, 일요일 마지막).
const WEEKDAYS=['일','월','화','수','목','금','토'],ORDER=[1,2,3,4,5,6,0];

// 방송 1회 기록. 길이가 30분 미만이면(또는 start/end 가 비정상 숫자면) 무시. 35일 지난 기록을 지우고 최대 120개만 유지.
// 방송 한 번(시작~끝)을 기록합니다. 오래된 기록과 너무 많은 기록은 지웁니다.
export function recordLiveSlot(r,start,end){
  if(!(end-start>=AUTO_MIN_MINUTES*60000))return;
  r.liveSlots=(Array.isArray(r.liveSlots)?r.liveSlots:[]).filter(s=>s&&end-s.start<SLOT_KEEP_DAYS*DAY);
  r.liveSlots.push({start,end});
  if(r.liveSlots.length>120)r.liveSlots=r.liveSlots.slice(-120);
}

// "분"(0~1439, 다음 날이면 1440 이상) -> 한국어 시각. 예: 1350 -> "밤 10시 30분", 1440 -> "자정", 1500 -> "새벽 1시"(새벽은 이미 다음 날이라 접두어 없음), 1860 -> "다음 날 오전 7시"
// 시간대 이름: 0~5시 새벽 / 6~11시 오전 / 12시 낮 / 13~17시 오후 / 18~20시 저녁 / 21~23시 밤. 정각이면 분 생략.
// 한국 시간 '분'(0~1439 또는 다음 날이면 1440 이상)을 "밤 10시 30분"처럼 바꿉니다.
export function koreanClock(minutes){
  if(minutes===1440)return '자정';
  const next=minutes>1440,m=((minutes%1440)+1440)%1440,h=Math.floor(m/60),mm=m%60;
  const part=h<6?'새벽':h<12?'오전':h===12?'낮':h<18?'오후':h<21?'저녁':'밤';
  const h12=h===0?12:h>12?h-12:h;
  return `${next&&h>=6?'다음 날 ':''}${part} ${h12}시${mm?` ${mm}분`:''}`;
}
// 중앙값(짝수 개면 가운데 두 값의 평균).
const median=list=>{const s=[...list].sort((a,b)=>a-b),i=Math.floor(s.length/2);return s.length%2?s[i]:(s[i-1]+s[i])/2;};
// 30분 단위 반올림.
const round30=m=>Math.round(m/30)*30;

// 정규 방송 시간 문장. 자료가 부족(정규 요일이 하나도 없음)하면 null.
// 끝 시각은 시작 + max(30분, 길이 중앙값). 자정을 넘기면 "다음 날 ..." 로 표시되도록 start 를 1440 미만으로 되돌리고 end 를 같은 만큼 이동.
// 최근 4주 기록으로 정규 방송 시간을 문장으로 만듭니다. 자료가 부족하면 null.
export function autoRegularSchedule(slots,now=Date.now()){
  const recent=(Array.isArray(slots)?slots:[]).filter(s=>s&&now-s.start<=AUTO_WINDOW_DAYS*DAY&&s.end-s.start>=AUTO_MIN_MINUTES*60000);
  const byDay=new Map();
  for(const s of recent){
    const local=new Date(s.start+KST),day=local.getUTCDay();
    let start=local.getUTCHours()*60+local.getUTCMinutes();
    if(start<6*60)start+=1440; // 새벽 0~6시 시작은 전날 밤 방송이 이어진 것처럼 계산해 중간값이 흔들리지 않게 함
    if(!byDay.has(day))byDay.set(day,[]);
    byDay.get(day).push({start,minutes:(s.end-s.start)/60000});
  }
  const groups=new Map();
  for(const day of ORDER){
    const list=byDay.get(day);if(!list||list.length<AUTO_MIN_PER_DAY)continue;
    const start=round30(median(list.map(x=>x.start))),end=start+Math.max(30,round30(median(list.map(x=>x.minutes))));
    const startMin=start>=1440?start-1440:start,endMin=end-(start-startMin);
    const label=`${koreanClock(startMin)}~${koreanClock(endMin)}`;
    if(!groups.has(label))groups.set(label,[]);
    groups.get(label).push(day);
  }
  if(!groups.size)return null;
  return [...groups].map(([label,days])=>`${days.length===7?'매일':'매주 '+days.map(d=>WEEKDAYS[d]).join('·')} ${label}`).join(' / ');
}

// 다음 정규 방송 시각 계산. 오늘부터 35일 앞까지 각 정규 요일을 훑어 "지금 이후에서 가장 이른 날짜"를 선택. offDays 에 있는 날은 건너뜀.
// 반환 {at(ms), day("수"), clock("밤 10시")} 또는 null. day 는 "실제 시작한 날" 기준이라 새벽 시작 방송은 시작한 요일로 표시됩니다.
// 자동으로 알아낸 정규 요일·시작 시각으로 '다음 정규 방송'이 언제인지 계산합니다. 자료가 부족하면 null.
// 반환: {at: 시작 시각(ms), day: '수', clock: '밤 10시'}
// offDays: 휴방일('YYYY-MM-DD') 목록 · 그날 방송은 건너뛰고 그다음 정규 방송을 찾습니다.
export function nextRegularBroadcast(slots,now=Date.now(),{offDays=[]}={}){
  const recent=(Array.isArray(slots)?slots:[]).filter(s=>s&&now-s.start<=AUTO_WINDOW_DAYS*DAY&&s.end-s.start>=AUTO_MIN_MINUTES*60000);
  const byDay=new Map();
  for(const s of recent){
    const local=new Date(s.start+KST),day=local.getUTCDay();
    let start=local.getUTCHours()*60+local.getUTCMinutes();if(start<6*60)start+=1440;
    if(!byDay.has(day))byDay.set(day,[]);byDay.get(day).push(start);
  }
  const local=new Date(now+KST),todayStart=Date.UTC(local.getUTCFullYear(),local.getUTCMonth(),local.getUTCDate())-KST;
  let best=null;
  for(const [day,starts] of byDay){
    if(starts.length<AUTO_MIN_PER_DAY)continue;
    const rounded=round30(median(starts)),start=rounded>=1440?rounded-1440:rounded; // 요일은 실제 시작한 날 기준
    for(let ahead=0;ahead<=35;ahead++){
      const date=new Date(todayStart+ahead*DAY+KST);
      if(date.getUTCDay()!==day||offDays.includes(date.toISOString().slice(0,10)))continue;
      const at=todayStart+ahead*DAY+start*60000;
      if(at>now&&(!best||at<best.at))best={at,day:WEEKDAYS[day],clock:koreanClock(start)};
    }
  }
  return best;
}
// 남은 시간을 사람이 읽는 문장으로: "2일 3시간" / "5시간 20분" / "15분". 최소 1분, 일 단위일 때는 분 생략.
export function untilText(ms){
  const minutes=Math.max(1,Math.round(ms/60000)),days=Math.floor(minutes/1440),hours=Math.floor(minutes%1440/60),mins=minutes%60;
  if(days)return `${days}일${hours?` ${hours}시간`:''}`;
  if(hours)return `${hours}시간${mins?` ${mins}분`:''}`;
  return `${mins}분`;
}
