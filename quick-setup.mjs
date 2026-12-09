// 빠른 설정: DJ가 메뉴판·퀴즈·게임을 하나하나 직접 만들지 않아도 "한 번에 시작할 수 있게" 해 주는 시작 세트입니다.
//
// 쓰이는 곳
//   · 방송 채팅 !빠른설정 (DJ 전용)  → core.mjs 의 command() 가 quickSetup() 호출
//   · 방송 채팅 !설정점검 (DJ 전용)  → setupChecklist() 로 한 줄 점검
//   · 관리 화면 대시보드 "처음 시작" 카드의 버튼 → server.mjs POST /api/quick-setup 이 quickSetup() 호출
//   · 같은 카드의 단계별 마법사 버튼 → server.mjs POST /api/setup-step 이 applySetupStep() 호출 (한 단계씩 따로 적용)
//
// 구성: applyMenu / applyQuiz / applyGames 가 "한 단계"씩 처리하고, quickSetup() 은 그것들을 차례로 부르는 "한 번에" 버전입니다.
//       마법사의 정규시간·말수 단계(applySchedule / applyTalk)는 값이 필요해서 quickSetup 에는 넣지 않았습니다.
//
// 원칙
//   1) "비어 있는 것만" 채웁니다. 이미 DJ가 만든 메뉴판·퀴즈는 절대 지우거나 바꾸지 않습니다. (멱등: 여러 번 눌러도 같은 결과)
//   2) 게임은 꺼져 있는 것만 켭니다. (룰렛은 보상 설정이 필요해서 제외)
//   3) 적용한 내용은 짧은 문장으로 돌려줘서 채팅에 그대로 보낼 수 있습니다. (200자 이내)
//   4) 이 파일은 방 설정 객체 s(= r.settings)만 다룹니다. 저장·백업·로그는 호출한 쪽(core/server)이 합니다.

/** 시작용 메뉴판: {금액(스푼): 리액션 이름}. 예시일 뿐이라 DJ가 !메뉴판 추가/삭제로 언제든 바꿀 수 있습니다. */
export const STARTER_MENU={
  '1':'힝구','5':'구구까까','10':'하트 💖','30':'토리토리도토리','50':'박수 짝짝 👏','100':'폭죽 🎉','300':'왕관 👑'
};

/** 시작용 퀴즈 12문제. 형식은 관리 화면 퀴즈와 같습니다: {id(영문·숫자·-·_ 64자 이내), question, answers[정답들], category, meaning}. */
export const STARTER_QUIZ=[
  ['capital','대한민국의 수도는 어디일까요?',['서울','서울특별시'],'상식'],
  ['week','일주일은 며칠일까요?',['7','7일','칠','칠일','일곱'],'상식'],
  ['planet','태양계에서 가장 큰 행성은 무엇일까요?',['목성'],'과학'],
  ['water','물의 화학식은 무엇일까요? (알파벳과 숫자)',['H2O','h2o'],'과학'],
  ['hangul','한글을 만든 임금님은 누구일까요?',['세종대왕','세종'],'역사'],
  ['kimchi','배추를 소금에 절여 양념해 먹는 한국의 대표 발효 반찬은?',['김치'],'음식'],
  ['moon','지구 둘레를 도는 하나뿐인 위성은 무엇일까요?',['달'],'과학'],
  ['rainbow','무지개는 몇 가지 색일까요?',['7','7가지','일곱','일곱가지','칠'],'상식'],
  ['jeju','우리나라에서 가장 큰 섬은 어디일까요?',['제주도','제주','제주특별자치도'],'지리'],
  ['spoon','밥을 뜰 때 쓰는 도구를 순우리말로 하면? (스푼과 같은 뜻)',['숟가락','숟갈'],'우리말'],
  ['winter','눈이 내리고 추운 계절은 무엇일까요?',['겨울'],'상식'],
  ['dj','라디오 방송을 진행하는 사람을 영어 두 글자로 부르면?',['DJ','dj','디제이'],'방송']
].map(([id,question,answers,category])=>({id,question,answers,category}));

