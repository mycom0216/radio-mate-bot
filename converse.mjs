// 명령어(!) 없이 건네는 말을 알아듣고, 대답할 때와 가만히 있을 때를 정하는 규칙 모음입니다.
// 외부 요청·DB 접근이 없는 순수 로직이며, 실제 답변은 core.mjs(Engine)가 lifestyle(AI·날씨·맛집)과 이어서 만듭니다.
// [converse.mjs 읽는 법] 크게 네 부분입니다.
// 1) 상수: 수다 정도(TALK)·호출 제한(CALL_LIMIT)·먼저 말 거는 문구(OPENERS 등)
// 2) 말 알아듣기: 봇을 부르는지(callsBot/botNames), 말투 단서(cues·RX), 규칙으로 하는 말동무(smallTalk)
// 3) naturalRequest: "서울 날씨 알려줘" 같은 명령어 없는 말을 "!날씨 서울"과 같은 요청으로 바꿔 줌
// 4) Conversation 클래스: 방·사용자별 상태(이어 말하기, 횟수 제한, 먼저 말 걸기)를 들고 plan()으로 "대답할지/무엇으로 대답할지"를 결정
// 모든 시각은 epoch 밀리초이며, 시계 의존 값(now)을 인자로 받아 테스트하기 쉽게 되어 있습니다. 호출하는 쪽은 core.mjs(Engine)입니다.
import {foodTypes,cafeTypes} from './public/dining-guide.mjs';
import {koreaDate,shiftDate,weatherRange} from './weather-periods.mjs';
import {firstSentence} from './ai-chat.mjs';
// 사람처럼 말하기 도우미: 직전 문구 피하기(VarietyMemory) · 감정 알아보기(emotionOf) · 감정별 공감 문구(EMOTION_REPLIES)
import {VarietyMemory,emotionOf,EMOTION_REPLIES} from './human-touch.mjs';

// chatMode(방 설정): off=대답 안 함 / call=봇을 부르거나 이어 말할 때만 / auto=부름+서비스 질문(날씨·맛집)+인사 등 / all=거의 모든 채팅에 대답
export const CHAT_MODES=['off','call','auto','all'];
// 봇 기본 이름(방 설정에 이름이 없을 때). botNames()와 AI 지침에서 씁니다.
export const DEFAULT_CHAT_NAME='메이트';
export const SESSION_MS=180000; // 봇이 답한 뒤 3분 동안은 "이어서 말하는 중"으로 봅니다.
// 수다 정도(설정 chatTalk)별 대답 빈도: 같은 사람에게 다시 대답하기까지의 최소 간격(gap·fastGap=호출·서비스 질문), 5분 동안의 한 사람·한 방 횟수,
// 호출 없이 이어 말하는 시간(sessionMs), 평범한 말·혼잣말 끼어들기 여부(plainAll·guess), 대답을 첫 문장만으로 줄일지(trim).
// quiet: 부르거나 인사·고마움·질문 서비스(날씨·맛집)에만 짧게 / normal: 평범한 말에도 가끔 / lively(기본): 모든 평범한 말에도 대답
export const TALK={
 // quiet: 끼어들지는 않지만, 말을 걸면 잘 대답하도록 한도는 넉넉히 (같은 사람 10초·5분 6번, 방 5분 15번, 이어 말하기 2분)
 quiet:{gap:10000,fastGap:5000,perUser:6,perRoom:15,sessionMs:120000,plainAll:false,guess:false,trim:true},
 normal:{gap:15000,fastGap:8000,perUser:6,perRoom:15,sessionMs:120000,plainAll:true,guess:true,trim:false},
 lively:{gap:8000,fastGap:4000,perUser:12,perRoom:30,sessionMs:SESSION_MS,plainAll:true,guess:true,trim:false},
 // hyper(최고): lively 보다 더 — 같은 사람 4초·호출 2초 간격, 5분에 한 사람 20번·방 60번, 이어 말하기 5분. 방 전체 도배 방지 한도는 그대로 있음(봇 말수 상한은 !봇상한)
 hyper:{gap:4000,fastGap:2000,perUser:20,perRoom:60,sessionMs:300000,plainAll:true,guess:true,trim:false},
};
// 봇 이름을 부르거나 봇과 이어 말하는 중이면 수다 정도와 상관없이 바로 대답합니다. (같은 사람 3초 간격, 5분에 20번까지만 — 도배 방지)
export const CALL_LIMIT={gap:3000,perUser:20};
// 방 설정의 chatTalk(quiet|normal|lively|hyper)에 맞는 TALK 값. 설정이 없거나 이상하면 가장 조용한 quiet로 합니다.
export const talkOf=settings=>TALK[settings?.chatTalk]||TALK.quiet;
// AI가 "끼어들지 않기로" 할 때 돌려주는 약속된 한 단어(프롬프트의 SKIP 지시와 짝). 지금 ai-chat.mjs는 이 한 단어를 보면 null을 돌려줍니다.
export const SKIP='SKIP';
// 채팅이 조용할 때 봇이 방 전체에 거는 말(차례대로 돌려 씁니다). 이름을 부르는 문구는 아래 PERSONAL_OPENERS / DJ_OPENERS / GROUP_OPENERS.
const OPENERS=[
 'DJ님, 오늘 방송은 어떤 분위기로 가볼까요?',
 '여러분은 오늘 어떤 노래에 손이 가나요? 한 곡씩 들려주세요.',
 '오늘 하루에 웃었던 순간이 있었나요? 작은 이야기라도 좋아요.',
 'DJ님, 요즘 방송에서 듣고 싶은 신청곡이 있어요?',
 '여러분, 지금 방송 들으면서 뭐 하고 계세요?',
 '오늘을 노래 제목 하나로 표현한다면 뭐가 어울릴까요?',
 '다들 저녁은 챙겨 드셨어요? 뭐 드셨는지 궁금해요 ㅎㅎ',
 '요즘 빠져 있는 거 하나씩 얘기해 줄래요? 드라마, 게임, 음식 뭐든 좋아요!',
 'DJ님, 오늘 방송에서 꼭 하고 싶은 이야기 있어요?',
 '지금 듣고 계신 분들 손 들어 주세요 🙋 오늘 몇 분이나 계신지 궁금해요!',
 '오늘 하루 고생 많으셨어요! 다들 한마디씩 남겨 주세요 ㅎㅎ',
 '여러분은 스트레스 받을 때 어떤 노래 들어요?'
];

