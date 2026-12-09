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

// ── 재미 명령: !로또 · !랜덤 · !건배 · !굿나잇 · !명언 ──
// 로또 번호 6개(1~45, 중복 없음, 작은 수부터). int(a,b)는 a 이상 b 이하의 정수를 돌려주는 함수입니다.
export function lottoNumbers(int){
  const pool=Array.from({length:45},(_,i)=>i+1);
  for(let i=0;i<6;i++){const j=int(i,44);[pool[i],pool[j]]=[pool[j],pool[i]];}
  return pool.slice(0,6).sort((a,b)=>a-b);
}
// '!랜덤 100' → 1~100, '!랜덤 5 10' → 5~10
export const RANDOM_LIMIT=1000000000;
export function parseRange(input){
  const nums=String(input||'').trim().split(/[\s~,-]+/u).filter(Boolean);
  if(!nums.length||nums.length>2||!nums.every(x=>/^\d{1,10}$/u.test(x)))throw Error('사용법: !랜덤 100 (1~100) 또는 !랜덤 5 10 (5~10)');
  const [min,max]=nums.length===1?[1,+nums[0]]:[+nums[0],+nums[1]];
  if(min>=max)throw Error('앞 숫자가 뒤 숫자보다 작아야 해요. 예: !랜덤 5 10');
  if(max>RANDOM_LIMIT)throw Error('숫자는 10억 이하로 정해 주세요.');
  return {min,max};
}
export const GOODNIGHTS=['오늘도 수고했어요. 좋은 꿈 꿔요 🌙','푹 자고 내일 또 만나요 😴','따뜻한 이불 덮고 편히 쉬어요 🛌','오늘 하루도 고생 많았어요. 잘 자요 ⭐','꿈속에서도 라디오 들어 줄 거죠? 잘 자요 💤'];
export const QUOTES=['천 리 길도 한 걸음부터예요.','오늘 할 수 있는 일을 내일로 미루지 말아요.','실패는 성공의 어머니라고 하잖아요.','웃는 얼굴에 복이 와요.','시작이 반이에요.','늦었다고 생각할 때가 가장 빠를 때예요.','작은 습관이 큰 변화를 만들어요.','쉬어 가도 괜찮아요. 멈추는 게 아니니까요.','오늘의 나는 어제의 나보다 한 뼘 더 자랐어요.','좋은 말 한마디가 천 냥 빚도 갚아요.','비 온 뒤에 땅이 굳어요.','포기하지 않으면 길이 보여요.','지금 이 순간이 가장 소중한 시간이에요.','모든 큰 나무도 작은 씨앗에서 시작했어요.','노력은 배신하지 않아요.','행복은 멀리 있지 않아요. 지금 듣는 노래 속에도 있어요.','힘들 땐 잠깐 하늘을 올려다봐요.','오늘 하루도 잘 버틴 당신, 정말 멋져요.','걱정의 대부분은 일어나지 않아요.','좋아하는 노래 한 곡이 하루를 바꿔요.'];

// ── 신청곡 기록 통계(!인기곡 · !신청왕)와 청취자 인사(!하이파이브 · !축하) ──
// songHistory: 최근 재생을 마친 곡들([{title,user,name,...}], 최대 100곡)
const songKey=s=>String(s?.title||'').toLowerCase().replace(/\s+/gu,'');
export function popularSongs(history,limit=5){
  const map=new Map();
  for(const s of history||[]){const key=songKey(s);if(!key)continue;const e=map.get(key)??{title:String(s.title).trim(),count:0};e.count++;map.set(key,e);}
  return [...map.values()].sort((a,b)=>b.count-a.count||a.title.localeCompare(b.title)).slice(0,limit);
}
export function topRequesters(history,limit=3){
  const map=new Map();
  for(const s of history||[]){const id=String(s?.user??'');if(!id||!songKey(s))continue;const e=map.get(id)??{name:String(s.name||'청취자'),count:0};e.count++;map.set(id,e);}
  return [...map.values()].sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name)).slice(0,limit);
}
// '@바다님' · '바다' → '바다' (2~20자, 줄바꿈 없음)
export function cleanTarget(input){
  const name=String(input||'').trim().replace(/^@+/u,'').replace(/님$/u,'').trim();
  if(!name||[...name].length>20||/[\r\n]/u.test(name))throw Error('누구에게 보낼지 닉네임을 적어 주세요. 예: !하이파이브 바다');
  return name;
}

