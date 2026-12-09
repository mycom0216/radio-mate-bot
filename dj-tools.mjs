// ==============================================================================
// dj-tools.mjs : DJ 방송 도구 - 타이머(!타이머)와 휴방일(!휴방)
// ==============================================================================
// [타이머] 방 상태 r.timers = [{id, at(울릴 시각 ms), memo}] (at 오름차순)
//   "!타이머 10분 노래 끝", "!타이머 1시간 30분", "!타이머 90초" -> 방송 중 시간이 되면 봇이 "⏰ 타이머 끝!" 안내.
//   규칙: 30초 ~ 3시간, 동시에 최대 5개, 메모 최대 50자.
// [휴방일] 방 상태 r.offDays = ['2026-12-10', ...] (KST 날짜, 오름차순, 최대 30개, 지난 날짜는 자동 정리)
//   "!휴방 내일", "!휴방 12월 10일" -> !다음방송 / !정규시간 안내에서 그날을 건너뛰고 휴방 안내.
// 호출 위치: core.mjs 의 명령 처리와 주기 처리(takeDueTimers 로 시간이 된 타이머 확인), regular-schedule.mjs 와 함께 사용.
// DJ 방송 도구: 타이머(!타이머)와 휴방일(!휴방).
import {parseBirthday} from './birthday.mjs';

// 하루(ms), KST 오프셋(ms).
const DAY=86400000,KST=9*3600000;
// KST 날짜 YYYY-MM-DD.
const kstDay=now=>new Date(now+KST).toISOString().slice(0,10);

// ───────── 타이머 ─────────
// r.timers = [{id, at, memo, minutes}] · 방송 중일 때 시간이 되면 봇이 "⏰ 타이머 끝!"을 채팅으로 알립니다.
// 타이머 최대 5개, 시간 범위 30초 ~ 3시간.
export const TIMER_MAX=5;
export const TIMER_MIN_MS=30000,TIMER_MAX_MS=3*3600000;

// 타이머 입력 파싱. 맨 앞에서 "숫자+(시간|분|초)" 조각을 반복해서 모두 더하고, 남은 글자는 메모(50자)로 봅니다.
// 예: "1시간 30분 휴식" -> {ms:5400000, memo:"휴식"} / "5분 노래 끝" -> {ms:300000, memo:"노래 끝"}
// 시간 표현이 하나도 없으면 null. 범위 검사는 addTimer 가 합니다.
// "10분", "1시간 30분", "90초", "5분 노래 끝" → {ms, memo} · 시간 표현이 없으면 null
export function parseTimer(text){
  let rest=String(text??'').trim(),ms=0,matched=false;
  for(;;){
    const m=/^(\d{1,4})\s*(시간|분|초)\s*/u.exec(rest);
    if(!m)break;
    matched=true;ms+=Number(m[1])*(m[2]==='시간'?3600000:m[2]==='분'?60000:1000);rest=rest.slice(m[0].length);
  }
  if(!matched)return null;
  return {ms,memo:[...rest.trim()].slice(0,50).join('')};
}
// 밀리초 -> "1시간 30분" / "1분 30초". 초는 1시간 미만일 때만 표시. 반올림해 최소 1초.
export function durationText(ms){
  const total=Math.max(1,Math.round(ms/1000)),h=Math.floor(total/3600),m=Math.floor(total%3600/60),s=total%60;
  return [h?`${h}시간`:'',m?`${m}분`:'',s&&!h?`${s}초`:''].filter(Boolean).join(' ')||'0초';
}
// 타이머 추가 후 반환. 범위(30초~3시간) 밖이면 Error. 이미 울린 타이머는 정리하고 5개 한도를 검사, 울릴 시각 순으로 정렬.
export function addTimer(r,ms,memo,now,id){
  if(ms<TIMER_MIN_MS||ms>TIMER_MAX_MS)throw Error('타이머는 30초부터 3시간까지 맞출 수 있어요.');
  r.timers=(Array.isArray(r.timers)?r.timers:[]).filter(t=>t.at>now);
  if(r.timers.length>=TIMER_MAX)throw Error(`타이머는 한 번에 ${TIMER_MAX}개까지예요. !타이머 취소 로 정리해 주세요.`);
  const timer={id,at:now+ms,memo};
  r.timers.push(timer);r.timers.sort((a,b)=>a.at-b.at);
  return timer;
}
// 시간이 된(at <= now) 타이머를 목록에서 빼고 배열로 반환. 주기 처리에서 호출해 안내 메시지를 만듭니다.
// 시간이 된 타이머를 목록에서 빼서 돌려줍니다.
export function takeDueTimers(r,now){
  if(!Array.isArray(r.timers)||!r.timers.length)return [];
  const due=r.timers.filter(t=>t.at<=now);
  if(due.length)r.timers=r.timers.filter(t=>t.at>now);
  return due;
}
// 타이머 종료 안내 문구(메모가 있으면 함께).
export function timerDoneText(timer){return timer.memo?`⏰ 타이머 끝! ${timer.memo}`:'⏰ 타이머 끝!';}
// 진행 중인 타이머 목록(남은 시간 + 메모). 없으면 사용 예 안내.
export function timerList(r,now){
  const list=(Array.isArray(r.timers)?r.timers:[]).filter(t=>t.at>now);
  if(!list.length)return '진행 중인 타이머가 없어요. 예: !타이머 10분 노래 끝';
  return '⏰ 타이머\n'+list.map((t,i)=>`${i+1}. ${durationText(t.at-now)} 남음${t.memo?` · ${t.memo}`:''}`).join('\n');
}
// 타이머 취소. which 가 없으면 전부, 있으면 그 번호(1부터)만. 번호가 범위 밖이면 Error. 반환: 취소한 개수.
export function cancelTimers(r,which){
  const list=Array.isArray(r.timers)?r.timers:[];
  if(!which){const n=list.length;r.timers=[];return n;}
  const index=Number(which)-1;
  if(!Number.isInteger(index)||index<0||index>=list.length)throw Error('취소할 타이머 번호를 확인해 주세요. (!타이머 로 목록 보기)');
  list.splice(index,1);return 1;
}

