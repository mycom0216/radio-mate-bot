// ==============================================================================
// broadcast-tools.mjs : 방송 중 쓰는 "잔재미 도구 모음" (순수 함수 위주)
// ==============================================================================
// 무엇을 하나
//   청취자/DJ가 채팅으로 쓰는 작은 명령들의 "계산 부분"만 모아 둔 파일입니다.
//   (채팅 파싱 -> 응답 문장 만들기는 core.mjs가 하고, 여기서는 날짜 계산·입력 검증·
//    결정적 난수(해시) 같은 재료만 제공합니다.)
//     !디데이 / !골라줘 / !규칙·!소개·!링크(DJ 안내 카드) / !로또 / !랜덤 / !굿나잇 / !명언
//     !인기곡 / !신청왕 / !하이파이브 / !궁합 / !오늘의기분 / !럭키 / !타로 / !몇시
//     !날짜 / !새해 / !별명 / !위로 / !연애운·!금전운·!건강운 / !커피 / 방송 마무리 인사
//     출석 기념일 문구 / 지난 방송 기록
//
// 방 상태 r 에서 읽고/쓰는 필드
//   - 쓰기: r.broadcastLogs (saveBroadcastLog 한 곳에서만, 최대 30개)
//   - 그 외 함수는 인자(history, votes 등)만 읽고 r 을 바꾸지 않습니다.
//
// 호출 위치
//   core.mjs 상단에서 import 하여 명령 처리 코드가 사용합니다.
//
// 핵심 규칙
//   - 모든 "날짜"는 한국 시간(KST, UTC+9) 기준입니다. Date 에 9시간(9*3600000ms)을 더한 뒤
//     getUTC* / toISOString 으로 읽는 방식으로, 서버가 어느 시간대에 있어도 같은 결과가 나옵니다.
//   - "재미용 운세" 류는 sha256(사람|날짜|종류) 해시를 쓰므로 같은 사람은 하루 동안 같은 결과를 봅니다
//     (명령을 여러 번 쳐도 결과가 바뀌지 않게 하려는 의도).
//   - Spoon 채팅 한 줄은 200자 제한이라 길이를 다루는 함수는 [...text] (코드포인트) 로 글자 수를 셉니다.
// 방송 중에 쓰는 작은 도구들: 디데이(!디데이), 골라줘(!골라줘), 동전(!동전), 응원(!응원).
// KST 날짜 문자열(YYYY-MM-DD). ms(에포크 밀리초)에 9시간을 더해 UTC 로 읽는 것이 핵심입니다.
// 예: 2026-12-31T16:00Z(= KST 2027-01-01 01:00) -> "2027-01-01"
const kstDay=ms=>new Date(ms+9*3600000).toISOString().slice(0,10); // 한국 시간 날짜
// 디데이 최대 개수 5, 이름 최대 20자 / !골라줘 후보 2~10개, 항목당 20자 제한(채팅창 도배 방지).
export const DDAY_MAX=5,DDAY_NAME_MAX=20,PICK_MIN=2,PICK_MAX=10,PICK_LEN=20;
const DAY=86400000;
// 한국 시간 날짜(YYYY-MM-DD) → 일수(UTC 자정 기준)
// "YYYY-MM-DD" -> 1970-01-01 이후 일수. UTC 자정 기준으로만 계산해서 DST/시간대 영향이 없습니다.
const dayNumber=day=>Date.UTC(+day.slice(0,4),+day.slice(5,7)-1,+day.slice(8,10))/DAY;
// 실제 달력에 있는 날짜인지 검사. 2월 30일 같은 입력은 Date 가 3월 2일로 넘겨 버리므로, 되돌려 읽어 같은지 비교합니다.
const valid=(y,m,d)=>{const t=new Date(Date.UTC(y,m-1,d));return t.getUTCFullYear()===y&&t.getUTCMonth()===m-1&&t.getUTCDate()===d;};
// 한 자리 숫자를 두 자리로 (3 -> "03").
const pad=x=>String(x).padStart(2,'0');
// '2027-01-01' · '2027/1/1' · '2027.1.1' · '1-1'·'1/1'(다가오는 그 날짜) · '1월 1일' → 'YYYY-MM-DD' (없으면 null)
// 디데이 날짜 입력을 "YYYY-MM-DD"로 정규화. 해석 불가/없는 날짜면 null.
// - 연도 있는 형식(2027-1-1 등)은 과거 날짜여도 그대로 허용(D+n 으로 표시하려는 용도).
// - 연도 없는 형식(1/1, 1월 1일)은 "오늘 이후(오늘 포함) 가장 가까운 그 날짜"로 올해→내년 순으로 찾습니다.
//   예: 오늘이 2026-12-09 이고 "1/1" -> 2027-01-01, "12/9" -> 2026-12-09, "12/8" -> 2027-12-08
// - now 는 에포크 밀리초.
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
// D-day 표시 문자열. 남은 일수>0 "D-5", 당일 "D-DAY 🎉", 지난 날 "D+3". (둘 다 KST 날짜 기준 일수 차)
export function ddayLabel(day,now){
  const diff=dayNumber(day)-dayNumber(kstDay(now));
  return diff>0?`D-${diff}`:diff===0?'D-DAY 🎉':`D+${-diff}`;
}
// 디데이 목록 -> "1. 이름 D-5 (2027-01-01)" 형태의 줄 배열. list 는 [{name,day}].
export function ddayLines(list,now){return list.map((x,i)=>`${i+1}. ${x.name} ${ddayLabel(x.day,now)} (${x.day})`);}
// '!골라줘 치킨 피자 족발' 또는 '치킨, 피자, 족발' → ['치킨','피자','족발']
// !골라줘 후보 파싱. 쉼표류(, ， 、 /)가 하나라도 있으면 그걸로, 없으면 공백으로 나눕니다(그래서 "치킨 피자"는 후보 2개, "떡 볶이, 피자"는 2개).
// 중복은 제거. 2개 미만/10개 초과/20자 초과면 사용자에게 보여줄 Error 를 던집니다(core 가 잡아 응답).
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
// DJ 안내 카드 종류(명령 이름 -> 제목). DJ가 내용을 저장해 두면 청취자는 !규칙 !소개 !링크 로 조회.
export const INFO_CARDS={규칙:'📜 방송 규칙',소개:'🙋 DJ 소개',링크:'🔗 DJ 링크'};
// 안내 카드 본문 최대 150자 (제목을 붙여도 채팅 200자 안에 들어가도록 여유를 둔 값).
export const INFO_MAX=150;
// 안내 카드 본문 정리: 줄바꿈/탭/연속 공백을 한 칸으로, 앞뒤 공백 제거. 비었거나 150자 초과면 Error.
export function cleanInfo(input){
  const text=String(input||'').replace(/[\r\n\t]+/gu,' ').replace(/\s+/gu,' ').trim();
  if(!text)throw Error('내용을 적어 주세요.');
  if([...text].length>INFO_MAX)throw Error(`내용은 ${INFO_MAX}자 이내로 적어 주세요. (지금 ${[...text].length}자)`);
  return text;
}