// 최근에 채팅한 청취자를 이름으로 불러 말을 거는 문구입니다. {name}은 닉네임으로 바뀝니다.
const PERSONAL_OPENERS=[
 '{name}님, 지금 방송 들으면서 뭐 하고 있어요?',
 '{name}님은 오늘 하루 어땠어요? 궁금해요 ㅎㅎ',
 '{name}님, 요즘 자주 듣는 노래 있어요? 신청곡으로 들려줘요 ♡',
 '{name}님 아직 계시죠? 오늘 방송 분위기 어때요?',
 '{name}님, 오늘 맛있는 거 먹었어요?',
 '{name}님, DJ님한테 궁금한 거 있으면 지금 물어봐요 ㅎㅎ',
 '{name}님, 오늘 방송 어떤 곡이 제일 좋았어요?',
 '{name}님은 주말에 보통 뭐 하면서 쉬어요?',
 '{name}님 반가워요! 오늘 기분은 몇 점이에요? 10점 만점에 ㅎㅎ',
 '{name}님, 요즘 재밌게 본 거 있으면 추천해 줘요!',
 '{name}님, 지금 그 얘기 저도 궁금해요 ㅎㅎ 저도 껴도 돼요?',
 '{name}님, DJ님 목소리 오늘 어때요? 저는 좋은 것 같아요 ♡'
];
// DJ를 이름으로 부르는 말입니다. {dj}는 DJ 닉네임(모르면 DJ)으로 바뀝니다.
const DJ_OPENERS=[
 '{dj}님, 지금 방송 분위기 너무 좋아요! 다음 곡은 뭐예요?',
 '{dj}님, 오늘 컨디션 어때요? 목소리 좋아요 ㅎㅎ',
 '{dj}님, 요즘 제일 자주 듣는 노래 하나만 알려 줘요!',
 '{dj}님, 오늘 방송 끝나고 뭐 할 거예요?',
 '{dj}님, 청취자분들한테 하나 물어봐도 돼요? 다들 오늘 뭐 먹었는지 궁금해요 ㅎㅎ',
 '{dj}님, 오늘 기분은 10점 만점에 몇 점이에요? ㅎㅎ'
];
// 최근 채팅한 청취자 여러 명을 한 번에 부르는 말입니다. {names}는 '하늘님, 민수님, 별님'처럼 바뀝니다.
const GROUP_OPENERS=[
 '{names} 다들 지금 뭐 하면서 듣고 있어요? 한 명씩 얘기해 줘요 ㅎㅎ',
 '{names} 오늘 하루 어땠어요? 다들 한마디씩!',
 '{names} 요즘 꽂힌 노래 있으면 신청곡으로 들려줘요 ♡',
 '{names} 저녁 다들 챙겨 먹었어요? 메뉴 궁금해요!',
 '{names} 오늘 기분 10점 만점에 몇 점이에요? ㅎㅎ',
 '{names} DJ님한테 하고 싶은 말 있으면 지금 해요 ㅎㅎ'
];
// 설정한 간격(chatOpenerMinutes)과 별개로, 방송 연결 후 첫 말은 이 시간 동안 채팅이 조용하면 곧바로 겁니다.
export const FIRST_OPENER_MS=60000; // 방송 연결 후 채팅이 1분 조용하면 첫 말을 겁니다.
// 이름으로 부를 대상은 이 시간 안에 채팅한 사람으로 제한합니다(오래 전에 나간 사람을 부르지 않도록).
export const SPEAKER_MS=900000; // 15분 안에 채팅한 청취자만 이름으로 부릅니다.
// 먼저 말 걸기를 해도 되는 방인지: 설정에서 켜져 있고(chatOpenerEnabled), 대답 모드가 off가 아니며, 조용 모드(게임·자동 안내 쉬기)가 아닐 때.
const canOpen=settings=>settings?.chatOpenerEnabled&&settings.chatMode!=='off'&&!settings.quiet;

// NFKC는 ㅎㅇ·ㅂㅂ 같은 호환 자모를 다른 문자로 바꿔 버리므로, 전각 문자(！？)만 따로 반각으로 바꿉니다.
const halfWidth=text=>text.replace(/[！-～]/gu,ch=>String.fromCharCode(ch.charCodeAt(0)-0xFEE0)).replace(/　/gu,' ');
// 공백·전각 문자를 정리한 비교용 문자열. NFC 정규화 → 전각(！？ 등)을 반각으로 → 연속 공백을 한 칸으로 → trim. (한글 자모를 깨뜨리는 NFKC는 일부러 쓰지 않음)
export const squash=text=>halfWidth(String(text??'').normalize('NFC')).replace(/\s+/gu,' ').trim();
// 문자열을 정규식 안에 그대로 넣을 수 있게 특수문자를 이스케이프합니다.
const escapeRe=value=>value.replace(/[.*+?^${}()|[\]\\]/gu,'\\$&');
// min~max(포함) 사이 난수 정수. 테스트에서는 Conversation의 int 인자로 고정값 함수를 넣어 문구 선택을 결정적으로 만듭니다.
const randomIndex=(min,max)=>min+Math.floor(Math.random()*(max-min+1));

// ───────── 봇을 부르는 말 ─────────
// 설정한 이름 + 라디오메이트 · 라메. "룸메이트"처럼 다른 낱말의 일부는 부른 것으로 보지 않습니다.
// '라봇이'처럼 '이'로 끝나는 이름은 부를 때 '라봇아·라봇!'처럼 '이'를 빼고 부르므로 줄기('라봇')도 부르는 말로 봅니다.
// 처리 순서: ①설정 이름(없으면 기본 '메이트')+'라디오메이트'+'라메' 목록 → ②squash+소문자로 정리 → ③'○○이'로 끝나는 3글자 이상 한글 이름이면 '이'를 뗀 줄기도 추가 → ④2글자 미만 이름은 제외(너무 짧으면 일반 단어와 자주 겹침) → ⑤Set으로 중복 제거.
// 2글자 미만을 제외하는 이유: 한 글자 이름은 평범한 문장에도 쉽게 들어 있어 봇을 부르지 않았는데 대답하게 되기 때문입니다.
export const botNames=settings=>[...new Set([settings?.chatName||DEFAULT_CHAT_NAME,'라디오메이트','라메'].map(name=>squash(name).toLowerCase()).flatMap(name=>/[가-힣]이$/u.test(name)&&[...name].length>=3?[name,name.slice(0,-1)]:[name]).filter(name=>[...name].length>=2))];
// text에 names 중 하나가 "낱말 시작"으로 들어 있으면 봇을 부른 것으로 봅니다. 앞에 한글·영문·숫자가 붙어 있으면(룸메이트 속 '메이트') 부른 것이 아닙니다.
// 예: callsBot('메이트야 안녕',['메이트']) → true, callsBot('룸메이트랑 놀아',['메이트']) → false
export function callsBot(text,names){
 if(!names?.length)return false;
 // 이름 목록으로 정규식을 동적으로 만듭니다. (?<![가-힣a-z0-9])은 "바로 앞에 한글·영문·숫자가 없어야 한다"는 뒤돌아보기(부정)이고, (?:이름1|이름2)는 이름 중 하나라는 뜻입니다.
 // escapeRe로 이름 속 특수문자를 무력화해, 이름이 정규식 문법으로 오해되지 않게 합니다. 'u' 플래그는 유니코드(한글) 문자를 정확히 다루기 위한 것입니다.
 return new RegExp('(?<![가-힣a-z0-9])(?:'+names.map(escapeRe).join('|')+')','u').test(squash(text).toLowerCase());
}