// ───────── 휴방일 ─────────
// r.offDays = ['2026-12-10', ...] (한국 날짜) · !다음방송·!정규시간 안내에서 이 날은 건너뛰고 휴방이라고 알려 줍니다.
// 휴방일 최대 30개.
export const OFF_MAX=30;
// 휴방일 입력 -> KST "YYYY-MM-DD". 오늘/내일/모레 또는 월-일(birthday.mjs 의 parseBirthday 재사용: 12-10, 12/10, 12월 10일 ...).
// 연도를 안 쓰면 올해, 이미 지난 날짜면 내년. 잘못된 날짜면 null.
// 함정: 윤일(2/29)은 선택된 해가 평년이면 Date 가 3월 1일로 넘기므로, 되돌려 읽어 달라지면 null 처리(마지막 줄).
// "오늘", "내일", "모레", "12-10", "12월 10일" → 'YYYY-MM-DD' (지난 날짜면 내년으로) · 잘못된 날짜면 null
export function parseOffDay(text,now){
  const t=String(text??'').trim(),today=kstDay(now);
  const shift={오늘:0,내일:1,모레:2}[t];
  if(shift!==undefined)return kstDay(now+shift*DAY);
  const md=parseBirthday(t);if(!md)return null;
  let year=Number(today.slice(0,4));
  if(`${year}-${md}`<today)year++;
  const date=`${year}-${md}`;
  return Number.isNaN(Date.parse(date+'T00:00:00Z'))||new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date?null:date; // 평년 2월 29일 등
}
// 오늘 이후(오늘 포함) 휴방일만 오름차순으로. 문자열 비교가 날짜 순서와 같아서 단순 sort 로 충분(YYYY-MM-DD).
export function upcomingOffDays(r,now){
  const today=kstDay(now);
  return (Array.isArray(r.offDays)?r.offDays:[]).filter(day=>day>=today).sort();
}
// 휴방일 추가(중복이면 무시). 30개 초과면 Error. 이때 지난 날짜도 함께 정리됩니다.
export function addOffDay(r,day,now){
  const list=upcomingOffDays(r,now);
  if(!list.includes(day)){if(list.length>=OFF_MAX)throw Error(`휴방일은 ${OFF_MAX}개까지 등록할 수 있어요.`);list.push(day);list.sort();}
  r.offDays=list;
}
// 휴방일 삭제. 있었으면 true.
export function removeOffDay(r,day,now){
  const list=upcomingOffDays(r,now),had=list.includes(day);
  r.offDays=list.filter(d=>d!==day);return had;
}
// "12월 10일(목)" 형태 표시. 요일은 UTC 자정 기준 날짜로 계산(날짜 문자열이 이미 KST 기준이라 어긋나지 않음).
export function offDayLabel(day){
  const date=new Date(day+'T00:00:00Z'),w='일월화수목금토'[date.getUTCDay()];
  return `${date.getUTCMonth()+1}월 ${date.getUTCDate()}일(${w})`;
}
// 앞으로 7일 이내 휴방일을 한 줄로. 해당 날짜의 KST 자정(= UTC 자정 - 9시간)과 now 를 비교합니다. 없으면 "".
// 앞으로 7일 안의 휴방일 안내 한 줄 (없으면 '')
export function offDayNotice(r,now){
  const soon=upcomingOffDays(r,now).filter(day=>Date.parse(day+'T00:00:00Z')-KST-now<7*DAY);
  return soon.length?`🌙 휴방: ${soon.map(offDayLabel).join(', ')}`:'';
}
