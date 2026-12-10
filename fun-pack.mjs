// ==============================================================================
// fun-pack.mjs : 청취자와 DJ가 같이 즐기는 놀이 3종 (마니또 · 릴레이 소설 · 이모지 퀴즈)
// ==============================================================================
// 이 파일은 "순수 함수"만 담고 있어서(채팅·DB를 직접 건드리지 않음) 테스트하기 쉽습니다.
// 방 상태(r)를 받아 고치기만 하고, 저장은 core.mjs 의 handle() 이 트랜잭션으로 합니다.
//
// ┌ 놀이 ───────────┬ 명령 ──────────────────────────────┬ 방 상태 필드 ───────────────────────────┐
// │ 마니또           │ !마니또                              │ r.manitto {day, map:{청취자id:{id,name,mission}}} │
// │ 릴레이 소설      │ !릴레이 [시작 제시어|문장|결과|끝]   │ r.relay {title, lines:[{id,name,text}], at}       │
// │ 이모지 퀴즈      │ !이모지퀴즈 [시작|답|힌트|포기]      │ r.emojiQuiz {index, at, hinted, tries}            │
// └─────────────────┴──────────────────────────────────┴───────────────────────────────────────┘
//
// 호출 위치: core.mjs 의 handle() — "!궁합" 처리 바로 앞(프로필이 없어도 쓸 수 있는 누구나 명령 구역).
// 오류 처리: 사용자가 잘못 입력하면 Error 를 던지고, core.mjs 가 rule(()=>…) 로 감싸서 채팅 답변으로 바꿉니다.
// 유지보수 팁: 문구·질문을 늘리고 싶으면 아래 목록(MISSIONS, EMOJI_QUIZ)에 한 줄만 추가하세요.
//             늘린 뒤에는 `node --test test/fun-pack.test.mjs` 가 길이·중복 규칙을 자동으로 검사합니다.

/** 채팅 한 줄 최대 길이(스푼 채팅 제한과 아웃박스가 자르는 길이와 같음). 모든 답은 이 안에 맞춥니다. */
export const CHAT_LIMIT=200;

/** 글자(유니코드 코드포인트) 단위로 자릅니다. 이모지가 중간에서 깨지지 않게 [...text] 를 씁니다. */
const clip=(text,max)=>{const chars=[...String(text)];return chars.length>max?chars.slice(0,max-1).join('')+'…':chars.join('');};

/** 사람이 입력한 한 줄을 안전하게 정리: 제어문자·줄바꿈 제거, 연속 공백 하나로, 앞뒤 공백 제거. */
const oneLine=text=>String(text??'').replace(/[\u0000-\u001f\u007f]/gu,' ').replace(/\s+/gu,' ').trim();

// ──────────────────────────────────────────────────────────────────────────────
// 1) 마니또: 오늘 하루 나만 아는 "비밀 친구"와 가벼운 미션
// ──────────────────────────────────────────────────────────────────────────────

/** 마니또 미션(받는 사람이 방송 채팅에서 해 볼 가벼운 일). 모두 상대를 기분 좋게 하는 내용만 담습니다. */
export const MISSIONS=[
  '채팅으로 따뜻한 한마디 건네기','좋아하는 노래 한 곡 신청해 주기','오늘 방송 칭찬 한 줄 남기기',
  '!응원 으로 응원 보내기','!하이파이브 로 인사하기','웃긴 이모티콘 하나 보내기',
  '"오늘 하루 어땠어요?" 물어보기','좋아하는 음식 물어보기','!커피 로 한 잔 건네기',
  '이름 불러 주며 인사하기','기분 좋아지는 노래 추천해 주기','"고마워요" 한마디 하기',
];

/** 마니또 후보로 볼 "최근 채팅한 사람" 기간(분). 이보다 오래 말이 없던 사람은 후보에서 뺍니다. */
export const MANITTO_MINUTES=120;
/** 하루에 기억해 둘 마니또 짝 최대 수(상태가 끝없이 커지는 것을 막음). */
export const MANITTO_MAX=300;