// ── 궁합 · 오늘의 기분 · 추천곡 ──
import {createHash} from 'node:crypto';
const norm=name=>String(name||'').trim().replace(/^@+/u,'').replace(/님$/u,'').toLowerCase();
// 두 이름과 날짜로 0~100을 정합니다. 이름 순서와 상관없이 같은 날에는 같은 값입니다. (재미용)
export function compatibility(a,b,day){
  const [x,y]=[norm(a),norm(b)].sort();
  return createHash('sha256').update(`${x}|${y}|${day}`).digest().readUInt32BE(0)%101;
}
export function compatLabel(score){
  return score>=90?'천생연분! 💞':score>=70?'아주 잘 맞아요 💖':score>=50?'꽤 잘 맞아요 😊':score>=30?'노력하면 좋아져요 🌱':'서로 알아 가는 중이에요 🤝';
}
export const MOODS=['신남','좋음','설렘','보통','피곤','우울'];
const MOOD_ICON={신남:'🥳',좋음:'😊',설렘:'💓',보통:'😐',피곤:'😴',우울:'☁️'};
export const moodIcon=m=>MOOD_ICON[m]||'🙂';
export function moodTally(votes){
  const map=new Map();
  for(const m of Object.values(votes||{}))map.set(m,(map.get(m)||0)+1);
  return MOODS.filter(m=>map.has(m)).map(m=>({mood:m,count:map.get(m)})).sort((p,q)=>q.count-p.count||MOODS.indexOf(p.mood)-MOODS.indexOf(q.mood));
}

// ── 오늘의 럭키 · 타로 · 몇시 ──
// 사람(ID)과 날짜가 같으면 하루 동안 같은 결과가 나옵니다. (재미용)
const pick=(seed,list,salt)=>list[createHash('sha256').update(`${seed}|${salt}`).digest().readUInt32BE(0)%list.length];
export const LUCKY_COLORS=['빨강','주황','노랑','초록','하늘색','파랑','보라','분홍','하양','검정'];
export const LUCKY_ITEMS=['이어폰','텀블러','손수건','운동화','볼펜','핸드크림','양말','안경','시계','립밤'];
export function luckyToday(userId,day){
  const seed=`${userId}|${day}`;
  return {color:pick(seed,LUCKY_COLORS,'color'),item:pick(seed,LUCKY_ITEMS,'item'),number:createHash('sha256').update(`${seed}|number`).digest().readUInt32BE(0)%99+1};
}
export const TAROT=[
  ['바보','새로운 시작이 기다리고 있어요. 가볍게 한 걸음 내디뎌 보세요.'],['마법사','하고 싶던 일을 실행에 옮기기 좋은 날이에요.'],['여사제','직감을 믿어 보세요. 조용히 귀 기울이면 답이 보여요.'],
  ['여황제','따뜻한 마음이 주변에 풍요를 가져와요.'],['황제','차분하게 계획을 세우면 안정적으로 풀려요.'],['연인','좋은 사람과 즐거운 소식이 있을 수 있어요.'],
  ['전차','밀고 나가는 힘이 좋은 날, 목표를 향해 달려요.'],['힘','부드러운 마음이 가장 큰 힘이 돼요.'],['은둔자','잠시 혼자만의 시간을 가지면 생각이 맑아져요.'],
  ['운명의 수레바퀴','흐름이 바뀌는 때예요. 변화를 반갑게 맞이해요.'],['절제','무리하지 말고 균형을 맞추면 좋아요.'],['별','희망이 보이는 날, 소원을 떠올려 보세요.'],
  ['달','마음이 조금 흔들려도 괜찮아요. 시간이 지나면 선명해져요.'],['태양','밝고 즐거운 기운이 가득한 하루예요!'],['세계','하나의 마무리와 멋진 성취가 찾아와요.'],
];
export function tarotToday(userId,day){
  const [name,text]=TAROT[createHash('sha256').update(`${userId}|${day}|tarot`).digest().readUInt32BE(0)%TAROT.length];
  return {name,text};
}
// 한국 시간 '오후 3시 07분'
export function kstClock(ms){
  const d=new Date(ms+9*3600000),h=d.getUTCHours(),m=d.getUTCMinutes();
  return `${h<12?'오전':'오후'} ${h%12||12}시 ${String(m).padStart(2,'0')}분`;
}

// ── 날짜 · 새해 · 별명 · 위로 ──
const WEEKDAYS=['일','월','화','수','목','금','토'];
export function kstDateLabel(ms){
  const d=new Date(ms+9*3600000);
  return `${d.getUTCFullYear()}년 ${d.getUTCMonth()+1}월 ${d.getUTCDate()}일 ${WEEKDAYS[d.getUTCDay()]}요일`;
}
// 새해(다음 1월 1일)까지 남은 날수. 1월 1일 당일은 0.
export function daysToNewYear(ms){
  const d=new Date(ms+9*3600000),y=d.getUTCFullYear();
  if(d.getUTCMonth()===0&&d.getUTCDate()===1)return {days:0,year:y};
  return {days:Math.round((Date.UTC(y+1,0,1)-Date.UTC(y,d.getUTCMonth(),d.getUTCDate()))/86400000),year:y+1};
}
export const NICK_ADJ=['졸린','씩씩한','배고픈','반짝이는','느긋한','수줍은','용감한','엉뚱한','포근한','신나는'];
export const NICK_NOUN=['고양이','토끼','다람쥐','펭귄','곰돌이','강아지','여우','햄스터','수달','부엉이'];
export function nicknameToday(userId,day){return `${pick(`${userId}|${day}`,NICK_ADJ,'adj')} ${pick(`${userId}|${day}`,NICK_NOUN,'noun')}`;}
export const COMFORTS=['오늘도 여기까지 온 것만으로 충분히 잘한 거예요.','힘들면 잠깐 쉬어가도 괜찮아요. 천천히 가도 돼요.','당신 이야기를 들어 주는 사람이 여기 있어요.','따뜻한 물 한 잔 마시고 숨을 크게 쉬어 봐요.','내일은 오늘보다 조금 더 가벼울 거예요.','잘하고 있어요. 스스로를 조금만 더 칭찬해 줘요.'];