import {CHAT_LEVELS,applyLevel} from './public/chat-levels.mjs';

/** 빠른 설정이 켜 주는 게임 설정 키. (quiz 는 문제가 있어야 켜집니다) */
const GAME_KEYS=['fishing','odd','rps','dice','numberGuess','quiz'];
const GAME_NAMES={fishing:'낚시',odd:'홀짝',rps:'가위바위보',dice:'주사위',numberGuess:'숫자맞히기',quiz:'퀴즈'};

/** 지금 방의 준비 상태. 화면·채팅 점검이 같은 기준을 쓰도록 한 곳에서 계산합니다. 반환: {menu:개수, quiz:문제수, gamesOn:[이름], gamesOff:[이름], requests:bool, schedule:bool} */
export function setupStatus(s){
  const gamesOn=GAME_KEYS.filter(k=>s[k]).map(k=>GAME_NAMES[k]);
  const gamesOff=GAME_KEYS.filter(k=>!s[k]).map(k=>GAME_NAMES[k]);
  return {
    menu:Object.keys(s.donationReactions||{}).length,
    quiz:Array.isArray(s.quizQuestions)?s.quizQuestions.length:0,
    gamesOn,gamesOff,
    requests:s.requests!==false,
    schedule:!!String(s.regularSchedule||'').trim()
  };
}

/** !설정점검 한 줄. 예) "설정 점검: ✅메뉴판 7개 ✅퀴즈 12문제 ✅게임 6개 ✅신청곡 ⬜정규시간 → 빠진 건 !빠른설정" (200자 이내) */
export function setupChecklist(s){
  const t=setupStatus(s);
  const mark=ok=>ok?'✅':'⬜';
  const parts=[
    `${mark(t.menu>0)}메뉴판 ${t.menu}개`,
    `${mark(t.quiz>0)}퀴즈 ${t.quiz}문제`,
    `${mark(t.gamesOn.length>=3)}게임 ${t.gamesOn.length}개`,
    `${mark(t.requests)}신청곡`,
    `${mark(t.schedule)}정규시간`
  ];
  const missing=t.menu===0||t.quiz===0||t.gamesOn.length<GAME_KEYS.length;
  return `설정 점검: ${parts.join(' ')}${missing?' → 빠진 건 !빠른설정 으로 한 번에!':' 👍 준비 끝!'}${t.schedule?'':' (정규시간은 !정규시간 설정 매주 월 밤10시)'}`.slice(0,200);
}

// ───────── 한 단계씩 적용하는 함수들 (각각 바꾼 내용을 설명하는 문장을, 바꿀 게 없었으면 빈 문자열을 돌려줍니다) ─────────

/** ① 메뉴판: 하나도 없을 때만 시작용 7개를 넣습니다. */
export function applyMenu(s){
  if(Object.keys(s.donationReactions||{}).length)return '';
  s.donationReactions={...STARTER_MENU};
  return `메뉴판 ${Object.keys(STARTER_MENU).length}개`;
}

/** ② 퀴즈: 방 전용 문제가 하나도 없을 때만 시작용 12문제를 넣습니다. (기본 문제 은행과 별개로 방 전용 문제가 생김) */
export function applyQuiz(s){
  if(Array.isArray(s.quizQuestions)&&s.quizQuestions.length)return '';
  s.quizQuestions=STARTER_QUIZ.map(q=>({...q,answers:[...q.answers]}));
  return `퀴즈 ${STARTER_QUIZ.length}문제`;
}