/**
 * 오늘의 마니또를 알려 줍니다. 같은 날 같은 사람이 다시 물으면 처음 뽑힌 상대를 그대로 알려 줘요(하루 고정).
 * @param r    방 상태(r.chatRecent = raffle.mjs 가 모은 최근 채팅자, r.manitto = 오늘 뽑은 짝)
 * @param me   {id,name} 묻는 사람
 * @param now  현재 시각(ms) · @param day 한국 날짜 'YYYY-MM-DD'
 * @param int  (min,max)=>정수(둘 다 포함) 난수 함수(테스트에서 고정값을 넣을 수 있게 밖에서 받음)
 * @returns {{id,name,mission,repeated:boolean}|null} 후보가 없으면 null
 */
export function pickManitto(r,me,now,day,int){
  // 날짜가 바뀌면 어제 짝은 버립니다.
  if(!r.manitto||r.manitto.day!==day)r.manitto={day,map:{}};
  const map=r.manitto.map,mine=map[String(me.id)];
  if(mine)return {...mine,repeated:true};
  // 후보: 최근 채팅한 사람 중 나 자신 제외. id 순으로 정렬해 두면 같은 난수에 같은 결과(테스트 재현 가능).
  const pool=Object.entries(r.chatRecent||{})
    .filter(([id,v])=>id!==String(me.id)&&now-v.at<=MANITTO_MINUTES*60000)
    .sort((a,b)=>a[0]<b[0]?-1:1);
  if(!pool.length)return null;
  const [id,v]=pool[int(0,pool.length-1)];
  const pick={id,name:String(v.name||'청취자').slice(0,20),mission:MISSIONS[int(0,MISSIONS.length-1)]};
  map[String(me.id)]=pick;
  // 상태 크기 제한: 가장 먼저 들어간 짝부터 지웁니다(객체는 삽입 순서를 유지).
  const keys=Object.keys(map);
  if(keys.length>MANITTO_MAX)keys.slice(0,keys.length-MANITTO_MAX).forEach(k=>delete map[k]);
  return {...pick,repeated:false};
}

/** 마니또 안내 문장(200자 이내). */
export function manittoText(who,pick){
  if(!pick)return `🕵️ 아직 마니또로 정할 청취자가 없어요. 다른 분들이 채팅을 하면 다시 !마니또 를 불러 보세요.`;
  return clip(`🕵️ ${who}님의 오늘의 마니또는 ${pick.name}님! 미션: ${pick.mission} (비밀이에요 🤫${pick.repeated?' · 오늘 정한 짝이에요':''})`,CHAT_LIMIT);
}

// ──────────────────────────────────────────────────────────────────────────────
// 2) 릴레이 소설: 한 사람이 한 문장씩 이어 쓰는 이야기
// ──────────────────────────────────────────────────────────────────────────────

export const RELAY_MAX_LINES=30;   // 한 이야기의 최대 문장 수(차면 자동으로 완성)
export const RELAY_LINE_MAX=60;    // 한 문장 최대 글자 수
export const RELAY_TITLE_MAX=30;   // 제시어 최대 글자 수
export const RELAY_IDLE_MINUTES=180; // 3시간 동안 아무도 잇지 않으면 이야기를 접습니다(방송이 끝나도 계속 남지 않게).

/** 릴레이가 살아 있는지(시작했고, 너무 오래 방치되지 않았는지). */
export function relayActive(r,now){
  return !!r.relay&&now-(r.relay.at||0)<=RELAY_IDLE_MINUTES*60000;
}

/** DJ가 새 릴레이를 시작합니다. 진행 중인 이야기가 있으면 덮어써요(DJ가 의도한 동작). */
export function relayStart(r,title,now){
  const t=oneLine(title);
  if(!t)throw Error('사용법: !릴레이 시작 제시어 (예: !릴레이 시작 비 오는 날)');
  if([...t].length>RELAY_TITLE_MAX)throw Error(`제시어는 ${RELAY_TITLE_MAX}자 이내로 적어 주세요.`);
  r.relay={title:t,lines:[],at:now};
  return r.relay;
}

/**
 * 한 문장을 잇습니다. 규칙: ① 진행 중이어야 함 ② 직전에 쓴 사람이 연달아 쓸 수 없음(같이 즐기기)
 * ③ 1~60자 ④ 명령어('!')나 주소(URL)로 시작/포함하면 거절(도배·광고·명령 끼워넣기 방지).
 * @returns {{done:boolean,count:number,line:object}} done=true 면 마지막 문장까지 채워 완성됨
 */