// ── 재미 명령: !로또 · !랜덤 · !건배 · !굿나잇 · !명언 ──
// 로또 번호 6개(1~45, 중복 없음, 작은 수부터). int(a,b)는 a 이상 b 이하의 정수를 돌려주는 함수입니다.
// 로또 번호 6개(1~45, 중복 없음, 오름차순). 부분 피셔-예이츠 셔플: 앞 6칸만 무작위 위치와 교환합니다.
// int(a,b)는 엔진이 주는 난수 함수(양끝 포함)라서 테스트에서 고정값을 넣을 수 있습니다.
export function lottoNumbers(int){
  const pool=Array.from({length:45},(_,i)=>i+1);
  for(let i=0;i<6;i++){const j=int(i,44);[pool[i],pool[j]]=[pool[j],pool[i]];}
  return pool.slice(0,6).sort((a,b)=>a-b);
}
// '!랜덤 100' → 1~100, '!랜덤 5 10' → 5~10
// !랜덤 의 상한 10억 (숫자 10자리까지만 받아 정수 오버플로/과도하게 긴 입력 방지).
export const RANDOM_LIMIT=1000000000;
// !랜덤 인자 -> {min,max}. 숫자 1개면 1~N, 2개면 N~M. 구분자는 공백 ~ , - 모두 허용.
// 주의: min>=max 이면 거부(의미 없는 범위), "-"가 구분자라 음수는 지원하지 않습니다.
export function parseRange(input){
  const nums=String(input||'').trim().split(/[\s~,-]+/u).filter(Boolean);
  if(!nums.length||nums.length>2||!nums.every(x=>/^\d{1,10}$/u.test(x)))throw Error('사용법: !랜덤 100 (1~100) 또는 !랜덤 5 10 (5~10)');
  const [min,max]=nums.length===1?[1,+nums[0]]:[+nums[0],+nums[1]];
  if(min>=max)throw Error('앞 숫자가 뒤 숫자보다 작아야 해요. 예: !랜덤 5 10');
  if(max>RANDOM_LIMIT)throw Error('숫자는 10억 이하로 정해 주세요.');
  return {min,max};
}
// !굿나잇 문구 후보
export const GOODNIGHTS=['오늘도 수고했어요. 좋은 꿈 꿔요 🌙','푹 자고 내일 또 만나요 😴','따뜻한 이불 덮고 편히 쉬어요 🛌','오늘 하루도 고생 많았어요. 잘 자요 ⭐','꿈속에서도 라디오 들어 줄 거죠? 잘 자요 💤'];
// !명언 문구 후보
export const QUOTES=['천 리 길도 한 걸음부터예요.','오늘 할 수 있는 일을 내일로 미루지 말아요.','실패는 성공의 어머니라고 하잖아요.','웃는 얼굴에 복이 와요.','시작이 반이에요.','늦었다고 생각할 때가 가장 빠를 때예요.','작은 습관이 큰 변화를 만들어요.','쉬어 가도 괜찮아요. 멈추는 게 아니니까요.','오늘의 나는 어제의 나보다 한 뼘 더 자랐어요.','좋은 말 한마디가 천 냥 빚도 갚아요.','비 온 뒤에 땅이 굳어요.','포기하지 않으면 길이 보여요.','지금 이 순간이 가장 소중한 시간이에요.','모든 큰 나무도 작은 씨앗에서 시작했어요.','노력은 배신하지 않아요.','행복은 멀리 있지 않아요. 지금 듣는 노래 속에도 있어요.','힘들 땐 잠깐 하늘을 올려다봐요.','오늘 하루도 잘 버틴 당신, 정말 멋져요.','걱정의 대부분은 일어나지 않아요.','좋아하는 노래 한 곡이 하루를 바꿔요.'];