// ───────── 말투 단서 ─────────
// 말투 단서 정규식 모음(모두 squash+소문자화한 문장에 적용). 반응 종류별로 한 가지씩이며 cues()가 한꺼번에 검사합니다.
// - bye 작별 / greeting 인사 / thanks 고마움 / identity "너 누구야" / help "뭐 할 수 있어" / howAreYou "뭐해" / emotion 감정 표현
// - address "DJ·봇·AI"처럼 부르는 말 / botAddress 봇에게 직접 하는 말(아래 설명) / question 물음표·의문형 어미
// 인사 정규식의 '안녕(?!히)'는 "안녕히 가세요"(작별)를 인사로 잘못 읽지 않게 하는 부정 전방탐색입니다.
const RX={
 bye:/(?:안녕히\s*(?:계|가)|잘\s*자|굿\s*나잇|먼저\s*(?:갈게|가볼게|들어갈게|나갈게|자러)|가볼게|들어갈게|나갈게|이만\s*(?:가|갈|나)|퇴근|내일\s*(?:봐|또)|다음에\s*(?:봐|또)|자러\s*(?:갈|가)|바이바이|ㅂㅂ|빠이)/u,
 greeting:/(?:안녕(?!히)|안뇽|하이|헬로|할로|ㅎㅇ|방가|반가워|반갑|처음\s*(?:왔|와|뵙|인사)|왔어요|왔습니다|들어왔|굿\s*모닝|좋은\s*(?:아침|저녁|밤|하루)|하이루)/u,
 thanks:/(?:고마워|고맙|감사|땡큐|ㄱㅅ|thanks|thank\s*you)/u,
 identity:/(?:너\s*누구|넌\s*누구|누구세요|누구야|누구니|이름이?\s*(?:뭐|뭔)|이름\s*알려|정체가?\s*뭐|봇이야|봇이에요|사람이야|사람이에요|사람\s*맞|ai\s*야|로봇이야)/u,
 help:/(?:뭐\s*할\s*수|뭘\s*할\s*수|무슨\s*기능|기능\s*(?:뭐|알려)|도움말|사용법|명령어\s*(?:뭐|알려|없)|어떻게\s*써|뭐\s*시켜|뭐\s*물어|뭐가\s*가능)/u,
 howAreYou:/(?:뭐\s*해|뭐하|밥\s*(?:먹|드셨)|식사\s*(?:하|했)|잘\s*지냈|잘\s*있었|기분\s*어때|컨디션\s*어때|오늘\s*어땠)/u,
 emotion:/(?:심심|피곤|힘들|우울|슬퍼|슬프|외로|졸려|졸립|배고|행복|신나|기뻐|짜증|아파|아프|속상|보고\s*싶|그리워|떨려|무서|걱정|불안|스트레스|지쳤|지친|화나|억울)/u,
 address:/(?<![가-힣a-z0-9])(?:디제이|방장|봇|로봇|챗봇|에이아이)|(?<![a-z0-9])(?:dj|bot|ai)(?![a-z0-9])/u,
 // 봇에게 직접 하는 말: '봇아 뭐해', '챗봇님', 'bot' → 이름을 부른 것처럼 바로 대답 (로봇은 제외)
 // 스푼 봇 계정 닉네임이 방 설정의 봇 이름과 다를 수 있어서(예: 계정은 '라봇이', 설정은 '메이트') '○○봇아·○○봇님·○○봇이'처럼 부르는 말도 봇을 부른 것으로 봅니다.
 // '로봇이 청소해요'처럼 로봇 얘기는 제외합니다.
 botAddress:/(?<![가-힣a-z0-9])(?:봇|챗봇)|(?<![가-힣a-z0-9])[가-힣]{1,4}(?<!로)봇(?:아|야|님|이(?:야|아)?)(?![가-힣])|(?<![a-z0-9])bot(?![a-z0-9])/u,
 question:/[?？]|(?:뭐야|뭐예요|뭐에요|뭔가요|뭐지|어때요?|어떄요?|어떻게|인가요|나요|까요|ㄹ까요?|할까요?|할래요?)/u,
};
// 문장에서 말투 단서를 뽑아 {bye,greeting,thanks,identity,help,howAreYou,emotion,address,question} 불리언으로 돌려줍니다. 작별이면 인사는 false로 둡니다("잘 자요 안녕"의 중복 방지).
export function cues(text){
 // 각 RX 정규식에 .test()를 하면 "그 패턴이 문장 안에 있는가"가 true/false로 나옵니다. 영문은 소문자로 맞춰 대소문자 차이를 없앱니다.
 const t=squash(text).toLowerCase(),bye=RX.bye.test(t);
 return {bye,greeting:!bye&&RX.greeting.test(t),thanks:RX.thanks.test(t),identity:RX.identity.test(t),help:RX.help.test(t),howAreYou:RX.howAreYou.test(t),emotion:RX.emotion.test(t),address:RX.address.test(t),question:RX.question.test(t)};
}

