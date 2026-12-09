// ==============================================================================
// quiz.mjs : 초성 퀴즈 (개인 퀴즈 !퀴즈 + 모두 함께 푸는 자동 퀴즈)
// ==============================================================================
// 청취자 관점
//   !퀴즈        -> 나만의 문제 1개를 받음(초성 힌트+분류). 이후 "정답만 입력"하면 채점 (! 붙여도 됨)
//   !정답 단어   -> 명시적 정답 제출
//   !퀴즈 포기   -> 정답과 뜻을 보고 문제 종료
//   자동 퀴즈    -> DJ가 켜 두면 일정 간격(autoQuizMinutes, 기본 10분)마다 봇이 문제를 내고,
//                  방 전체에서 가장 먼저 맞힌 1명이 보상(EXP 또는 복권)을 받음.
// 보상: 정답 시 expChance(%) 확률로 EXP(quizExp), 아니면 복권(quizTickets장, 기본 1).
//
// 방 상태(r) 필드
//   설정  r.settings.{quiz, quiet, autoQuizEnabled, autoQuizMinutes, quizMinutes, quizExp,
//                     quizTickets, quizExpChance, quizQuestions, levelStep}
//   개인  r.users[id].quizRound(진행 중 문제), quizSeen(이미 낸 문제 id), exp, tickets, ticketRevision
//   자동  r.autoQuizRound(진행 중), autoQuizDueAt(다음 출제 시각), autoQuizPending(전송 대기 중 문제),
//         autoQuizSeen(이미 낸 문제 id), autoQuizSignature(설정 지문), lastResponse
//
// 호출 위치
//   core.mjs: playQuiz(명령 처리), plainQuizAnswer(명령어 없는 일반 채팅 정답 판정),
//   activeQuizRound(조용 모드·시간 확인), autoQuizCandidate/autoQuizDelivered(주기 처리에서 출제·전송 확인),
//   expireQuizRounds(시간 초과 처리).
//
// 설계 포인트
//   - 한 라운드는 한 번만 지급: 정답 시 즉시 라운드를 delete 하므로 같은 문제로 두 번 받을 수 없습니다.
//   - 자동 퀴즈는 "준비 -> 전송 확인 -> 활성화" 2단계: Spoon 에 실제로 메시지가 나갔을 때만 시간을 재기 시작
//     (전송 실패 중에 제한 시간이 흘러가 버리는 것을 방지).
//   - 대부분의 메시지는 clip()으로 200자 이내로 자릅니다(Spoon 채팅 제한).
import {randomUUID} from 'node:crypto';
// (영문 원문 주석) 청취자마다 독립된 라운드를 가지며, 풀린 라운드는 다시 지급되지 않습니다.
// Each listener has an independent round; a solved round cannot pay twice.
// 기본 문제 은행. [id, 정답, 분류, 뜻]. 방에 DJ 문제(r.settings.quizQuestions)가 없을 때 쓰는 기본값.
// 문제 문구는 항상 "초성을 보고…" 이며, 실제 초성은 quizHint(answer)가 정답에서 만들어 붙입니다.
const questions=[
  ['word-school','학교','건물','학생들이 배우고 생활하는 교육 기관'],
  ['word-highschool','고등학생','학생','고등학교에 다니는 학생'],
  ['word-developer','개발자','직업','소프트웨어나 제품 등을 설계하고 만드는 사람'],
  ['word-library','도서관','건물','책과 자료를 모아 읽거나 빌릴 수 있게 한 곳'],
  ['word-firefighter','소방관','직업','화재를 진압하고 사람을 구조하는 일을 하는 사람'],
  ['word-student','대학생','학생','대학교에 다니는 학생'],
  ['word-nurse','간호사','직업','환자를 돌보고 진료를 돕는 의료인'],
  ['word-hospital','병원','건물','환자를 진찰하고 치료하는 의료 기관'],
  ['word-elementary','초등학생','학생','초등학교에 다니는 학생'],
  ['word-radio','라디오','방송','전파나 인터넷을 통해 소리를 전하는 방송 또는 수신 장치'],
].map(([id,answer,category,meaning])=>({id,question:'초성을 보고 단어를 맞혀보세요.',answers:[answer],category,meaning}));
// 기본 문제를 깊은 복사로 돌려줌(설정에 넣은 뒤 DJ가 수정해도 원본 기본값이 오염되지 않게).
export const defaultQuizQuestions=()=>structuredClone(questions);
// 정답 비교용 정규화: 호환 문자 통일(NFKC), 모든 공백 제거, 소문자(ko-KR). "간 호 사"와 "간호사"를 같게 봅니다.
const normalize=text=>String(text).normalize('NFKC').replace(/\s+/gu,'').toLocaleLowerCase('ko-KR');
// 지금 풀 수 있는 문제: 개인 문제가 먼저, 없으면 모두 함께 푸는 자동 퀴즈입니다. 퀴즈가 꺼져 있거나 조용 모드이거나 시간이 지났으면 null입니다.
// 지금 이 사용자가 풀 수 있는 라운드 반환. 개인 라운드 우선, 없으면 공용 자동 라운드.
// 퀴즈 기능 꺼짐 / 조용 모드(quiet) / 제한 시간 지남이면 null.
export function activeQuizRound(r,u,now){
  if(!r?.settings?.quiz||r.settings.quiet)return null;
  const round=u?.quizRound||r.autoQuizRound;
  return round&&now<round.expiresAt?round:null;
}
// 명령어(!정답) 없이 입력한 말이 지금 풀 수 있는 문제의 정답과 같을 때만 그 정답(저장된 표기)을 돌려줍니다.
// "간호사"처럼 그냥 입력해도, "!간호사"처럼 느낌표만 붙여도 됩니다(진짜 명령어와 겹치는지는 호출하는 쪽이 가립니다).
// 틀린 말이나 일반 대화는 null이라 아무 반응도 하지 않습니다(자동 퀴즈 중 모든 채팅에 "오답"이 달리지 않게).
// "정답 간호사"·"정답은 간호사"·"간호사요"·"간호사입니다!"처럼 말끝만 다른 대답도 같은 답으로 봅니다.
// 명령어 없이 친 채팅이 정답이면 "저장된 표기의 정답"을, 아니면 null 을 돌려줌(null 이면 봇은 침묵).
// 예: "간호사" "!간호사" "정답은 간호사" "간호사입니다!" "간호사요ㅋㅋ" -> 모두 "간호사".
// 처리 단계: raw(맨 앞 ! 제거) -> bare(따옴표/괄호, "정답은" 접두, 끝의 웃음·기호 제거) -> plain(끝 "입니다/예요/요" 제거)
// 세 후보를 모두 정규화해 정답과 비교합니다. plain 은 어미를 잘라 내므로 "야"로 끝나는 정답이 걱정되지만,
// raw/bare 후보가 원문 그대로 남아 있어서 정답 자체는 항상 맞게 판정됩니다.
export function plainQuizAnswer(r,u,message,now){
  const round=activeQuizRound(r,u,now);
  if(!round||typeof message!=='string')return null;
  const raw=message.normalize('NFC').trim().replace(/^[!！]\s*/u,'');
  const bare=raw.replace(/^["'“‘(\[]+|["'”’)\]]+$/gu,'').replace(/^(?:정답은|정답이|정답:|정답|답은|답이|답:|답)\s*/u,'').replace(/[\s?？!！.~〜…,，♡♥ㅋㅎㅠㅜ]+$/u,'');
  const plain=bare.replace(/(?:이?에요|입니다|이요|이야|이다|예요|요|야)$/u,'');
  const typed=[raw,bare,plain].map(normalize).filter(Boolean);
  return round.answers.find(answer=>typed.includes(normalize(answer)))??null;
}
// 정답 -> 초성 힌트. 한글 음절은 초성(588 = 21중성*28종성 으로 나눈 몫), 글자/숫자는 "○", 그 외 기호는 그대로.
// 예: "간호사" -> "ㄱㅎㅅ", "DJ2" -> "○○○".
export function quizHint(answer){
  return [...String(answer).normalize('NFC')].map(char=>{
    const code=char.codePointAt(0)-0xac00;
    if(code>=0&&code<11172)return 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'[Math.floor(code/588)];
    return /[\p{L}\p{N}]/u.test(char)?'○':char;
  }).join('');
}
// 문자열을 코드포인트 기준 length(기본 200)자로 자름. 이모지를 반으로 가르지 않도록 .slice 대신 [...text] 사용.
const clip=(text,length=200)=>[...String(text)].slice(0,length).join('');
// 뜻이 없는 문제에 쓰는 기본 안내 문구
const meaning=round=>round.meaning||'이 문제의 뜻은 DJ가 아직 등록하지 않았습니다.';
// 자동 퀴즈 출제 간격(ms). 설정 분 단위(기본 10분) x 60000.
const autoDelay=r=>(r.settings.autoQuizMinutes||10)*60000;
// 자동 퀴즈 1문제 제한 시간(분): 개인 제한(quizMinutes, 기본 30)과 5분 중 작은 값. 공용 문제는 길어봐야 5분.
const autoMinutes=r=>Math.min(5,r.settings.quizMinutes||30);
// 자동 퀴즈 관련 설정들의 지문(JSON). DJ가 설정을 바꾸면 지문이 달라져 대기 중이던 문제를 폐기하고 새로 계산합니다.
const autoSignature=r=>JSON.stringify([r.settings.autoQuizMinutes,autoMinutes(r),r.settings.quizExp,r.settings.quizTickets,r.settings.quizExpChance,r.settings.quizQuestions]);
// 공용 자동 퀴즈가 시간 초과로 끝날 때: 라운드 삭제, 다음 출제 시각 예약, 로그 기록, 정답 공개 메시지 반환 {key,text}.
// key 는 같은 알림이 중복 전송되지 않게 하는 고유 키(outbox 중복 제거용).
function finishAutoQuiz(engine,room,now){
 const round=room.autoQuizRound;
 delete room.autoQuizRound;
 room.autoQuizDueAt=now+autoDelay(room);
 const answer=round.answers[0];
 const hint=clip(quizHint(answer),30);
 const category=clip(round.category||'단어',20);
 engine.store.log(room.id,'system','quiz-timeout',{questionId:round.id,automatic:true},now);
 return {key:`auto-quiz-timeout:${round.key}`,text:clip(`⏰ 자동 퀴즈 종료! 정답자가 없어요.\n힌트: ${hint} (${category})\n정답: ${answer}\n뜻: ${meaning(round)}`)};
}
// 공용 자동 퀴즈 안내문. 앞(prefix)+문제+뒤(suffix) 합이 200자를 넘지 않도록 문제 부분만 잘라 맞춥니다.
function roundText(round,label='모두 함께 자동 퀴즈!'){
 const prefix=`${label} 초성: ${clip(quizHint(round.answers[0]),30)} (힌트: ${clip(round.category||'단어',20)})\n`;
 const suffix=`\n정답만 입력하세요(! 붙여도 돼요) · ${round.minutes||30}분 제한 · 선착순 1명 EXP 또는 복권!`;
 return prefix+clip(round.question,Math.max(0,200-[...prefix+suffix].length))+suffix;
}
// (영문 원문 주석) 전송 전에 준비하고, Spoon 이 전달을 확인한 뒤에만 활성화합니다.
// Prepare before sending, activate only after Spoon confirms delivery.
// 주기 처리마다 호출: 지금 낼 자동 퀴즈 후보({key,round,text,signature,retryAt})를 만들어 r.autoQuizPending 에 담아 반환, 낼 게 없으면 null.
// 순서: 방송 중이 아니거나 기능 꺼짐 -> 상태 전부 초기화 / 조용 모드·진행 중 -> 대기 / 설정 지문 변경 -> 대기 문제 폐기 /
// 전송 대기 중이면 retryAt 이후에만 재시도 / 출제 시각 전이거나 누군가 개인 퀴즈 중이면 대기 /
// 이미 낸 문제(autoQuizSeen)는 제외하고, 다 낸 뒤에는 목록을 비우고 처음부터.
export function autoQuizCandidate(engine,r,now){
 if(!r.live||!r.settings.quiz||!r.settings.autoQuizEnabled){delete r.autoQuizDueAt;delete r.autoQuizPending;delete r.autoQuizRound;return null;}
 if(r.settings.quiet||r.autoQuizRound)return null;
 const signature=autoSignature(r);
 if(r.autoQuizSignature!==signature){r.autoQuizSignature=signature;delete r.autoQuizPending;r.autoQuizDueAt??=now+autoDelay(r);}
 if(r.autoQuizPending)return now>=r.autoQuizPending.retryAt?r.autoQuizPending:null;
 r.autoQuizDueAt??=now+autoDelay(r);
 if(now<r.autoQuizDueAt||Object.values(r.users).some(u=>u.quizRound))return null;
 const bank=r.settings.quizQuestions||[];if(!bank.length)return null;
 r.autoQuizSeen=Array.isArray(r.autoQuizSeen)?r.autoQuizSeen:[];
 let pool=bank.filter(q=>!r.autoQuizSeen.includes(q.id));if(!pool.length){r.autoQuizSeen=[];pool=bank;}
 const selected=pool[engine.int(0,pool.length-1)];
 const round={...selected,key:randomUUID(),reward:r.settings.quizExp,ticketReward:r.settings.quizTickets||1,expChance:r.settings.quizExpChance??50,minutes:autoMinutes(r)};
 return r.autoQuizPending={key:round.key,round,text:roundText(round),signature,retryAt:now};
}
// 전송 결과 콜백. kind: "sent" 성공 -> 라운드 활성화(제한 시간은 지금부터), 이미 낸 문제 기록.
// "retry"/"deferred" -> 15초 뒤 재시도 / 그 외(실패) -> 대기 문제 폐기, 다음 출제 시각 재예약.
// 그 사이에 방송이 끝났거나 설정이 바뀌었으면(지문 불일치) 활성화하지 않고 폐기.
export function autoQuizDelivered(engine,r,candidate,kind,now){
 if(r.autoQuizPending?.key!==candidate.key)return;
 if(!r.live||r.settings.quiet||!r.settings.quiz||!r.settings.autoQuizEnabled||autoSignature(r)!==candidate.signature){delete r.autoQuizPending;return;}
 if(kind==='sent'){
  r.autoQuizRound={...candidate.round,expiresAt:now+candidate.round.minutes*60000};
  (r.autoQuizSeen??=[]).push(candidate.round.id);delete r.autoQuizDueAt;delete r.autoQuizPending;
  r.lastResponse=now;engine.store.log(r.id,'system','auto-quiz',{questionId:candidate.round.id},now);
 }else if(kind==='retry'||kind==='deferred'){r.autoQuizPending.retryAt=now+15000;}
 else{delete r.autoQuizPending;r.autoQuizDueAt=now+autoDelay(r);engine.store.log(r.id,'system','auto-quiz-send-failed',{kind},now);}
}
// 주기 처리마다 호출: 시간 지난 공용/개인 라운드를 정리하고 알릴 메시지 목록([{key,text}])을 돌려줌. 개인 퀴즈는 해당 유저 이름으로 정답 공개.
export function expireQuizRounds(engine,room,now){
 const expired=[];
 if(room.autoQuizRound&&now>=room.autoQuizRound.expiresAt){
  expired.push(finishAutoQuiz(engine,room,now));
 }
 for(const user of Object.values(room.users)){
  const round=user.quizRound;if(!round||now<round.expiresAt)continue;
  delete user.quizRound;
  expired.push({key:`quiz-timeout:${user.id}:${round.key||round.expiresAt}`,text:clip(`${user.name}님 퀴즈 시간이 지났습니다. 정답: ${round.answers[0]}\n뜻: ${meaning(round)}\n!퀴즈로 다시 도전하세요.`)});
  engine.store.log(room.id,user.id,'quiz-timeout',{questionId:round.id},now);
 }
 return expired;
}
// !퀴즈 / !정답 명령 처리. 해당 명령이 아니면 null(다른 처리기로 넘김). 사용자 잘못은 fail(메시지)로 예외 처리.
// 흐름: 기능 꺼짐 확인 -> 자동 퀴즈 전송 중 안내 -> 공용 라운드 시간 초과 처리 -> !퀴즈 포기 -> !퀴즈(새 문제 발급/현재 문제 다시 보기) -> !정답 채점.
// 채점 성공 시: expChance% 확률로 EXP(아니면 복권). 경계값: 합계가 Number.isSafeInteger 를 벗어나면 지급 거부(오버플로 방지).
// 레벨 = floor(exp/levelStep)+1. 예) levelStep=100, exp 95 -> +10 이면 Lv.1 -> Lv.2 "레벨업!"
export function playQuiz(engine,r,u,cmd,arg,now,fail){
  if(!['퀴즈','정답'].includes(cmd))return null;
  if(!r.settings.quiz)fail('퀴즈가 꺼져 있습니다. !게임 on으로 켜거나 게임 설정에서 활성화하세요.');
  if(cmd==='퀴즈'&&arg&&arg!=='포기')fail('사용법: !퀴즈 → 정답만 입력 / !포기');
  if(cmd==='퀴즈'&&r.autoQuizPending&&!u.quizRound)return '자동 퀴즈를 전송 중입니다. 문제가 나오면 정답만 입력해 참여하세요.';
  const shared=r.autoQuizRound;
  let round=u.quizRound||shared;
  if(shared&&!u.quizRound&&now>=shared.expiresAt){
    return finishAutoQuiz(engine,r,now).text;
  }
  if(shared&&!u.quizRound&&cmd==='퀴즈')return arg==='포기'?'함께 푸는 자동 퀴즈입니다. 정답만 입력해 참여하세요. 중지는 DJ가 !자동퀴즈 off를 입력하세요.':roundText(shared);
  if(round&&now>=round.expiresAt){delete u.quizRound;return clip(`${u.name}님 퀴즈 시간이 지났습니다. 정답: ${round.answers[0]}\n뜻: ${meaning(round)}\n!퀴즈로 새 문제를 받아주세요.`);}
  if(cmd==='퀴즈'&&arg==='포기'){
    if(!round)fail('진행 중인 문제가 없습니다. !퀴즈로 문제를 받아 주세요.');
    delete u.quizRound;return clip(`정답은 ${round.answers[0]}! 뜻: ${meaning(round)}\n!퀴즈로 다음 문제에 도전해 보세요.`);
  }
  if(cmd==='퀴즈'){
    if(!round){
      u.quizSeen=Array.isArray(u.quizSeen)?u.quizSeen:[];
      const bank=r.settings.quizQuestions||questions;
      let pool=bank.filter(q=>!u.quizSeen.includes(q.id));
      if(!pool.length){u.quizSeen=[];pool=bank;}
      if(!pool.length)fail('등록된 퀴즈가 없습니다. DJ에게 문제 등록을 요청해 주세요.');
      const selected=pool[engine.int(0,pool.length-1)];u.quizSeen.push(selected.id);
      round=u.quizRound={...selected,key:randomUUID(),reward:r.settings.quizExp,ticketReward:r.settings.quizTickets||1,expChance:r.settings.quizExpChance??50,expiresAt:now+Math.min(30,r.settings.quizMinutes||30)*60000};
    }
    const prefix=`${clip(u.name,12)}님 퀴즈! 초성: ${clip(quizHint(round.answers[0]),30)} (힌트: ${clip(round.category||'단어',20)})\n`;
    const suffix=`\n정답만 입력하세요(! 붙여도 돼요) · ${Math.ceil((round.expiresAt-now)/60000)}분 · EXP ${round.expChance??100}% / 복권 ${100-(round.expChance??100)}% · !포기`;
    return prefix+clip(round.question,Math.max(0,200-[...prefix+suffix].length))+suffix;
  }
  if(!arg.trim())fail('사용법: 정답만 입력하세요(! 붙여도 돼요). 먼저 !퀴즈로 문제를 받아 주세요.');
  if(!round)fail('진행 중인 문제가 없거나 시간이 지났습니다. !퀴즈로 새 문제를 받아 주세요.');
  if(!round.answers.some(answer=>normalize(answer)===normalize(arg)))return `${u.name}님, 아쉬워요! 정답: ${quizHint(round.answers[0])} (초성) · 정답만 입력하세요 / !포기`;
  const expReward=engine.int(1,100)<=(round.expChance??100),reward=expReward?round.reward:0,tickets=expReward?0:(round.ticketReward||1);
  const next=u.exp+reward;
  if(!Number.isSafeInteger(next))fail('경험치가 처리 가능한 범위를 초과해 지급하지 않았습니다.');
  if(!Number.isSafeInteger(u.tickets+tickets))fail('복권 보유량이 처리 가능한 범위를 초과합니다.');
  const previousLevel=Math.floor(u.exp/r.settings.levelStep)+1,level=Math.floor(next/r.settings.levelStep)+1;
  u.exp=next;u.tickets+=tickets;if(tickets)u.ticketRevision=(u.ticketRevision||0)+1;
  if(round===shared){delete r.autoQuizRound;r.autoQuizDueAt=now+autoDelay(r);}else delete u.quizRound;
  engine.store.log(r.id,u.id,'minigame-quiz',{questionId:round.id,exp:reward,tickets,totalExp:next,level},now);
  return clip(`${u.name}님 정답! ${round.answers[0]} · ${expReward?'+'+reward+' EXP':'복권 '+tickets+'장 지급'}\n뜻: ${meaning(round)}\n누적 ${next.toLocaleString('ko-KR')} EXP · ${level>previousLevel?`레벨업! Lv.${previousLevel} → Lv.${level}`:`Lv.${level} · 다음 레벨까지 ${(r.settings.levelStep-next%r.settings.levelStep).toLocaleString('ko-KR')} EXP`}`);
}