// ── 신청곡 기록 통계(!인기곡 · !신청왕)와 청취자 인사(!하이파이브 · !축하) ──
// songHistory: 최근 재생을 마친 곡들([{title,user,name,...}], 최대 100곡)
// 곡 비교용 키: 제목을 소문자로 바꾸고 모든 공백 제거. "Love  Dive"와 "lovedive"를 같은 곡으로 셉니다. 제목이 없으면 "" (집계 제외).
const songKey=s=>String(s?.title||'').toLowerCase().replace(/\s+/gu,'');
// !인기곡: 같은 곡(songKey)별 신청 횟수 상위 limit개 [{title,count}]. 횟수 동점이면 제목 가나다순.
export function popularSongs(history,limit=5){
  const map=new Map();
  for(const s of history||[]){const key=songKey(s);if(!key)continue;const e=map.get(key)??{title:String(s.title).trim(),count:0};e.count++;map.set(key,e);}
  return [...map.values()].sort((a,b)=>b.count-a.count||a.title.localeCompare(b.title)).slice(0,limit);
}
// !신청왕: 사용자(user id)별 신청 횟수 상위 limit개 [{name,count}]. id 가 없거나 제목 없는 항목은 제외, 동점이면 이름순.
export function topRequesters(history,limit=3){
  const map=new Map();
  for(const s of history||[]){const id=String(s?.user??'');if(!id||!songKey(s))continue;const e=map.get(id)??{name:String(s.name||'청취자'),count:0};e.count++;map.set(id,e);}
  return [...map.values()].sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name)).slice(0,limit);
}
// '@바다님' · '바다' → '바다' (2~20자, 줄바꿈 없음)
// !하이파이브 등의 대상 닉네임 정리: 앞의 @, 끝의 "님" 제거. 비었거나 20자 초과, 줄바꿈 포함이면 Error.
export function cleanTarget(input){
  const name=String(input||'').trim().replace(/^@+/u,'').replace(/님$/u,'').trim();
  if(!name||[...name].length>20||/[\r\n]/u.test(name))throw Error('누구에게 보낼지 닉네임을 적어 주세요. 예: !하이파이브 바다');
  return name;
}

