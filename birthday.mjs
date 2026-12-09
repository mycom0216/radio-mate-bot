// ==============================================================================
// birthday.mjs : 청취자 생일 축하 (!생일 12-25)
// ==============================================================================
// 청취자 관점: "!생일 12-25" 로 등록하면, 생일 당일(KST) 처음 채팅하거나 입장할 때 봇이 딱 한 번 축하합니다.
// 방 상태 r 필드: r.birthdays[청취자ID] = {md:'12-25', name, greeted:'2026-12-25'}
//   - md: 월-일만 저장(연도는 받지 않음 - 개인정보 최소화)
//   - greeted: 마지막으로 축하한 KST 날짜. 같은 날 중복 축하 방지.
// 호출 위치: core.mjs 의 !생일 처리(parseBirthday, setBirthday), 입장/채팅 처리(birthdayGreeting),
//           오늘 생일자 안내(birthdaysToday).
// 청취자 생일: !생일 12-25 로 등록하면 그날 처음 채팅하거나 입장할 때 봇이 한 번 축하합니다.
// 연도는 받지 않고 월·일만 저장합니다. (r.birthdays[청취자ID] = {md:'12-25', name, greeted:'2026-12-25'})
// 방당 등록 가능한 최대 인원(2000명). 무한 증가로 저장 파일이 커지는 것 방지.
export const BIRTHDAY_MAX=2000;
// 월별 최대 일수. 2월은 29일까지 허용(윤년생을 받아야 하므로 연도 없이 29일 허용).
const DAYS=[31,29,31,30,31,30,31,31,30,31,30,31];
// KST = UTC+9 오프셋(ms).
const KST=9*3600000;
// KST 날짜 YYYY-MM-DD.
const kstDay=now=>new Date(now+KST).toISOString().slice(0,10);
// 윤년 판정(4로 나누어떨어지고, 100의 배수는 제외하되 400의 배수는 윤년).
const isLeap=year=>year%4===0&&(year%100!==0||year%400===0);

// 생일 입력 -> "MM-DD". 허용: 12-25 / 12/25 / 12.25 / 1225(숫자 4자리) / 12월 25일. 공백 무시.
// 없는 날짜(2/30, 13월 등)는 null. 단 2/29 는 허용.
// "12-25", "12/25", "12.25", "1225", "12월 25일" → '12-25' (잘못된 날짜면 null)
export function parseBirthday(text){
  const t=String(text??'').trim().replace(/\s+/gu,'');
  const m=/^(\d{1,2})(?:[-/.]|월)(\d{1,2})일?$/u.exec(t)||/^(\d{2})(\d{2})$/u.exec(t);
  if(!m)return null;
  const month=Number(m[1]),day=Number(m[2]);
  if(month<1||month>12||day<1||day>DAYS[month-1])return null;
  return `${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
}
// "12-25" -> "12월 25일" 표시용.
export const birthdayLabel=md=>{const [m,d]=md.split('-').map(Number);return `${m}월 ${d}일`;};

// 오늘 축하해야 할 월-일 목록. 2월 29일생은 윤년이 아닌 해에는 2월 28일에 축하(목록에 02-29 를 추가).
// 오늘(한국 날짜) 생일인 월·일 목록. 2월 29일생은 윤년이 아니면 2월 28일에 축하합니다.
export function todayBirthdays(now){
  const day=kstDay(now),md=day.slice(5),list=[md];
  if(md==='02-28'&&!isLeap(Number(day.slice(0,4))))list.push('02-29');
  return list;
}

// 생일 저장. md 가 null 이면 삭제. 인원 한도(2000명)를 넘기면 Error(이미 등록된 사람의 수정은 허용).
// 생일(md)이 바뀌면 greeted 를 지워 새 생일에 다시 축하할 수 있게 하고, 같으면 기존 greeted 유지.
export function setBirthday(r,user,md){
  r.birthdays??={};
  const id=String(user.id);
  if(md===null){delete r.birthdays[id];return;}
  if(!Object.hasOwn(r.birthdays,id)&&Object.keys(r.birthdays).length>=BIRTHDAY_MAX)throw Error('생일을 더 등록할 수 없어요. (방송당 최대 2,000명)');
  r.birthdays[id]={md,name:String(user.nickname||r.birthdays[id]?.name||'청취자').slice(0,30),greeted:r.birthdays[id]?.md===md?r.birthdays[id].greeted:undefined};
}

// 오늘 생일이고 오늘 아직 축하하지 않았으면 축하 문구를 반환하며 greeted 를 오늘로 기록(호출 자체가 상태를 바꿈). 아니면 null.
// 오늘 생일인 청취자가 오늘 처음 보이면 축하 문구를 돌려주고 '오늘 축하함'으로 표시합니다. 아니면 null.
export function birthdayGreeting(r,user,now){
  const entry=r.birthdays?.[String(user?.id)];
  if(!entry||!todayBirthdays(now).includes(entry.md))return null;
  const day=kstDay(now);if(entry.greeted===day)return null;
  entry.greeted=day;
  if(user.nickname)entry.name=String(user.nickname).slice(0,30);
  return `🎂 ${entry.name}님 생일 축하해요! 오늘 하루 행복한 일만 가득하길 바라요 ♡ 다 같이 축하해 주세요 🎉`;
}

// 오늘 생일인 사람들의 이름 목록(대시보드/안내용).
export function birthdaysToday(r,now){
  const today=todayBirthdays(now);
  return Object.values(r.birthdays||{}).filter(entry=>today.includes(entry.md)).map(entry=>entry.name);
}