// ───────── AI 없이도 하는 말동무 ─────────
export const fallbackChat='음, 그건 제가 잘 모르겠어요 ㅎㅎ 대신 "서울 날씨"나 "광주 맛집 추천"처럼 물어보면 알려드릴 수 있어요 ♡';
// 시(0~23, KST) → 시간대 이름: 5~10 morning, 11~17 day, 18~22 evening, 그 밖 night. 인사 문구 고를 때 씁니다.
const dayPart=hour=>hour>=5&&hour<11?'morning':hour>=11&&hour<18?'day':hour>=18&&hour<23?'evening':'night';
// 시간대별 인사 문구. {who}는 smallTalk가 "하늘님"처럼 바꾸고, 이름이 없으면 비웁니다(공백·문장부호를 정리).
const GREETINGS={
 morning:['{who} 좋은 아침이에요~ 오늘도 힘차게 시작해봐요 ♡','{who} 안녕하세요! 아침부터 와주셔서 반가워요 ㅎㅎ','굿모닝이에요 {who}! 오늘 하루도 잘 부탁해요 ♡','{who} 일찍 왔네요! 아침 챙겨 먹었어요? ㅎㅎ','좋은 아침이에요~ {who} 오늘 컨디션은 어때요?'],
 day:['{who} 안녕하세요~ 반가워요! 오늘 하루는 어때요? ♡','어서 와요 {who}! 편하게 놀다 가세요 ㅎㅎ','{who} 반가워요~ 오늘 기분은 어때요?','안녕하세요 {who}! 와줘서 고마워요 ♡','{who} 어서 와요~ 점심은 드셨어요? ㅎㅎ'],
 evening:['{who} 안녕하세요~ 오늘도 수고 많았어요 ♡','어서 와요 {who}! 오늘 하루는 어땠어요?','{who} 반가워요~ 저녁에 만나니 더 좋네요 ㅎㅎ','오늘 하루 수고했어요 {who}! 편하게 쉬다 가요 ♡','{who} 안녕하세요~ 저녁은 챙겨 드셨어요?'],
 night:['{who} 안녕하세요~ 이 밤에 와줘서 반가워요 ♡','어서 와요 {who}! 편안한 밤 보내고 있나요?','{who} 반가워요~ 밤엔 역시 라디오죠 ㅎㅎ','잠 안 오는 밤엔 같이 있어요 {who} ♡','{who} 안녕하세요~ 조용한 밤이네요 ㅎㅎ'],
};
const THANKS=['별말씀을요~ 도움이 됐다니 저도 기뻐요 ♡','언제든 편하게 말 걸어줘요 ㅎㅎ','에이~ 이 정도쯤이야요! 또 필요하면 불러줘요 ♡','천만에요~ 같이 얘기해서 저도 좋았어요 ㅎㅎ','도움이 됐다니 뿌듯해요! 언제든 말 걸어요 ♡','헤헷, 별거 아니에요~ 또 불러주세요!'];
const BYES=['{who} 살펴 가세요~ 오늘도 함께해서 즐거웠어요 ♡','푹 쉬세요 {who}! 다음에 또 만나요 ㅎㅎ','잘 가요~ 와줘서 고마웠어요 ♡','조심히 가요 {who}! 또 놀러 와요 ㅎㅎ','오늘도 고마웠어요~ 다음에 또 봐요 ♡'];
const NIGHT_BYES=['잘 자요 {who}~ 좋은 꿈 꿔요 ♡','{who} 푹 자고 내일 또 만나요 ㅎㅎ','편안한 밤 보내요~ 내일도 기다릴게요 ♡','{who} 좋은 꿈 꾸고 푹 쉬어요 ♡','늦은 시간까지 같이 있어 줘서 고마워요 ㅎㅎ 잘 자요~'];
const HOW=['저는 방송 들으면서 기다리고 있었어요 ㅎㅎ 오늘은 어떻게 지냈어요?','저야 늘 여기 있죠~ 오늘 하루는 어땠어요?','음~ 노래 들으면서 여러분 이야기 기다리고 있었어요 ㅎㅎ 오늘은 어때요?','저는 잘 지내요! {who} 오늘은 어떤 하루였어요?'];
const COMFORT=['그랬군요… 제가 옆에서 같이 있을게요 ♡','에고, 마음이 쓰였겠어요. 여기서 편하게 얘기해도 돼요 ㅎㅎ','{who} 오늘 고생 많았어요. 잠깐 쉬어가도 괜찮아요 ♡'];
// 규칙으로 답할 수 있는 말(인사·고마움·작별·소개·기능 문의 등)에만 대답하고, 모르는 말은 null입니다. emotion은 AI가 없을 때의 위로 한마디까지 허용합니다.
// smallTalk 동작: 입력이 비면 null → bye(22시~5시는 밤 인사) → thanks → identity → help → howAreYou → greeting(30자 이하) → emotion(옵션) 순서로 규칙에 맞으면 한 문구를 돌려주고, 아무 것도 안 맞으면 null입니다.
// int는 난수 정수 함수(테스트용 주입), hour는 KST 시(0~23), name은 청취자 닉네임(12자까지만 사용).
// memory(VarietyMemory)가 있으면 같은 자리에서 직전 문구를 피하고(scope 로 방별 구분), note 는 "아까 말한 것 기억해요" 같은 한마디(있으면 가끔 덧붙임).
export function smallTalk(text,{name='',botName=DEFAULT_CHAT_NAME,hour=12,int=randomIndex,emotion=false,memory=null,scope='',note=''}={}){
 const t=squash(text).toLowerCase();if(!t)return null;
 // who: 닉네임을 12글자까지만 쓰고 '님'을 붙인 호칭(이름이 없으면 빈 문자열). pick: 목록에서 무작위 한 개. say: 문구의 {who}를 호칭으로 바꾼 뒤 연속 공백을 하나로, 문장부호 앞 공백을 지웁니다(who가 비었을 때 생기는 어색한 공백 정리).
 const who=name?[...String(name)].slice(0,12).join('')+'님':'',pick=(list,key='')=>memory?memory.pick(`${scope}|${key}`,list,int):list[int(0,list.length-1)];
 // tail: 기억 한마디(note)가 있으면 3번 중 1번 꼴로 문장 뒤에 붙입니다(int(0,2)===0). 매번 붙으면 부담스러워서 가끔만 써요.
 const tail=()=>note&&int(0,2)===0?' '+note:'';
 const say=template=>template.replaceAll('{who}',who).replace(/\s+/gu,' ').replace(/\s+([!~?,.])/gu,'$1').trim();
 const c=cues(t);
 // 아래는 위에서부터 먼저 맞는 규칙 하나만 적용합니다(순서가 곧 우선순위). 작별 문구는 밤 10시~새벽 5시 전(hour>=22 또는 hour<5)이면 "잘 자요" 계열을 씁니다.
 if(c.bye)return say(pick(hour>=22||hour<5?NIGHT_BYES:BYES,'bye'));
 if(c.thanks)return say(pick(THANKS,'thanks'));
 if(c.identity)return `저는 ${botName}예요! DJ님 방송에서 수다도 떨고 날씨·맛집도 알려주는 채팅 친구(봇)예요 ♡`;
 if(c.help)return '저랑은 편하게 수다 떨면 돼요 ㅎㅎ "서울 날씨", "이번주 전국날씨", "광주 맛집 추천"처럼 말해도 알려드려요 ♡ 게임·신청곡은 !도움말';
 if(c.howAreYou)return say(pick(HOW,'how'))+tail();
 // 인사는 30자 이하 짧은 말일 때만 받습니다(긴 문장 속에 '안녕'이 우연히 들어간 경우를 인사로 오해하지 않기 위함).
 if(c.greeting&&[...t].length<=30)return say(pick(GREETINGS[dayPart(hour)],'greet'+dayPart(hour)))+tail();
 // 감정 종류(슬픔·피곤·기쁨 등)를 알아내 종류별 공감 문구를 씁니다. 종류를 못 알아내면 예전 COMFORT 목록을 씁니다.
 if(emotion&&c.emotion){const kind=emotionOf(t);return say(pick(EMOTION_REPLIES[kind]||COMFORT,'emo:'+(kind||'x')));}
 return null;
}