// ── 궁합 · 오늘의 기분 · 추천곡 ──
// 이 아래는 해시를 쓰는 "결정적 재미" 함수들이라 import 를 여기서 합니다.
import {createHash} from 'node:crypto';
// 이름 정규화(궁합 계산용): @·"님" 제거, 소문자. "@바다님"과 "바다"를 같은 사람으로 봅니다.
const norm=name=>String(name||'').trim().replace(/^@+/u,'').replace(/님$/u,'').toLowerCase();
// 두 이름과 날짜로 0~100을 정합니다. 이름 순서와 상관없이 같은 날에는 같은 값입니다. (재미용)
// 두 사람 궁합 점수(0~100). 이름을 정렬해 해시하므로 A,B 순서와 무관, 날짜가 같으면 같은 값, 다음 날엔 바뀝니다.
// sha256 앞 4바이트(UInt32)를 101로 나눈 나머지.
export function compatibility(a,b,day){
  const [x,y]=[norm(a),norm(b)].sort();
  return createHash('sha256').update(`${x}|${y}|${day}`).digest().readUInt32BE(0)%101;
}
// 궁합 점수 구간별 한마디 (90+ / 70+ / 50+ / 30+ / 그 미만).
export function compatLabel(score){
  return score>=90?'천생연분! 💞':score>=70?'아주 잘 맞아요 💖':score>=50?'꽤 잘 맞아요 😊':score>=30?'노력하면 좋아져요 🌱':'서로 알아 가는 중이에요 🤝';
}
// !오늘의기분 선택지. moodTally 의 정렬 기준(동점일 때 이 배열 순서)이기도 합니다.
export const MOODS=['신남','좋음','설렘','보통','피곤','우울'];
const MOOD_ICON={신남:'🥳',좋음:'😊',설렘:'💓',보통:'😐',피곤:'😴',우울:'☁️'};
export const moodIcon=m=>MOOD_ICON[m]||'🙂';
// 투표 {사용자id: 기분} -> 많이 나온 순 [{mood,count}]. 0표 기분은 제외, 동점이면 MOODS 순서.
export function moodTally(votes){
  const map=new Map();
  for(const m of Object.values(votes||{}))map.set(m,(map.get(m)||0)+1);
  return MOODS.filter(m=>map.has(m)).map(m=>({mood:m,count:map.get(m)})).sort((p,q)=>q.count-p.count||MOODS.indexOf(p.mood)-MOODS.indexOf(q.mood));
}

