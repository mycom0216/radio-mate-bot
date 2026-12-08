// DJ 방송 도구: 타이머(!타이머)와 휴방일(!휴방).
import {parseBirthday} from './birthday.mjs';

const DAY=86400000,KST=9*3600000;
const kstDay=now=>new Date(now+KST).toISOString().slice(0,10);

// ───────── 타이머 ─────────
// r.timers = [{id, at, memo, minutes}] · 방송 중일 때 시간이 되면 봇이 "⏰ 타이머 끝!"을 채팅으로 알립니다.
export const TIMER_MAX=5;
export const TIMER_MIN_MS=30000,TIMER_MAX_MS=3*3600000;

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
export function durationText(ms){
  const total=Math.max(1,Math.round(ms/1000)),h=Math.floor(total/3600),m=Math.floor(total%3600/60),s=total%60;
  return [h?`${h}시간`:'',m?`${m}분`:'',s&&!h?`${s}초`:''].filter(Boolean).join(' ')||'0초';
}
export function addTimer(r,ms,memo,now,id){
  if(ms<TIMER_MIN_MS||ms>TIMER_MAX_MS)throw Error('타이머는 30초부터 3시간까지 맞출 수 있어요.');
  r.timers=(Array.isArray(r.timers)?r.timers:[]).filter(t=>t.at>now);
  if(r.timers.length>=TIMER_MAX)throw Error(`타이머는 한 번에 ${TIMER_MAX}개까지예요. !타이머 취소 로 정리해 주세요.`);
  const timer={id,at:now+ms,memo};
  r.timers.push(timer);r.timers.sort((a,b)=>a.at-b.at);
  return timer;
}
// 시간이 된 타이머를 목록에서 빼서 돌려줍니다.
export function takeDueTimers(r,now){
  if(!Array.isArray(r.timers)||!r.timers.length)return [];
  const due=r.timers.filter(t=>t.at<=now);
  if(due.length)r.timers=r.timers.filter(t=>t.at>now);
  return due;
}
export function timerDoneText(timer){return timer.memo?`⏰ 타이머 끝! ${timer.memo}`:'⏰ 타이머 끝!';}
export function timerList(r,now){
  const list=(Array.isArray(r.timers)?r.timers:[]).filter(t=>t.at>now);
  if(!list.length)return '진행 중인 타이머가 없어요. 예: !타이머 10분 노래 끝';
  return '⏰ 타이머\n'+list.map((t,i)=>`${i+1}. ${durationText(t.at-now)} 남음${t.memo?` · ${t.memo}`:''}`).join('\n');
}
export function cancelTimers(r,which){
  const list=Array.isArray(r.timers)?r.timers:[];
  if(!which){const n=list.length;r.timers=[];return n;}
  const index=Number(which)-1;
  if(!Number.isInteger(index)||index<0||index>=list.length)throw Error('취소할 타이머 번호를 확인해 주세요. (!타이머 로 목록 보기)');
  list.splice(index,1);return 1;
}

// ───────── 휴방일 ─────────
// r.offDays = ['2026-12-10', ...] (한국 날짜) · !다음방송·!정규시간 안내에서 이 날은 건너뛰고 휴방이라고 알려 줍니다.
export const OFF_MAX=30;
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
export function upcomingOffDays(r,now){
  const today=kstDay(now);
  return (Array.isArray(r.offDays)?r.offDays:[]).filter(day=>day>=today).sort();
}
export function addOffDay(r,day,now){
  const list=upcomingOffDays(r,now);
  if(!list.includes(day)){if(list.length>=OFF_MAX)throw Error(`휴방일은 ${OFF_MAX}개까지 등록할 수 있어요.`);list.push(day);list.sort();}
  r.offDays=list;
}
export function removeOffDay(r,day,now){
  const list=upcomingOffDays(r,now),had=list.includes(day);
  r.offDays=list.filter(d=>d!==day);return had;
}
export function offDayLabel(day){
  const date=new Date(day+'T00:00:00Z'),w='일월화수목금토'[date.getUTCDay()];
  return `${date.getUTCMonth()+1}월 ${date.getUTCDate()}일(${w})`;
}
// 앞으로 7일 안의 휴방일 안내 한 줄 (없으면 '')
export function offDayNotice(r,now){
  const soon=upcomingOffDays(r,now).filter(day=>Date.parse(day+'T00:00:00Z')-KST-now<7*DAY);
  return soon.length?`🌙 휴방: ${soon.map(offDayLabel).join(', ')}`:'';
}