// ───────── 명령어 없이 하는 날씨·맛집·카페 질문 ─────────
// 자연어 날씨·맛집 질문에서 낱말을 쪼갤 때 쓰는 핵심 낱말. 긴 낱말이 먼저 오도록 정렬되어 있어야 합니다(예: '전국날씨'가 '날씨'보다 앞, '미세먼지'가 '먼지'보다 앞).
const KEYWORDS=['전국날씨','초미세먼지','미세먼지','기상특보','맛집추천','추천맛집','카페추천','추천카페','알려주세요','추천해주세요','알려줄래','알려줘','추천해줘','이번주','다음주','옷차림','시간별','브리핑','대한민국','우리나라','지역별','시도별','날씨','기온','우산','일출','일몰','특보','맛집','카페','오늘','내일','모레','글피'];
// 위 낱말을 앞뒤 공백으로 갈라 주는 정규식. 예: '서울날씨알려줘' → '서울 날씨 알려줘' 로 쪼개 낱말 단위로 볼 수 있게 합니다.
const SPLIT=new RegExp('('+KEYWORDS.map(escapeRe).join('|')+')','gu');
// 낱말 분류표(naturalRequest의 판별용): PERIODS 기간 / MARKERS "전국·전체·지역별" 표시 / WEATHER_NOUNS 날씨 관련 명사 / MODE_WORDS 부가 기능 낱말(우산·옷차림 등)
// DINING_NOUNS 맛집·카페 낱말 / CUES 부탁·질문 표시(알려줘·어때·추천 등) / RAIN_VERBS "비 와요" 류 동사 / PARTICLES 조사 / STRIP 낱말 끝 조사 떼기 / MEALS 식사시간.
const PERIODS=new Set(['이번주','다음주','오늘','내일','현재','지금']);
const MARKERS=new Set(['전국','전국날씨','대한민국','한국','우리나라','전체','전지역','각','각지역','지역','지역별','시도별','도별','지방별','전부','모든','모두']);
const WEATHER_NOUNS=new Set(['전국날씨','날씨','기온','온도','우산','옷차림','일출','일몰','미세먼지','초미세먼지','먼지','특보','기상특보','브리핑','시간별','시간대별','어제']);
const MODE_WORDS=new Set(['우산','옷차림','일출','일몰','미세먼지','초미세먼지','먼지','특보','기상특보','브리핑','시간별','시간대별','어제']);
const DINING_NOUNS=new Set(['맛집','맛집추천','추천맛집','카페','카페추천','추천카페']);
const CUES=new Set(['알려줘','알려줄래','알려주세요','알려줘요','알려','알려봐','말해줘','말해봐','보여줘','보여주세요','궁금','궁금해','궁금해요','어때','어때요','어떄','어떄요','어떻게','어떨까','어떨까요','어떤가요','추천','추천해줘','추천해주세요','추천해줄래','추천해','해줘','해주세요','줘','주세요','부탁','부탁해','부탁해요','있어','있나요','있을까','있을까요','올까','올까요','오나','오나요','오려나','오니','내려','뭐야','뭔가요','뭐지','몇','얼마','어디','어디야','좋을까','좋을까요','먹지','먹을까','갈까','ㄱㄱ','뭐','뭘','좀','확인','확인해줘','챙겨야','돼','될까','되나','되나요','필요해','필요할까','필요한가요','필요']);
const RAIN_VERBS=new Set(['와','와요','올까','올까요','오나','오나요','오려나','오니','옴','올지','내려','내리나','내릴까','오냐']);
const PARTICLES=/^(?:은|는|이|가|도|을|를|만|의|에|엔|에서|으로|로|랑|이랑|하고|과|와|요|야|이야|인데|인가|인가요|이에요|예요)$/u;
const STRIP=/(?:에서|에는|으로|은|는|이|가|도|을|를|만|의|에|엔|로)$/u;
const MEALS=new Set(['아침','점심','저녁']);
// 동네·역·거리 이름처럼 보이는 낱말(예: 역삼동, 광교역, 홍대거리). 지역 사전에 없어도 맛집·카페 검색어로는 받아 줍니다.
const LOCAL=/^[가-힣]{1,8}(?:동|구|시|군|읍|면|리|역|로|길|거리|시장|대학교|해수욕장)$/u;
// 날씨 서비스가 모르는 시간 표현(주말·지난주·올해 등)은 엉뚱한 날씨를 답하지 않도록 아예 다루지 않습니다. 낱말로 쪼개기 전에 원문에서 찾습니다.
const UNSUPPORTED_TIME=/(?:이번|다음)\s*주말|주말|지난\s*주|그제|그저께|올해|내년|이번\s*달|다음\s*달/u;
// 모레·글피는 날씨 서비스가 날짜로만 알아듣습니다. 이번 주를 넘어가면 다음 주 범위로 안내합니다.
// 모레·글피를 날씨 서비스가 알아듣는 날짜로 바꿉니다. 이번 주 범위 안이면 'YYYY-MM-DD', 넘어가면 '다음주 YYYY-MM-DD'.
const dayToken=(offset,now)=>{const date=shiftDate(koreaDate(now),offset);return weatherRange('thisWeek',now).dates.includes(date)?date:'다음주 '+date;};
// 반환: {kind:'날씨'|'전국날씨'|'맛집'|'카페', arg} — 기존 !명령어와 같은 형식이라 lifestyle.answer에 그대로 넣을 수 있습니다. 애매하면 null(=보통 대화로 넘김).
// 규칙: ① 날씨·맛집 같은 핵심 낱말이 있고 ② 알려줘·어때·? 같은 부탁/질문 표시가 있거나 군더더기 없는 명사구(예: "이번주 전국날씨")여야 합니다. "오늘 날씨 좋다" 같은 혼잣말은 건드리지 않습니다.
// naturalRequest 규칙 요약(예시):
// "서울 날씨 알려줘" → {kind:'날씨', arg:'서울'} / "이번주 전국날씨" → {kind:'전국날씨', arg:'이번주'} / "비 와요?" → {kind:'날씨', arg:'우산'} (물음표나 부탁 표시가 있을 때만)
// "광주 동명동 카페 추천해줘" → {kind:'카페', arg:'광주 동명동'} / "오늘 날씨 좋다" → null (혼잣말)
// 처리: 60자·12낱말 이하만 보고 → 낱말을 분류(기간·지역·부가기능·부탁표시·모르는 낱말) → 맛집·카페면 날씨 낱말이 섞였거나 지역 낱말이 너무 많으면 포기 → 날씨면 모르는 낱말이 거의 없을 때만 인정.
// isRegion(낱말)은 날씨 서비스가 아는 지역 이름인지 알려 주는 함수로 호출한 쪽(core.mjs)이 넣어 줍니다.
export function naturalRequest(message,{isRegion=()=>false,now=Date.now()}={}){
 const original=squash(message);if(!original||original.startsWith('!')||[...original].length>60)return null;
 // asked: 물음표(반각·전각)가 있는지. 부탁/질문 표시가 없는 혼잣말을 걸러내는 단서로 씁니다.
 const asked=/[?？]/u.test(original);
 // 전처리 체인: 소문자화 → '이번 주'·'다음 주'의 띄어쓰기를 붙여 한 낱말로 → 문장부호·이모지(\u{1F300}-\u{1FAFF} 범위)를 공백으로 → KEYWORDS 앞뒤에 공백을 넣어 붙어 쓴 말('서울날씨알려줘')을 낱말로 쪼갭니다.
 const text=original.toLowerCase().replace(/이번\s*주/gu,'이번주').replace(/다음\s*주/gu,'다음주').replace(/[?？!！.,，。~〜…·ㆍ"'“”‘’()（）[\]{}<>♡♥❤]|[\u{1F300}-\u{1FAFF}]/gu,' ').replace(SPLIT,' $1 ');
 const tokens=text.split(/\s+/u).filter(Boolean);if(!tokens.length||tokens.length>12)return null;
 // 분류 결과 보관함: period(기간 낱말) / kept(지역·식사·음식·동네 등 검색어로 남길 낱말) / unknown(어디에도 속하지 않은 낱말). 아래 불리언들은 각 종류의 낱말을 봤는지 표시합니다.
 const period=[],kept=[],unknown=[];let weather=false,dining='',mode='',marker=false,cue=false,rainWord=false,rainVerb=false;
 // 낱말을 하나씩 분류합니다. 위에서부터 먼저 맞는 분류 하나만 적용하고 continue로 다음 낱말로 넘어갑니다. base는 낱말 끝 조사(에서·은·는 등)를 뗀 형태('서울에서' → '서울')입니다.
 for(const token of tokens){
  const base=token.replace(STRIP,'');
  if(PERIODS.has(token)){period.push(token==='지금'?'현재':token);continue;}
  if(token==='모레'||token==='글피'){period.push(dayToken(token==='모레'?2:3,now));continue;}
  if(/^[월화수목금토일]요일$/u.test(token)){period.push(token);continue;}
  if(MARKERS.has(token)||MARKERS.has(base)){marker=true;if(token==='전국날씨')weather=true;continue;}
  if(WEATHER_NOUNS.has(token)){weather=true;if(MODE_WORDS.has(token))mode=token;continue;}
  if(DINING_NOUNS.has(token)){dining=token.includes('카페')?'카페':'맛집';continue;}
  if(token==='비'||token==='눈'){rainWord=true;continue;}
  if(RAIN_VERBS.has(token)){rainVerb=true;continue;}
  if(CUES.has(token)||CUES.has(base)){cue=true;continue;}
  if(PARTICLES.test(token))continue;
  if(isRegion(token)){kept.push(token);continue;}
  if(base&&isRegion(base)){kept.push(base);continue;}
  if(MEALS.has(token)||foodTypes.includes(token)||cafeTypes.includes(token)||LOCAL.test(token)){kept.push(token);continue;}
  if(RX.emotion.test(token))continue; // "배고파 맛집 추천해줘"의 "배고파"는 지역이 아니라 기분 표현입니다.
  unknown.push(token);
 }
 // 부탁/질문 표시가 하나라도 있으면(알려줘 같은 낱말 또는 물음표) 사용자가 정보를 요청한 것으로 봅니다.
 const hasCue=cue||asked;
 if(rainWord&&rainVerb&&hasCue){weather=true;mode||='우산';} // "비 와요!"처럼 부탁 표시가 없는 말은 혼잣말로 봅니다.
 // "뭐 입지", "옷 어떻게" 같은 말은 옷차림 질문으로 봅니다(mode||='옷차림'은 mode가 비어 있을 때만 값을 넣는 대입).
 if(/(?:뭐|뭘)\s*입|옷\s*(?:뭐|어떻게)/u.test(text)){weather=true;mode||='옷차림';}
 // 맛집·카페: 날씨 낱말이 섞였거나 모르는 낱말이 2개 이상이거나 검색어 낱말이 너무 많으면(부탁 표시가 있으면 4개, 없으면 3개 초과) 혼잣말로 보고 포기합니다.
 if(dining){
  if(weather||unknown.length>1||kept.length+unknown.length>(hasCue?4:3))return null;
  return {kind:dining,arg:[...kept,...unknown].join(' ')};
 }
 if(!weather||UNSUPPORTED_TIME.test(original))return null;
 // 날씨는 지역을 정확히 알아들어야 하므로 모르는 낱말이 있으면(부탁 표시가 있어도 하나까지만) 혼잣말로 보고 넘깁니다.
 const strange=unknown.length+kept.filter(word=>!isRegion(word)).length;
 if(strange>(hasCue?1:0))return null;
 // 전국 표시(marker)만 있고 구체적 지역이 없으면 '전국날씨', 지역이 있으면 일반 '날씨'입니다. arg는 기간·지역·부가기능을 공백으로 이어 붙인 인자로, !날씨 명령의 인자와 같은 모양입니다.
 const regions=kept.filter(word=>isRegion(word));
 return {kind:marker&&!regions.length?'전국날씨':'날씨',arg:[...period,...regions,mode].filter(Boolean).join(' ')};
}

// ───────── 언제 끼어들까 ─────────
// 방 단위 설정(chatMode)에 따라 부르는 말·이어 말하기·인사·질문·감정 표현에 답하고, 청취자끼리의 수다에는 끼어들지 않습니다.
// 메모리 상태만 가집니다(재시작하면 초기화). 한 사람이나 한 방이 대화를 독점해 채팅이 도배되지 않도록 횟수도 제한합니다.
// 메모리 상태: sessions(이어 말하기 만료 시각), logs·rooms(5분 안 대답 시각 기록), texts(같은 말 도배 방지), openers(방별 먼저 말 걸기 상태), speakers(방별 최근 채팅 청취자).
export class Conversation{
 constructor({int=randomIndex}={}){this.int=int;this.sessions=new Map();this.logs=new Map();this.rooms=new Map();this.texts=new Map();this.openers=new Map();this.speakers=new Map();
  // variety: 같은 상황에서 직전에 쓴 문구를 기억해 연속 반복을 피하는 장치(재시작하면 초기화되는 메모리 전용).
  this.variety=new VarietyMemory();}
 // 방송 채팅에 말한 청취자(DJ 제외)를 기억합니다. talked=true는 봇과 대화한 사람(우선해서 말 걸기)입니다.
 noteSpeaker(room,id,name,now,{talked=false}={}){
  // 닉네임은 정리 후 12글자까지만 저장합니다. 사용자 ID가 없거나, 닉네임이 비었거나, ID가 방 ID와 같으면(방송 주인 자신) 기록하지 않습니다.
  const nick=[...squash(name)].slice(0,12).join('');if(id===undefined||id===null||!nick||String(id)===String(room))return;
  const list=this.speakers.get(room)||new Map(),prev=list.get(String(id));
  // 지웠다가 다시 넣는 이유: Map은 넣은 순서를 기억하므로 "가장 최근에 말한 사람이 맨 뒤"가 되도록 순서를 갱신하기 위해서입니다. talked는 이전에 봇과 대화했고 15분 안이면 유지됩니다.
  list.delete(String(id));list.set(String(id),{name:nick,at:now,talked:talked||(!!prev?.talked&&now-prev.at<SPEAKER_MS)});
  // 메모리 관리: 15분 넘은 청취자 삭제, 방당 100명·전체 500방을 넘으면 가장 오래된 항목부터 삭제합니다.
  for(const [key,value] of list)if(now-value.at>SPEAKER_MS)list.delete(key);
  if(list.size>100)list.delete(list.keys().next().value);
  this.speakers.set(room,list);if(this.speakers.size>500)this.speakers.delete(this.speakers.keys().next().value);
 }
 // 이름으로 말을 걸 청취자: 봇과 대화한 사람 → 최근에 말한 사람 순. 바로 전에 부른 사람은 다른 사람이 있으면 건너뜁니다.
 // newcomer=true(채팅은 활발한데 봇과는 얘기하지 않을 때)면 아직 봇과 대화하지 않은 사람을 먼저 부릅니다.
 pickSpeaker(room,now,last='',{newcomer=false}={}){
  // 정렬: order가 1이면 봇과 대화한 사람(talked=true)이 앞, -1(newcomer)이면 대화 안 한 사람이 앞이고, 같으면 더 최근에 말한 사람이 앞입니다(true-false는 1, false-true는 -1로 계산됨).
  const order=newcomer?-1:1;
  const list=[...(this.speakers.get(room)||new Map()).entries()].filter(([,v])=>now-v.at<=SPEAKER_MS).sort((a,b)=>order*(b[1].talked-a[1].talked)||(b[1].at-a[1].at));
  const pick=list.find(([id])=>id!==last)||list[0];return pick?{id:pick[0],name:pick[1].name}:null;
 }
 // 여러 명을 한 번에 부를 때: 최근 채팅한 청취자 2~3명 (2명이 안 되면 null)
 pickGroup(room,now){
  const list=[...(this.speakers.get(room)||new Map()).values()].filter(v=>now-v.at<=SPEAKER_MS).sort((a,b)=>b.at-a.at).slice(0,3);
  return list.length>=2?list.map(v=>v.name):null;
 }
 // 방별 "먼저 말 걸기" 상태를 가져오고, 없으면 새로 만듭니다. lastActivity=마지막 채팅 시각, nextAt=다음에 말 걸 수 있는 시각, index=방 전체 문구 순번, turn/joinTurn=말 거는 유형의 돌려쓰기 순번.
 openerState(room,now){
  // 첫 말은 설정 간격을 기다리지 않고, 채팅이 FIRST_OPENER_MS 동안 조용하면 바로 겁니다. (그다음부터는 설정 간격)
  if(!this.openers.has(room))this.openers.set(room,{lastActivity:now,nextAt:now,index:this.int(0,OPENERS.length-1),turn:0,joinTurn:0});
  return this.openers.get(room);
 }
 // 방에 채팅이 있었음을 기록합니다(조용한 시간 계산 기준을 갱신하고, "아무도 채팅한 적 없음" 상태를 해제).
 noteActivity(room,now){const state=this.openerState(room,now);state.lastActivity=now;state.chatted=true;}
 // 방의 먼저 말 걸기 상태를 지워 처음부터 다시 시작하게 합니다.
 resetOpener(room){this.openers.delete(room);}
 // 봇이 먼저 말을 거는 때는 두 가지입니다. (둘 다 설정한 간격마다 최대 한 번)
 //  1) 채팅이 간격 동안 조용할 때 → 방 전체에 거는 말과 최근 채팅한 사람을 이름으로 부르는 말을 번갈아
 //  2) 채팅은 오가는데 봇이 간격 동안 아무 말도 안 했을 때(아무도 봇에게 말을 걸지 않음) → 최근 채팅한 청취자를 이름으로 불러 대화에 끼어듦
 // 반환: 보낼 문구(문자열) 또는 null. 문구를 낸 뒤에는 nextAt을 interval만큼 뒤로 미룹니다. 실제 전송 직전에 canDeliverOpener로 다시 확인하세요.
 takeOpener(room,now){
  if(!room.live||!canOpen(room.settings))return null;
  // interval: 설정(분)을 밀리초로 바꾼 값(분*60000). 아직 nextAt 전이면(쿨다운 중) 아무것도 하지 않습니다.
  const state=this.openerState(room.id,now),interval=room.settings.chatOpenerMinutes*60000;
  if(now<state.nextAt)return null;
  // wait: 한 번도 말을 건 적 없으면 1분(FIRST_OPENER_MS), 이후에는 설정 간격만큼 조용/침묵해야 합니다.
  // quiet: 마지막 채팅 후 wait 이상 지남(채팅이 조용함). botSilent: 봇의 마지막 대답 후 wait 이상 지남(lastResponse가 없으면 0으로 취급해 true).
  const wait=state.opened?interval:FIRST_OPENER_MS;
  const quiet=now-state.lastActivity>=wait,botSilent=now-(Number(room.lastResponse)||0)>=wait;
  // 말 거는 상대를 돌아가며 바꿉니다. (그 상대가 없으면 다음 차례로)
  const djName=[...squash(room.djProfile?.nickname||'')].slice(0,12).join('')||'DJ';
  // next: state[key] 번호를 한 칸씩 올려(끝에 닿으면 처음으로, %는 나머지 연산) 문구를 돌려 씁니다. 처음에는 무작위 번호에서 시작합니다.
  const next=(key,list)=>{state[key]=state[key]===undefined?this.int(0,list.length-1):(state[key]+1)%list.length;return list[state[key]];};
  // forms: 말 걸기 유형별 문구 만들기 함수 모음. room=방 전체, dj=DJ 호칭, group=최근 2~3명(2명 미만이면 null), one=한 명(바로 전에 부른 사람은 가능하면 건너뜀, 대상이 없으면 null).
  const forms={
   room:()=>{const text=OPENERS[state.index];state.index=(state.index+1)%OPENERS.length;return text;},
   dj:()=>next('djIndex',DJ_OPENERS).replaceAll('{dj}',djName),
   group:()=>{const names=this.pickGroup(room.id,now);return names?next('groupIndex',GROUP_OPENERS).replaceAll('{names}',names.map(name=>name+'님').join(', ')):null;},
   one:()=>{const who=this.pickSpeaker(room.id,now,state.lastSpeaker,{newcomer:!quiet});if(!who)return null;state.lastSpeaker=who.id;state.personalIndex=((state.personalIndex??this.int(0,PERSONAL_OPENERS.length-1))+1)%PERSONAL_OPENERS.length;return PERSONAL_OPENERS[state.personalIndex].replaceAll('{name}',who.name);}
  };
  // pick: 유형 순서표(order)를 state[key] 위치부터 차례로 시도해, 문구가 나오는 첫 유형을 쓰고 다음 차례 위치를 저장합니다. 유형이 null을 주면(대상 없음) 다음 유형으로 넘어가고, 모두 실패하면 null입니다.
  const pick=(order,key)=>{for(let i=0;i<order.length;i++){const at=(state[key]+i)%order.length,text=forms[order[at]]();if(text){state[key]=(at+1)%order.length;return text;}}return null;};
  let text;
  if(quiet){
   // 채팅이 조용할 때: 최근 채팅한 한 명 → 방 전체 → DJ → 여러 명
   text=pick(['one','room','dj','group'],'turn');
   state.busyAt=null;
  }else{
   if(!state.chatted||!botSilent||!room.settings.chatOpenerJoin)return null; // 아직 아무도 채팅하지 않았으면 조용해질 때를 기다림
   // 채팅은 오가는데 아무도 봇에게 말을 걸지 않을 때: 한 명(봇과 아직 얘기 안 한 사람 먼저) → 여러 명 → DJ
   text=pick(['one','group','dj'],'joinTurn');
   if(!text)return null;
   state.busyAt=now; // 채팅 중에 끼어드는 말은 누가 채팅해도 취소하지 않습니다.
  }
  // 말을 걸기로 했으니 "이미 한 번 말 걸었음"으로 표시하고, 다음 말 걸기 가능 시각을 설정 간격 뒤로 미룹니다(쿨다운).
  state.opened=true;
  state.nextAt=now+interval;
  return text;
 }
 // 문구를 만든 뒤 전송 전에 상황이 바뀌지 않았는지 확인합니다: 방송 중·설정 유지·그 사이 새 채팅이 없었고(busyAt 예외)·만든 지 30초 안일 때만 true.
 canDeliverOpener(room,created,now){
  // created: 문구를 만든 시각. busyAt===created는 "끼어들기 말 걸기"로 만든 문구(채팅 중이어도 취소하지 않음)이고, 아니면 만든 이후 새 채팅(lastActivity)이 없어야 합니다. 30초(30000ms)가 지난 문구는 낡았다고 보고 버립니다.
  const state=this.openers.get(room?.id);
  return !!(room?.live&&canOpen(room.settings)&&state&&(state.busyAt===created||state.lastActivity<created)&&now-created<30000);
 }
 // 전송에 성공한 문구를 90초 동안 기억해 두었다가, 그 질문에 대한 청취자 답을 AI가 맥락에 맞게 이어 가게 합니다(recentOpener).
 openerDelivered(room,text,now){
  const state=this.openers.get(room);if(state)state.prompt={text,expires:now+90000};
 }
 // 아직 90초가 지나지 않은 봇의 먼저 말(문구)을 돌려줍니다. 기능이 꺼졌거나 없거나 만료되었으면 빈 문자열이며, plan()의 opener 인자로 들어갑니다.
 recentOpener(room,settings,now){
  const prompt=this.openers.get(room)?.prompt;
  return canOpen(settings)&&prompt?.expires>now?prompt.text:'';
 }
 // 이 사용자가 아직 "이어 말하기" 구간(봇이 마지막으로 답한 뒤 sessionMs 동안)에 있는지.
 inSession(room,user,now){return (this.sessions.get(room+'|'+user)??0)>now;}
 // 대답을 내보내도 되는지(도배 방지). call=true(봇을 부름·이어 말하기)면 같은 사람 3초 간격·5분 20번(CALL_LIMIT)만, 그 밖에는 수다 정도(talk)별 간격·5분 한도를 씁니다.
 allow(room,user,now,{fast=false,talk=TALK.lively,call=false}={}){
  // 슬라이딩 윈도우: 기록된 대답 시각 중 최근 5분(300000ms) 안의 것만 셉니다. mine=이 사용자에게 한 대답들, theirs=이 방 전체에 한 대답들.
  // call이면 같은 사람에게 3초 간격·5분 20번까지만 보며, 방 전체 한도는 보지 않습니다. 그 외에는 최소 간격(fast면 더 짧은 fastGap)과 사람·방 횟수 한도를 모두 만족해야 합니다.
  const key=room+'|'+user,mine=(this.logs.get(key)||[]).filter(time=>time>now-300000),theirs=(this.rooms.get(room)||[]).filter(time=>time>now-300000);
  if(call)return !(mine.length&&now-mine.at(-1)<CALL_LIMIT.gap)&&mine.length<CALL_LIMIT.perUser;
  if(mine.length&&now-mine.at(-1)<(fast?talk.fastGap:talk.gap))return false;
  return mine.length<talk.perUser&&theirs.length<talk.perRoom; // 5분 안에 한 사람·한 방이 받을 수 있는 대답 수는 수다 정도에 따라 다름
 }
 // open=false는 AI가 끼어들지 않기로 한 경우입니다. 횟수·같은 말 도배는 세지만 "이어 말하기" 시간은 열지 않습니다.
 record(room,user,now,text='',{open=true,sessionMs=SESSION_MS}={}){
  // 대답한 시각을 사용자별·방별 목록에 추가합니다(5분 지난 기록은 이때 함께 버림). open이면 이어 말하기 만료 시각을 갱신하고, text가 있으면 도배 방지용으로 마지막 말을 기억합니다.
  const key=room+'|'+user;
  this.logs.set(key,[...(this.logs.get(key)||[]).filter(time=>time>now-300000),now]);this.rooms.set(room,[...(this.rooms.get(room)||[]).filter(time=>time>now-300000),now]);
  if(open)this.sessions.set(key,now+sessionMs);if(text)this.texts.set(key,{text,time:now});
  // 메모리 상한: 맵마다 2000개(rooms는 500개)를 넘으면 가장 먼저 들어온 항목부터 지웁니다.
  for(const map of [this.logs,this.sessions,this.texts])if(map.size>2000)map.delete(map.keys().next().value);
  if(this.rooms.size>500)this.rooms.delete(this.rooms.keys().next().value);
 }
 // 반환: null(가만히 있기) 또는 {kind:'service'|'chat', request, text, trigger, mayskip, fallback}
 // plan 결정 순서(위에서 아래로 먼저 맞는 것):
 // 1) 대답 모드 off·사용자 없음·명령어('!')·200자 초과·URL·자음/이모티콘만 있는 글·60초 안 같은 말 반복 → 대답 안 함(null)
 // 2) 방금 다른 답이 나간 직후(responseGap 초)는 건너뜀(단, 봇을 부르거나 이어 말하는 중이면 예외), '@사람' 지목은 봇을 부르지 않았으면 무시
 // 3) trigger 결정(우선순위): call(부름) > session(이어 말하기) > service(날씨·맛집 질문) > social(인사·작별·고마움 등) > opener(봇이 건넨 말에 대한 답) > guess(질문·감정·호칭) > all(모든 채팅)
 // 4) 조용 모드·call 모드 제한, 그리고 allow()의 횟수 제한을 통과해야 합니다.
 // 반환 kind는 서비스 요청이면 'service'(request 포함), 아니면 'chat'(AI 또는 fallback 문구로 대화)입니다.
 // note: 청취자가 앞서 한 말을 기억해 둔 한마디(없으면 ''). 규칙 기반 답(fallback)에 가끔 덧붙입니다.
 plan({roomId,event,settings,now,names=botNames(settings),isRegion=()=>false,lastResponse=0,opener='',note=''}){
  const talk=talkOf(settings);
  // 조용히 모드에서는 "모든 채팅에 대답"을 "자유 대화"처럼 줄여, 평범한 말에는 끼어들지 않습니다.
  let mode=settings?.chatMode??'auto';if(mode==='all'&&!talk.plainAll)mode='auto';
  if(mode==='off')return null;
  // 보낸 사람 ID가 없으면 상태를 기록할 수 없으므로 대답하지 않습니다. 아래 text는 공백·전각을 정리한 메시지입니다.
  const user=event.user?.id;if(!user)return null;
  const text=squash(event.message);
  // 빈 글, 명령어('!'로 시작, 다른 처리기가 담당), 200자 초과(채팅 한 줄 한도), 링크(http:// 또는 https://, 광고·스팸 방지)는 대화 대상이 아닙니다.
  if(!text||text.startsWith('!')||[...text].length>200||/https?:\/\//iu.test(text))return null;
  const lower=text.toLowerCase();
  if(!/[가-힣a-z0-9]/iu.test(lower)&&!/^(?:ㅎㅇ|ㅂㅂ|ㄱㅅ)/u.test(lower))return null; // ㅋㅋ·ㅠㅠ·이모티콘만 있는 반응에는 답하지 않음
  const repeated=this.texts.get(roomId+'|'+user);if(repeated&&repeated.text===text&&now-repeated.time<60000)return null; // 같은 말 도배 방지
  // called: 봇 이름을 부르거나 '봇아' 같은 호칭을 씀. session: 이 사용자가 봇과 이어 말하는 중. (lastResponse는 방에서 마지막으로 봇이 답한 시각, responseGap은 설정한 최소 간격(초, 기본 3초)이라 *1000으로 밀리초로 바꿉니다.)
  const called=callsBot(lower,names)||RX.botAddress.test(lower),session=this.inSession(roomId,user,now);
  // 방금 다른 답이 나갔으면 겹치지 않게 건너뜁니다. 단, 봇을 부르거나 이어 말하는 중이면 대기열로 보내 반드시 대답합니다.
  if(!called&&!session&&lastResponse&&now-lastResponse<(settings?.responseGap??3)*1000)return null;
  if(/^@\S+/u.test(text)&&!called)return null; // 다른 사람을 지목한 말
  // service: 날씨·맛집 질문으로 해석되면 {kind,arg}, 아니면 null. c: 말투 단서. social: 인사·작별·고마움·소개·기능 문의처럼 규칙만으로도 답할 수 있는 사교적 말(인사는 30자 이하만).
  const service=naturalRequest(text,{isRegion,now}),c=cues(text);
  const social=c.bye||c.thanks||c.identity||c.help||c.howAreYou||(c.greeting&&[...text].length<=30);
  const guess=talk.guess&&(c.question||c.emotion||c.address); // 부르지 않은 질문·감정 표현에 끼어드는 것도 조용히 모드에서는 하지 않음
  // all(모든 채팅에 대답)은 위에 해당하지 않는 평범한 말에도 대답합니다. (그래도 아래 횟수 제한과 도배 방지는 적용)
  const trigger=called?'call':session?'session':service?'service':social?'social':opener?'opener':guess?'guess':mode==='all'?'all':null;
  if(!trigger)return null;
  // 조용 모드(게임·자동 안내 쉬기)에서는 봇 이름을 직접 부를 때만 대답합니다. 대답 직후 이어 말하기(session)도 부르기 전까지는 하지 않습니다.
  if(settings?.quiet&&trigger!=='call')return null;
  if(mode==='call'&&!opener&&trigger!=='call'&&trigger!=='session')return null;
  // 도배 방지 한도 확인. fast는 부름·서비스 질문처럼 빨리 답해야 하는 경우(짧은 fastGap 적용)이고, 추측(guess)·사교(social)·전체(all) 끼어들기는 일반 gap을 씁니다. 부름·이어 말하기는 call 한도(CALL_LIMIT)를 씁니다.
  if(!this.allow(roomId,user,now,{fast:trigger!=='guess'&&trigger!=='social'&&trigger!=='all',talk,call:trigger==='call'||trigger==='session'}))return null;
  // 서비스 요청은 모드가 auto/all이거나, 봇을 불렀거나·이어 말하는 중이거나·봇이 건넨 말에 답하는 경우에만 실제 서비스로 처리합니다(call 모드에서는 따로 부르지 않으면 앞에서 이미 걸러짐).
  const wantsService=!!service&&(mode==='auto'||mode==='all'||called||session||!!opener);
  // mood: 이 말에서 알아낸 감정 종류(없으면 ''). AI 지침에 "먼저 공감하세요" 같은 안내를 붙이는 데 씁니다.
  return {kind:wantsService?'service':'chat',request:wantsService?service:null,text,trigger,mood:emotionOf(text),
   // 방 전체에 질문한 뒤에도 청취자끼리 나누는 말은 AI가 SKIP으로 건너뛸 수 있습니다.
   mayskip:trigger==='guess'||trigger==='opener',
   // fallback: AI를 쓸 수 없을 때 대신 보낼 규칙 기반 답(smallTalk, 없으면 null). 시각은 UTC에 9시간(32400000ms)을 더해 한국 시(0~23)로 바꿉니다. trim 설정이면 첫 문장만 남깁니다.
   fallback:((reply)=>talk.trim?firstSentence(reply):reply)(smallTalk(text,{name:event.user.nickname,botName:settings?.chatName||DEFAULT_CHAT_NAME,hour:new Date(now+32400000).getUTCHours(),int:this.int,emotion:true,memory:this.variety,scope:roomId,note}))};
 }
}