// ── 오늘의 럭키 · 타로 · 몇시 ──
// 사람(ID)과 날짜가 같으면 하루 동안 같은 결과가 나옵니다. (재미용)
// seed+salt 해시로 list 에서 하나를 "결정적으로" 고름. salt 를 달리하면 같은 seed 라도 항목별로 독립적인 값이 나옵니다.
const pick=(seed,list,salt)=>list[createHash('sha256').update(`${seed}|${salt}`).digest().readUInt32BE(0)%list.length];
export const LUCKY_COLORS=['빨강','주황','노랑','초록','하늘색','파랑','보라','분홍','하양','검정'];
export const LUCKY_ITEMS=['이어폰','텀블러','손수건','운동화','볼펜','핸드크림','양말','안경','시계','립밤'];
// 오늘의 럭키: 색·물건·숫자(1~99). 사람+날짜가 같으면 하루 동안 고정.
export function luckyToday(userId,day){
  const seed=`${userId}|${day}`;
  return {color:pick(seed,LUCKY_COLORS,'color'),item:pick(seed,LUCKY_ITEMS,'item'),number:createHash('sha256').update(`${seed}|number`).digest().readUInt32BE(0)%99+1};
}
// 타로 카드 [이름, 풀이] 15장
export const TAROT=[
  ['바보','새로운 시작이 기다리고 있어요. 가볍게 한 걸음 내디뎌 보세요.'],['마법사','하고 싶던 일을 실행에 옮기기 좋은 날이에요.'],['여사제','직감을 믿어 보세요. 조용히 귀 기울이면 답이 보여요.'],
  ['여황제','따뜻한 마음이 주변에 풍요를 가져와요.'],['황제','차분하게 계획을 세우면 안정적으로 풀려요.'],['연인','좋은 사람과 즐거운 소식이 있을 수 있어요.'],
  ['전차','밀고 나가는 힘이 좋은 날, 목표를 향해 달려요.'],['힘','부드러운 마음이 가장 큰 힘이 돼요.'],['은둔자','잠시 혼자만의 시간을 가지면 생각이 맑아져요.'],
  ['운명의 수레바퀴','흐름이 바뀌는 때예요. 변화를 반갑게 맞이해요.'],['절제','무리하지 말고 균형을 맞추면 좋아요.'],['별','희망이 보이는 날, 소원을 떠올려 보세요.'],
  ['달','마음이 조금 흔들려도 괜찮아요. 시간이 지나면 선명해져요.'],['태양','밝고 즐거운 기운이 가득한 하루예요!'],['세계','하나의 마무리와 멋진 성취가 찾아와요.'],
];
// 오늘의 타로 1장. 사람+날짜 고정.
export function tarotToday(userId,day){
  const [name,text]=TAROT[createHash('sha256').update(`${userId}|${day}|tarot`).digest().readUInt32BE(0)%TAROT.length];
  return {name,text};
}
// 한국 시간 '오후 3시 07분'
// KST 시각 문구. 12시간제: 0시 -> "오전 12시", 12시 -> "오후 12시" (h%12||12). 분은 두 자리.
export function kstClock(ms){
  const d=new Date(ms+9*3600000),h=d.getUTCHours(),m=d.getUTCMinutes();
  return `${h<12?'오전':'오후'} ${h%12||12}시 ${String(m).padStart(2,'0')}분`;
}