// ── 연애운 · 금전운 · 건강운 · 박수 · 커피 ──
export const LUCK_KINDS={연애운:'💘',금전운:'💰',건강운:'💪'};
// 사람·날짜·종류가 같으면 하루 동안 같은 점수(1~100)와 한마디가 나옵니다. (재미용)
export function luckScore(userId,day,kind){
  const score=createHash('sha256').update(`${userId}|${day}|${kind}`).digest().readUInt32BE(0)%100+1;
  const note=score>=80?'아주 좋아요!':score>=60?'꽤 좋아요.':score>=40?'무난한 하루예요.':score>=20?'조금 조심해 봐요.':'오늘은 쉬어가요.';
  return {score,note};
}
export const COFFEES=['아이스 아메리카노','따뜻한 라떼','카푸치노','바닐라 라떼','카라멜 마키아토','콜드브루','에스프레소','밀크티','녹차 라떼','유자차'];

// ── 신청곡 중복 안내 · 방송 마무리 ──
export const RECENT_SONG_MS=3*3600000;
// 최근 3시간 안에 이미 재생된 곡이면 안내 문구(앞에 ' ⚠ '), 아니면 ''.
export function recentPlayNote(history,song,now,windowMs=RECENT_SONG_MS){
  const key=songKey({title:song?.title});if(!key)return '';
  const hit=[...(history||[])].reverse().find(x=>songKey(x)===key&&Number.isFinite(x.completedAt)&&now-x.completedAt<=windowMs&&now>=x.completedAt);
  if(!hit)return '';
  const min=Math.max(1,Math.round((now-hit.completedAt)/60000));
  return ` ⚠ 이 곡은 ${min<60?`${min}분`:`${Math.floor(min/60)}시간 ${min%60}분`} 전에 이미 나왔어요.`;
}
// 방송 마무리 인사: 중요한 순서대로 이어 붙이다가 길이 제한(200자)을 넘으면 뒤쪽을 뺍니다.
export function closingText(parts,limit=200){
  let out='';for(const p of parts.filter(Boolean)){const next=out?`${out} | ${p}`:p;if([...next].length>limit)break;out=next;}
  return out;
}
export const CLOSING_RE=/(오늘\s*방송\s*(은|도)?\s*(여기까지|여기서\s*마칠|마칠게|마무리)|방송\s*(이제\s*)?(마칠게|마칠께|종료할게|끝낼게|끝낼께)|이만\s*방송\s*(마칠|종료|끝))/u;

// ── 출석 기념일 · 지난 방송 기록 ──
export const ATTEND_MILESTONES=[7,14,30,50,100,200,365];
export function attendanceMilestone(streak){return ATTEND_MILESTONES.includes(streak)?` · 🎉 ${streak}일 연속 출석! 정말 대단해요`:'';}
// 한국 시간 'MM/DD HH:MM'
export function kstStamp(ms){const d=new Date(ms+9*3600000),p=v=>String(v).padStart(2,'0');return `${p(d.getUTCMonth()+1)}/${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;}
export const BROADCAST_LOG_MAX=30,BROADCAST_LOG_MIN_MINUTES=3;
// 방송이 끝나면 요약을 r.broadcastLogs 에 남깁니다. 같은 방송(시작 시각이 같음)은 덮어쓰고, 3분보다 짧은 연결은 기록하지 않아요.
export function saveBroadcastLog(r,entry){
  if(!entry||entry.minutes<BROADCAST_LOG_MIN_MINUTES)return false;
  const list=(r.broadcastLogs||[]).filter(x=>x.start!==entry.start);
  r.broadcastLogs=[entry,...list].sort((a,b)=>b.start-a.start).slice(0,BROADCAST_LOG_MAX);
  return true;
}
export function broadcastLogLine(log,i){
  return `${i+1}. ${kstStamp(log.start)} · ${log.minutes}분 · 신청 ${log.requests}곡 · 후원 ${log.donations}건${log.attended?` · 출석 ${log.attended}명`:''}`;
}
