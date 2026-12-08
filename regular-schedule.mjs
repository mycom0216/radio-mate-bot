// 봇이 연결돼 있던 방송 기록(시작·끝 시각)으로 DJ의 정규 방송 시간을 자동으로 알아냅니다.
// DJ가 !정규시간 설정으로 직접 정한 값이 있으면 그것을 먼저 씁니다. (core.mjs regularScheduleReply)
const DAY=86400000,KST=9*3600000;
export const SLOT_KEEP_DAYS=35;      // 방송 기록 보관 기간
export const AUTO_WINDOW_DAYS=28;    // 정규시간 계산에 쓰는 최근 기간 (4주)
export const AUTO_MIN_MINUTES=30;    // 이보다 짧은 방송은 정규 방송으로 보지 않음
export const AUTO_MIN_PER_DAY=2;     // 같은 요일에 최근 4주 동안 이만큼은 방송해야 정규 요일
const WEEKDAYS=['일','월','화','수','목','금','토'],ORDER=[1,2,3,4,5,6,0];

// 방송 한 번(시작~끝)을 기록합니다. 오래된 기록과 너무 많은 기록은 지웁니다.
export function recordLiveSlot(r,start,end){
  if(!(end-start>=AUTO_MIN_MINUTES*60000))return;
  r.liveSlots=(Array.isArray(r.liveSlots)?r.liveSlots:[]).filter(s=>s&&end-s.start<SLOT_KEEP_DAYS*DAY);
  r.liveSlots.push({start,end});
  if(r.liveSlots.length>120)r.liveSlots=r.liveSlots.slice(-120);
}

// 한국 시간 '분'(0~1439 또는 다음 날이면 1440 이상)을 "밤 10시 30분"처럼 바꿉니다.
export function koreanClock(minutes){
  if(minutes===1440)return '자정';
  const next=minutes>1440,m=((minutes%1440)+1440)%1440,h=Math.floor(m/60),mm=m%60;
  const part=h<6?'새벽':h<12?'오전':h===12?'낮':h<18?'오후':h<21?'저녁':'밤';
  const h12=h===0?12:h>12?h-12:h;
  return `${next&&h>=6?'다음 날 ':''}${part} ${h12}시${mm?` ${mm}분`:''}`;
}
const median=list=>{const s=[...list].sort((a,b)=>a-b),i=Math.floor(s.length/2);return s.length%2?s[i]:(s[i-1]+s[i])/2;};
const round30=m=>Math.round(m/30)*30;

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
export function untilText(ms){
  const minutes=Math.max(1,Math.round(ms/60000)),days=Math.floor(minutes/1440),hours=Math.floor(minutes%1440/60),mins=minutes%60;
  if(days)return `${days}일${hours?` ${hours}시간`:''}`;
  if(hours)return `${hours}시간${mins?` ${mins}분`:''}`;
  return `${mins}분`;
}