export function relayAdd(r,user,text,now){
  if(!relayActive(r,now)){delete r.relay;throw Error('진행 중인 릴레이가 없어요. DJ가 !릴레이 시작 제시어 로 열 수 있어요.');}
  const line=oneLine(text);
  if(!line)throw Error('이어 쓸 문장을 적어 주세요. 예: !릴레이 갑자기 문이 열렸어요');
  if(line.startsWith('!'))throw Error('문장은 느낌표(!)로 시작할 수 없어요.');
  if(/https?:\/\/|www\./iu.test(line))throw Error('주소(링크)는 넣을 수 없어요.');
  if([...line].length>RELAY_LINE_MAX)throw Error(`한 문장은 ${RELAY_LINE_MAX}자 이내로 써 주세요. (지금 ${[...line].length}자)`);
  const last=r.relay.lines.at(-1);
  if(last&&String(last.id)===String(user.id))throw Error('방금 내가 썼어요! 다른 분이 이어 쓸 때까지 기다려 주세요 ✍️');
  const entry={id:String(user.id),name:String(user.name||'청취자').slice(0,20),text:line};
  r.relay.lines.push(entry);r.relay.at=now;
  return {done:r.relay.lines.length>=RELAY_MAX_LINES,count:r.relay.lines.length,line:entry};
}

/** 지금까지의 이야기를 이어 붙인 한 덩어리 글. 200자를 넘으면 앞을 줄이고 "…"를 붙여 "끝부분"을 보여 줍니다. */
export function relayStory(r,max=CHAT_LIMIT-30){
  const story=(r.relay?.lines||[]).map(l=>l.text).join(' ');
  const chars=[...story];
  return chars.length>max?'…'+chars.slice(chars.length-max+1).join(''):story;
}

/** 릴레이 진행 안내/결과 문장(200자 이내). done=true 면 "완성" 문구. */
export function relayText(r,now,{done=false}={}){
  if(!relayActive(r,now))return '📖 진행 중인 릴레이가 없어요. DJ가 !릴레이 시작 제시어 로 열 수 있어요.';
  const {title,lines}=r.relay;
  if(!lines.length)return clip(`📖 릴레이 소설 "${title}" 시작! 첫 문장을 !릴레이 문장 으로 이어 주세요 (한 사람이 연달아 쓸 수 없어요)`,CHAT_LIMIT);
  const head=`${done?'🎉 완성! ':'📖 '}"${title}" ${lines.length}/${RELAY_MAX_LINES}: `;
  const body=relayStory(r,CHAT_LIMIT-[...head].length-2);
  return clip(`${head}${body}`,CHAT_LIMIT);
}

/** DJ가 릴레이를 끝내며 마무리 문구와 참여자 수를 알려 줍니다. 상태는 지웁니다. */
export function relayFinish(r,now){
  if(!relayActive(r,now)){delete r.relay;throw Error('끝낼 릴레이가 없어요.');}
  const text=relayText(r,now,{done:true});
  const people=new Set(r.relay.lines.map(l=>l.id)).size;
  delete r.relay;
  return clip(`${text} (참여 ${people}명)`,CHAT_LIMIT);
}

// ──────────────────────────────────────────────────────────────────────────────
// 3) 이모지 퀴즈: 이모지를 보고 단어 맞히기
// ──────────────────────────────────────────────────────────────────────────────

/**
 * 문제 목록: [이모지, [정답들], 힌트]. 정답은 공백·대소문자를 무시하고 비교하며, 여러 표기를 허용하려면 배열에 더 넣으세요.
 * 힌트에는 정답 글자를 직접 쓰지 않고 "몇 글자" 같은 정보만 줍니다(글자 수는 첫 정답 기준으로 자동 생성).
 */
export const EMOJI_QUIZ=[
  ['🍚🔥','볶음밥'],['🍜🌶️','짬뽕','매운라면'],['🐶💤','개꿀잠','강아지낮잠'],['☔🎵','비오는날','빗소리'],
  ['🎤🏠','노래방','코인노래방'],['👻🏠','귀신의집','유령의집'],['🌙🚶','달빛산책','밤산책','산책'],['🍗🍺','치맥'],
  ['🍕🍍','하와이안피자','파인애플피자'],['🍦🌞','아이스크림'],['🚌🏖️','버스여행','해변'],['🐱👑','고양이왕','냥이왕'],
  ['📚🌙','심야독서','밤독서'],['☕📖','북카페','카페독서'],['🎂🎉','생일파티','생일'],['🌸🚶','벚꽃놀이','벚꽃구경'],
  ['🎧🌃','밤라디오','심야라디오','라디오'],['🧊☕','아이스아메리카노','아아'],['🔥🐔','불닭','불닭볶음면'],['❄️⛄','눈사람'],
  ['🎬🍿','영화관','팝콘','영화'],['🏃💨','달리기','런닝'],['🛌📱','침대폰','누워서폰'],['🌊🏄','서핑','파도타기'],
].map(([emoji,...answers])=>({emoji,answers}));