// ── 날짜 · 새해 · 별명 · 위로 ──
// getUTCDay() 인덱스(0=일요일)에 맞춘 요일 이름
const WEEKDAYS=['일','월','화','수','목','금','토'];
// "2026년 12월 9일 수요일" 형태 KST 날짜 문구 (월은 getUTCMonth()가 0부터라 +1).
export function kstDateLabel(ms){
  const d=new Date(ms+9*3600000);
  return `${d.getUTCFullYear()}년 ${d.getUTCMonth()+1}월 ${d.getUTCDate()}일 ${WEEKDAYS[d.getUTCDay()]}요일`;
}
// 새해(다음 1월 1일)까지 남은 날수. 1월 1일 당일은 0.
// 다음 새해(1/1)까지 남은 날수와 맞이할 해 {days,year}. 1월 1일 당일이면 {0, 올해}.
// 예: 2026-12-09 -> {days:23, year:2027}.
export function daysToNewYear(ms){
  const d=new Date(ms+9*3600000),y=d.getUTCFullYear();
  if(d.getUTCMonth()===0&&d.getUTCDate()===1)return {days:0,year:y};
  return {days:Math.round((Date.UTC(y+1,0,1)-Date.UTC(y,d.getUTCMonth(),d.getUTCDate()))/86400000),year:y+1};
}
// 오늘의 별명 = 형용사 + 명사 조합 재료
export const NICK_ADJ=['졸린','씩씩한','배고픈','반짝이는','느긋한','수줍은','용감한','엉뚱한','포근한','신나는'];
export const NICK_NOUN=['고양이','토끼','다람쥐','펭귄','곰돌이','강아지','여우','햄스터','수달','부엉이'];
// 오늘의 별명(예: "졸린 고양이"). 사람+날짜 고정, 형용사/명사는 salt 를 달리해 따로 고릅니다.
export function nicknameToday(userId,day){return `${pick(`${userId}|${day}`,NICK_ADJ,'adj')} ${pick(`${userId}|${day}`,NICK_NOUN,'noun')}`;}
// !위로 문구 후보
export const COMFORTS=['오늘도 여기까지 온 것만으로 충분히 잘한 거예요.','힘들면 잠깐 쉬어가도 괜찮아요. 천천히 가도 돼요.','당신 이야기를 들어 주는 사람이 여기 있어요.','따뜻한 물 한 잔 마시고 숨을 크게 쉬어 봐요.','내일은 오늘보다 조금 더 가벼울 거예요.','잘하고 있어요. 스스로를 조금만 더 칭찬해 줘요.'];

// ── 연애운 · 금전운 · 건강운 · 박수 · 커피 ──
// 운세 종류 -> 이모지
export const LUCK_KINDS={연애운:'💘',금전운:'💰',건강운:'💪'};
// 사람·날짜·종류가 같으면 하루 동안 같은 점수(1~100)와 한마디가 나옵니다. (재미용)
// 연애/금전/건강 운 점수 1~100 과 한마디. 사람·날짜·종류가 같으면 하루 고정.
// 구간: 80+ 아주 좋음 / 60+ 좋음 / 40+ 무난 / 20+ 조심 / 그 미만 쉬어가기.
export function luckScore(userId,day,kind){
  const score=createHash('sha256').update(`${userId}|${day}|${kind}`).digest().readUInt32BE(0)%100+1;
  const note=score>=80?'아주 좋아요!':score>=60?'꽤 좋아요.':score>=40?'무난한 하루예요.':score>=20?'조금 조심해 봐요.':'오늘은 쉬어가요.';
  return {score,note};
}
// !커피 추천 후보
export const COFFEES=['아이스 아메리카노','따뜻한 라떼','카푸치노','바닐라 라떼','카라멜 마키아토','콜드브루','에스프레소','밀크티','녹차 라떼','유자차'];