/** ③ 게임: 꺼져 있는 것만 켭니다. 퀴즈는 문제가 있어야 켜지므로 applyQuiz 를 먼저 부르세요. */
export function applyGames(s){
  const turnedOn=[];
  for(const k of GAME_KEYS){
    if(s[k])continue;
    if(k==='quiz'&&!(s.quizQuestions||[]).length)continue; // 문제 없이 퀴즈만 켜면 설정 검사에서 거절되므로 건너뜀
    s[k]=true;turnedOn.push(GAME_NAMES[k]);
  }
  return turnedOn.length?`게임 ${turnedOn.length}개 켬(${turnedOn.join('·')})`:'';
}

/** ④ 정규시간: 한 줄(100자 이내)로 적은 방송 시간. 비우면 지웁니다. 예) "매주 월·수·금 밤 10시~12시" */
export function applySchedule(s,value){
  const text=String(value??'').trim();
  if([...text].length>100||/[\r\n]/.test(text))throw Error('정규시간은 100자 이내 한 줄로 입력하세요.');
  if(text===String(s.regularSchedule||''))return '';
  s.regularSchedule=text;
  return text?`정규시간 "${text}"`:'정규시간 지움';
}

/** ⑤ 봇 말수 단계: 조용·보통·활발 (chat-levels.mjs 의 단계표를 그대로 적용). 이미 그 단계면 빈 문자열. */
export function applyTalk(s,level){
  if(!['조용','보통','활발'].includes(level))throw Error('말수 단계는 조용·보통·활발 중에서 고르세요.');
  const before=JSON.stringify(Object.keys(CHAT_LEVELS[level]).map(k=>s[k]));
  applyLevel(s,level);
  return before===JSON.stringify(Object.keys(CHAT_LEVELS[level]).map(k=>s[k]))?'':`봇 말수 ${level}`;
}

/** 마법사 단계 이름 → 처리 함수. 'menu' | 'quiz' | 'games' | 'schedule' | 'talk' */
export const SETUP_STEPS=['menu','quiz','games','schedule','talk'];

/**
 * 마법사의 "한 단계"만 적용합니다. (server.mjs POST /api/setup-step)
 * @param {object} s     방 설정(r.settings, 직접 고칩니다)
 * @param {string} step  SETUP_STEPS 중 하나
 * @param {*} value      schedule(문장)·talk(단계 이름)에서만 사용
 * @returns {{changed:string[], text:string}}
 */
export function applySetupStep(s,step,value){
  if(!SETUP_STEPS.includes(step))throw Error('알 수 없는 설정 단계예요.');
  let note='';
  if(step==='menu')note=applyMenu(s);
  else if(step==='quiz')note=applyQuiz(s);
  else if(step==='games')note=applyGames(s);
  else if(step==='schedule')note=applySchedule(s,value);
  else note=applyTalk(s,value);
  const changed=note?[note]:[];
  return {changed,text:note?`✅ ${note} 적용했어요`:'이미 이 단계는 준비돼 있어요 👍'};
}

/**
 * 시작 세트를 방 설정에 한 번에 적용합니다. (비어 있는 것만 채움) 메뉴판 → 퀴즈 → 게임 순서입니다.
 * @param {object} s 방 설정(r.settings). 이 객체를 직접 고칩니다.
 * @returns {{changed:string[], text:string}} changed=바꾼 항목 이름들(없으면 빈 배열), text=채팅에 보낼 한 줄
 */
export function quickSetup(s){
  const changed=[applyMenu(s),applyQuiz(s),applyGames(s)].filter(Boolean);
  // 신청곡·출석은 기본이 켜져 있지만 혹시 꺼져 있으면 켭니다.
  if(s.requests===false){s.requests=true;changed.push('신청곡 받기');}
  if(s.attendance===false){s.attendance=true;changed.push('출석');}
  const text=changed.length
    ?`✅ 빠른 설정 완료! ${changed.join(' · ')} — 바꾸고 싶으면 관리 화면에서 언제든 고칠 수 있어요. 확인은 !설정점검`
    :'이미 다 준비돼 있어요 👍 확인은 !설정점검';
  return {changed,text:text.slice(0,200)};
}