export const EMOJI_QUIZ_MINUTES=10; // 문제 유효 시간: 아무도 못 맞혀도 10분 뒤 자동으로 닫힘(오래된 문제가 남지 않게)
export const EMOJI_TRY_MAX=200;     // 한 문제당 기억할 오답 시도 수 상한(상태 크기 제한용 카운터 최댓값)

/** 정답 비교용 정규화: NFKC → 소문자 → 공백·구두점 제거. 예) "아이스 크림!" → "아이스크림" */
export const normalizeAnswer=text=>String(text??'').normalize('NFKC').toLowerCase().replace(/[\s.,!?~\-_'"·]/gu,'');

/** 지금 열려 있는 문제(없거나 시간이 지났으면 null). 지난 문제는 상태에서도 지웁니다. */
export function emojiActive(r,now){
  const q=r.emojiQuiz;
  if(!q)return null;
  if(now-q.at>EMOJI_QUIZ_MINUTES*60000||!EMOJI_QUIZ[q.index]){delete r.emojiQuiz;return null;}
  return q;
}

/** DJ가 새 문제를 냅니다. 방금 낸 문제와 같은 것이 연달아 나오지 않게 한 칸 건너뜁니다. */
export function emojiStart(r,now,int){
  const prev=r.emojiQuiz?.index;
  let index=int(0,EMOJI_QUIZ.length-1);
  if(index===prev)index=(index+1)%EMOJI_QUIZ.length;
  r.emojiQuiz={index,at:now,hinted:false,tries:0};
  return EMOJI_QUIZ[index];
}

/** 출제 안내 문장. */
export function emojiQuestionText(q){
  return `🧩 이모지 퀴즈! ${EMOJI_QUIZ[q.index].emoji} 무슨 말일까요? 정답: !이모지퀴즈 단어 (힌트: !이모지퀴즈 힌트)`;
}

/** 힌트: 첫 정답의 글자 수와 첫 글자를 알려 줍니다(한 번 쓰면 hinted 표시). */
export function emojiHint(q){
  const answer=EMOJI_QUIZ[q.index].answers[0],chars=[...answer];
  q.hinted=true;
  return `💡 힌트: ${chars.length}글자, 첫 글자는 "${chars[0]}"`;
}

/**
 * 정답 확인. 맞으면 문제를 닫고 {correct:true,answer} 를, 틀리면 {correct:false} 를 돌려줍니다.
 * 틀린 시도는 세기만 합니다(누가 틀렸는지는 저장하지 않아 개인정보·상태 크기 부담이 없음).
 */
export function emojiGuess(r,guess,now){
  const q=emojiActive(r,now);
  if(!q)throw Error('진행 중인 이모지 퀴즈가 없어요. DJ가 !이모지퀴즈 시작 으로 낼 수 있어요.');
  const want=EMOJI_QUIZ[q.index].answers.map(normalizeAnswer),got=normalizeAnswer(guess);
  if(got&&want.includes(got)){const answer=EMOJI_QUIZ[q.index].answers[0];delete r.emojiQuiz;return {correct:true,answer};}
  q.tries=Math.min(EMOJI_TRY_MAX,(q.tries||0)+1);
  return {correct:false,tries:q.tries};
}

/** DJ가 문제를 포기시킵니다. 정답을 공개하고 닫아요. */
export function emojiGiveUp(r,now){
  const q=emojiActive(r,now);
  if(!q)throw Error('닫을 이모지 퀴즈가 없어요.');
  const answer=EMOJI_QUIZ[q.index].answers[0];delete r.emojiQuiz;
  return `🧩 정답은 "${answer}"이었어요! 다음 문제는 DJ가 !이모지퀴즈 시작 으로 낼 수 있어요.`;
}