// ── 신청곡 중복 안내 · 방송 마무리 ──
// "최근에 나온 곡" 판정 창: 3시간. 같은 곡을 또 신청받을 때 경고를 붙이는 기준.
export const RECENT_SONG_MS=3*3600000;
// 최근 3시간 안에 이미 재생된 곡이면 안내 문구(앞에 ' ⚠ '), 아니면 ''.
// 신청곡이 최근 3시간 안에 재생 완료된 곡이면 경고 문구(맨 앞에 공백+⚠ 포함, 그대로 이어 붙이기용), 아니면 "".
// - history 의 completedAt(에포크 ms)이 now 보다 미래이거나 숫자가 아니면 무시(시계 오차/손상 데이터 방어).
// - 가장 최근 재생(배열 뒤쪽)부터 찾고, 경과 분은 최소 1분으로 표시. 60분 이상이면 "1시간 5분" 형태.
export function recentPlayNote(history,song,now,windowMs=RECENT_SONG_MS){
  const key=songKey({title:song?.title});if(!key)return '';
  const hit=[...(history||[])].reverse().find(x=>songKey(x)===key&&Number.isFinite(x.completedAt)&&now-x.completedAt<=windowMs&&now>=x.completedAt);
  if(!hit)return '';
  const min=Math.max(1,Math.round((now-hit.completedAt)/60000));
  return ` ⚠ 이 곡은 ${min<60?`${min}분`:`${Math.floor(min/60)}시간 ${min%60}분`} 전에 이미 나왔어요.`;
}
// 방송 마무리 인사: 중요한 순서대로 이어 붙이다가 길이 제한(200자)을 넘으면 뒤쪽을 뺍니다.
// 방송 마무리 인사 조립: parts(중요한 순서)를 " | " 로 이어 붙이되, 글자 수가 limit(기본 200자, 채팅 제한)를 넘기는 조각부터는 모두 버립니다.
// 빈 값(falsy)은 건너뜀. 첫 조각 하나만으로 200자를 넘으면 결과는 "".
export function closingText(parts,limit=200){
  let out='';for(const p of parts.filter(Boolean)){const next=out?`${out} | ${p}`:p;if([...next].length>limit)break;out=next;}
  return out;
}
// DJ가 "오늘 방송은 여기까지" 같이 마무리 멘트를 하면 마무리 인사를 트리거하는 정규식.
// 변형: "방송 마칠게/종료할게/끝낼게", "이만 방송 마칠…" 등. 한국어 말투 변형이 많아 느슨하게 맞춥니다.
export const CLOSING_RE=/(오늘\s*방송\s*(은|도)?\s*(여기까지|여기서\s*마칠|마칠게|마무리)|방송\s*(이제\s*)?(마칠게|마칠께|종료할게|끝낼게|끝낼께)|이만\s*방송\s*(마칠|종료|끝))/u;

// ── 출석 기념일 · 지난 방송 기록 ──
// 연속 출석 기념일(일). 이 값에 정확히 도달한 날에만 축하 문구가 나옵니다.
export const ATTEND_MILESTONES=[7,14,30,50,100,200,365];
// 연속 출석 일수가 기념일이면 " · 🎉 N일 연속 출석! ..." 꼬리말, 아니면 "". 출석 응답 뒤에 이어 붙입니다.
export function attendanceMilestone(streak){return ATTEND_MILESTONES.includes(streak)?` · 🎉 ${streak}일 연속 출석! 정말 대단해요`:'';}
// 한국 시간 'MM/DD HH:MM'
// KST "MM/DD HH:MM" (예: 12/09 21:05).
export function kstStamp(ms){const d=new Date(ms+9*3600000),p=v=>String(v).padStart(2,'0');return `${p(d.getUTCMonth()+1)}/${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;}
// 방송 기록은 최대 30개 보관, 3분 미만 짧은 연결은 기록하지 않음(끊겼다 재연결된 잡음 제거).
export const BROADCAST_LOG_MAX=30,BROADCAST_LOG_MIN_MINUTES=3;
// 방송이 끝나면 요약을 r.broadcastLogs 에 남깁니다. 같은 방송(시작 시각이 같음)은 덮어쓰고, 3분보다 짧은 연결은 기록하지 않아요.
// 방송 종료 요약(entry: {start,minutes,requests,donations,attended})을 r.broadcastLogs 에 저장. 반환: 저장했으면 true, 너무 짧으면 false.
// 같은 start 는 교체(재전송으로 중복 저장 방지) 후 최신순 정렬, 30개 초과분은 오래된 것부터 삭제.
export function saveBroadcastLog(r,entry){
  if(!entry||entry.minutes<BROADCAST_LOG_MIN_MINUTES)return false;
  const list=(r.broadcastLogs||[]).filter(x=>x.start!==entry.start);
  r.broadcastLogs=[entry,...list].sort((a,b)=>b.start-a.start).slice(0,BROADCAST_LOG_MAX);
  return true;
}
// 방송 기록 한 줄: "1. 12/09 21:00 · 90분 · 신청 12곡 · 후원 3건 · 출석 8명" (출석 0이면 출석 부분 생략). i 는 0부터인 순번.
export function broadcastLogLine(log,i){
  return `${i+1}. ${kstStamp(log.start)} · ${log.minutes}분 · 신청 ${log.requests}곡 · 후원 ${log.donations}건${log.attended?` · 출석 ${log.attended}명`:''}`;
}
