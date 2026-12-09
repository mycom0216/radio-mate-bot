// 방송 중에 쓰는 작은 도구들: 디데이(!디데이), 골라줘(!골라줘), 동전(!동전), 응원(!응원).
const kstDay=ms=>new Date(ms+9*3600000).toISOString().slice(0,10); // 한국 시간 날짜
export const DDAY_MAX=5,DDAY_NAME_MAX=20,PICK_MIN=2,PICK_MAX=10,PICK_LEN=20;
const DAY=86400000;
// 한국 시간 날짜(YYYY-MM-DD) → 일수(UTC 자정 기준)
const dayNumber=day=>Date.UTC(+day.slice(0,4),+day.slice(5,7)-1,+day.slice(8,10))/DAY;
const valid=(y,m,d)=>{const t=new Date(Date.UTC(y,m-1,d));return t.getUTCFullYear()===y&&t.getUTCMonth()===m-1&&t.getUTCDate()===d;};
const pad=x=>String(x).padStart(2,'0');
// '2027-01-01' · '2027/1/1' · '2027.1.1' · '1-1'·'1/1'(다가오는 그 날짜) · '1월 1일' → 'YYYY-MM-DD' (없으면 null)
export function parseDday(input,now){
  const text=String(input||'').trim();
  let m=/^(\d{4})[-/.]\s*(\d{1,2})[-/.]\s*(\d{1,2})$/u.exec(text);
  if(m){const[y,mo,d]=[+m[1],+m[2],+m[3]];return valid(y,mo,d)?`${y}-${pad(mo)}-${pad(d)}`:null;}
  m=/^(\d{1,2})(?:[-/.]|\s*월\s*)(\d{1,2})\s*일?$/u.exec(text);
  if(!m)return null;
  const[mo,d]=[+m[1],+m[2]],today=kstDay(now),year=+today.slice(0,4);
  for(const y of [year,year+1]){if(valid(y,mo,d)){const day=`${y}-${pad(mo)}-${pad(d)}`;if(day>=today)return day;}}
  return null;
}
export function ddayLabel(day,now){
  const diff=dayNumber(day)-dayNumber(kstDay(now));
  return diff>0?`D-${diff}`:diff===0?'D-DAY 🎉':`D+${-diff}`;
}
export function ddayLines(list,now){return list.map((x,i)=>`${i+1}. ${x.name} ${ddayLabel(x.day,now)} (${x.day})`);}
// '!골라줘 치킨 피자 족발' 또는 '치킨, 피자, 족발' → ['치킨','피자','족발']
export function parsePicks(input){
  const text=String(input||'').trim();
  const parts=(/[,，、/]/u.test(text)?text.split(/[,，、/]/u):text.split(/\s+/u)).map(x=>x.trim()).filter(Boolean);
  const unique=[...new Set(parts)];
  if(unique.length<PICK_MIN)throw Error('사용법: !골라줘 치킨 피자 족발 (2~10개, 띄어쓰기나 쉼표로 구분)');
  if(unique.length>PICK_MAX)throw Error(`고를 거리는 최대 ${PICK_MAX}개예요.`);
  if(unique.some(x=>[...x].length>PICK_LEN))throw Error(`한 항목은 ${PICK_LEN}자 이내로 적어 주세요.`);
  return unique;
}

// DJ 안내 카드: DJ가 글을 정해 두면 청취자가 !규칙 / !소개 / !링크 로 볼 수 있어요.
export const INFO_CARDS={규칙:'📜 방송 규칙',소개:'🙋 DJ 소개',링크:'🔗 DJ 링크'};
export const INFO_MAX=150;
export function cleanInfo(input){
  const text=String(input||'').replace(/[\r\n\t]+/gu,' ').replace(/\s+/gu,' ').trim();
  if(!text)throw Error('내용을 적어 주세요.');
  if([...text].length>INFO_MAX)throw Error(`내용은 ${INFO_MAX}자 이내로 적어 주세요. (지금 ${[...text].length}자)`);
  return text;
}
