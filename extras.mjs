// ==============================================================================
// extras.mjs : 방 설정(settings)의 "부가 기능" 기본값 / 마이그레이션 / 검증 + 키워드 자동응답, 자동채팅, 미니게임
// ==============================================================================
// r.settings 에 들어가는 다음 기능들의 설정을 한곳에서 관리합니다.
//   - 말투 훈련(tone-training), 봇 이름표, 채팅왕(chatRace*), 인사 없이 나간 청취자(hitRun*), 청취 보상(listen*)
//   - 퀴즈(quiz*, autoQuiz*), 미니게임 on/off(rps, dice, numberGuess)
//   - 자동채팅(autoChat*), 키워드 자동응답(autoReplies), 대화 방식(chat*: 봇과의 일반 대화)
// 핵심 개념
//   * extraDefaults()  : 새 방의 기본값.
//   * normalizeExtras(): 저장된 오래된 설정을 "한 번만" 새 기본값으로 이전(마이그레이션)하고 빠진 키를 기본값으로 채움.
//                       "...Applied" 플래그가 true 면 이미 이전한 방이므로 DJ가 고른 값을 다시 덮어쓰지 않습니다.
//   * validateExtras() : 설정 저장 직전 검증(관리 화면/명령). 범위를 벗어나면 사용자에게 보일 Error 를 던짐.
// 호출 위치: core.mjs (방 로드·설정 저장 시 normalizeExtras/validateExtras, 채팅 처리 시 keywordReply/keywordMatches,
//           주기 처리에서 autoChatCandidate, 명령 처리에서 playMiniGame).
import {defaultQuizQuestions} from './quiz.mjs';
import {toneDefaults,validateTone} from './tone-training.mjs';
import {calmMigration,openerJoinMigration,openerFasterMigration,chattyMigration} from './chat-level.mjs';
// 부가 기능 기본값 묶음. 눈여겨볼 값: 청취 보상 5분마다 복권 1장(하루 100장 한도), 퀴즈 기본 꺼짐(EXP 50, 복권 1장, EXP 확률 50%),
// 자동 퀴즈 10분 간격, 대화 방식 chatMode="all"(모든 채팅에 대답), 수다 정도 chatTalk="lively", 봇 이름 "메이트".
export function extraDefaults(){return {...toneDefaults(),botNameTag:false,chatRaceEnabled:true,chatRaceNotices:true,chatRaceRoulette:true,hitRunEnabled:false,hitRunMinutes:3,affinityNotices:true,listenRewards:true,listenMinutes:5,listenTickets:1,listenDailyCap:100,rps:false,dice:false,numberGuess:false,quiz:false,autoQuizEnabled:false,autoQuizMinutes:10,quizExp:50,quizTickets:1,quizExpChance:50,quizMinutes:30,quizQuestions:defaultQuizQuestions(),autoReplies:[],autoChatEnabled:false,autoChatMode:'sequential',autoChatMinutes:10,autoChatMessages:['방송에 오신 여러분, 반갑습니다! 명령어는 !도움말로 확인하세요.'],chatMode:'all',chatTalk:'lively',chatAllApplied:true,chatDjCall:true,chatDjAll:true,chatName:'메이트',chatPersona:'',chatOpenerEnabled:true,chatOpenerMinutes:1,chatOpenerJoin:true,chatLivelyApplied:true,chatCalmApplied:true,chatJoinApplied:true,chatFastApplied:true,chatChattyApplied:true};}
// 설정 보정(멱등). 아래 순서로 각 마이그레이션을 "각각 한 번만" 적용한 뒤 빠진 키를 기본값으로 채워 settings 를 돌려줍니다.
export function normalizeExtras(settings){
  // 첫 번째 마이그레이션: 예전에 저장된 방은 대화 방식을 "모든 채팅에 대답(all)"으로 바꿈(auto/미설정일 때만).
  // 이 기능이 생기기 전에 저장된 방은 한 번만 '모든 채팅에 대답'으로 바꿉니다. (이후에 DJ가 고른 방식은 그대로 유지)
  if(settings.chatAllApplied===undefined){if(settings.chatMode===undefined||settings.chatMode==='auto')settings.chatMode='all';settings.chatAllApplied=true;}
  // 두 번째: 예전 기본값(조용히 + 먼저 말 걸기 꺼짐)인 방을 보통 + 먼저 말 걸기 켬으로.
  // 봇이 먼저 말을 걸고 평범한 말에도 끼어들도록 바꾼 뒤, 예전 기본값(조용히·먼저 말 걸기 끔)인 방은 한 번만 보통·먼저 말 걸기 켬으로 바꿉니다.
  // 이후에 DJ가 다시 조용히로 바꾸거나 먼저 말 걸기를 끄면 그대로 유지합니다.
  if(settings.chatLivelyApplied===undefined&&settings.chatTalk!==undefined){if(settings.chatTalk==='quiet')settings.chatTalk='normal';if(settings.chatOpenerEnabled===false){settings.chatOpenerEnabled=true;if(settings.chatOpenerMinutes===5)settings.chatOpenerMinutes=3;}}
  settings.chatLivelyApplied=true;
  // 세 번째 이후는 chat-level.mjs 의 마이그레이션 함수들이 담당(조용 단계 -> 끼어들기 -> 더 자주 -> 활발 기본).
  // 봇이 너무 자주 말한다는 의견에 따라, 예전 기본값 그대로인 방은 한 번만 '조용' 단계로 바꿉니다.
  calmMigration(settings);
  // 아무도 봇에게 말을 안 걸어도 봇이 먼저 말 걸도록 (한 번만)
  openerJoinMigration(settings);
  // 먼저 말 걸기를 더 자주 (예전 단계 간격 그대로인 방만 한 번)
  openerFasterMigration(settings);
  // 기본 단계를 활발로 (기본 조용 그대로인 방만 한 번)
  chattyMigration(settings);
  const d=extraDefaults();for(const [key,value]of Object.entries(d))if(settings[key]===undefined)settings[key]=value;return settings;}
// 부가 설정 전체 검증. 먼저 normalizeExtras 로 빠진 값을 채우고 타입/범위를 하나씩 검사합니다.
// 주요 범위: 인사 없이 나간 기록 1~30분 / 퀴즈 EXP 확률 0~100%, 복권 1~100장, EXP 1~1,000,000, 제한시간 1~30분, 자동 퀴즈 간격 1~1440분 /
// 청취 보상 간격 1~120분·복권 1~100장·일일 한도 1~1000장 / 문제 최대 100개(정답 최대 10개·각 80자, 문제 200자) /
// 자동채팅 문구 최대 30개·각 200자·간격 1~1440분 / 봇 이름 2~12자(공백·특수문자 제한) / 키워드 응답 최대 30개(대기시간 1~3600초).
export function validateExtras(s){
  validateTone(s); // 말투 훈련 (예시·피할 말투)
  normalizeExtras(s);
  if(typeof s.botNameTag!=='boolean')throw Error('봇 이름 표시 설정은 ON/OFF 값이어야 합니다.');
  for(const key of ['chatRaceEnabled','chatRaceNotices','chatRaceRoulette'])if(typeof s[key]!=='boolean')throw Error('채팅 순위 설정은 ON/OFF 값이어야 합니다.');
  if(typeof s.hitRunEnabled!=='boolean'||!Number.isInteger(s.hitRunMinutes)||s.hitRunMinutes<1||s.hitRunMinutes>30)throw Error('인사 없이 나간 청취자 기록은 ON/OFF와 1~30분으로 설정하세요.');
  if(!Number.isInteger(s.quizExpChance)||s.quizExpChance<0||s.quizExpChance>100||!Number.isSafeInteger(s.quizTickets)||s.quizTickets<1||s.quizTickets>100)throw Error('퀴즈 EXP 확률은 0~100%, 복권 보상은 1~100장으로 설정하세요.');
  if(typeof s.listenRewards!=='boolean'||!Number.isInteger(s.listenMinutes)||s.listenMinutes<1||s.listenMinutes>120||!Number.isInteger(s.listenTickets)||s.listenTickets<1||s.listenTickets>100||!Number.isInteger(s.listenDailyCap)||s.listenDailyCap<1||s.listenDailyCap>1000)throw Error('청취 보상은 간격 1~120분, 복권 1~100장, 일일 한도 1~1000장으로 설정하세요.');
  for(const key of ['rps','dice','numberGuess','quiz','autoQuizEnabled','autoChatEnabled','affinityNotices'])if(typeof s[key]!=='boolean')throw Error('미니게임·자동채팅 ON/OFF 값을 확인하세요.');
  if(!Number.isSafeInteger(s.quizExp)||s.quizExp<1||s.quizExp>1000000)throw Error('퀴즈 정답 경험치는 1~1,000,000 EXP 정수로 입력하세요.');
  if(!Number.isInteger(s.autoQuizMinutes)||s.autoQuizMinutes<1||s.autoQuizMinutes>1440)throw Error('자동 퀴즈 간격은 1~1440분으로 입력하세요.');
  if(!Number.isSafeInteger(s.quizMinutes)||s.quizMinutes<1||s.quizMinutes>30)throw Error('퀴즈 제한시간은 1~30분으로 입력하세요.');
  if(!Array.isArray(s.quizQuestions)||s.quizQuestions.length>100||s.quiz&&!s.quizQuestions.length)throw Error('퀴즈는 최대 100문제이며 사용하려면 한 문제 이상 등록하세요.');
  const questionIds=new Set();for(const q of s.quizQuestions){
    if(!q||typeof q.id!=='string'||!/^[\w-]{1,64}$/.test(q.id)||questionIds.has(q.id)||typeof q.question!=='string'||!q.question.trim()||q.question.length>200||!Array.isArray(q.answers)||!q.answers.length||q.answers.length>10||q.answers.some(a=>typeof a!=='string'||!a.trim()||a.length>80))throw Error('퀴즈 문제는 1~200자, 정답은 각 1~80자·최대 10개로 입력하세요.');
    questionIds.add(q.id);
    for(const [field,max]of [['category',40],['meaning',200]])if(q[field]!==undefined&&(typeof q[field]!=='string'||q[field].length>max))throw Error('퀴즈 힌트·뜻의 입력 길이를 확인하세요.');
  }
  if(!['sequential','random'].includes(s.autoChatMode)||!Number.isInteger(s.autoChatMinutes)||s.autoChatMinutes<1||s.autoChatMinutes>1440)throw Error('자동채팅 방식·간격(1~1440분)을 확인하세요.');
  if(!Array.isArray(s.autoChatMessages)||s.autoChatMessages.length>30||s.autoChatMessages.some(t=>typeof t!=='string'||!t.trim()||t.length>200)||s.autoChatEnabled&&!s.autoChatMessages.length)throw Error('자동채팅 문구는 각 1~200자, 최대 30개로 등록하세요.');
  // chatMode 의미: off=끄기 / call=이름을 부르거나 이어 말할 때만 / auto=인사·질문·날씨·맛집에도 먼저 대답 / all=모든 채팅에 대답.
  // 명령어 없는 대화: off=끄기 · call=이름을 부르거나 이어 말할 때만 · auto=인사·질문·날씨·맛집에도 먼저 대답
  if(typeof s.chatName==='string')s.chatName=s.chatName.trim();
  if(!['off','call','auto','all'].includes(s.chatMode))throw Error('대화 방식은 끄기·부르면 대답·자유 대화·모든 채팅에 대답 중에서 선택하세요.');
  if(!['quiet','normal','lively','hyper'].includes(s.chatTalk))throw Error('수다 정도는 조용히·보통·활발·최고 중에서 선택하세요.');
  if(typeof s.chatAllApplied!=='boolean')throw Error('대화 방식 이전 설정 값이 올바르지 않습니다.');
  if(typeof s.chatDjCall!=='boolean')throw Error('DJ가 봇 이름을 부르면 대답하는 설정은 켬/끔이어야 합니다.');
  if(typeof s.chatDjAll!=='boolean')throw Error('DJ 본인의 모든 채팅에 대답하는 설정은 켬/끔이어야 합니다.');
  if(typeof s.chatOpenerJoin!=='boolean')throw Error('대화에 끼어들기 설정은 ON/OFF 값이어야 합니다.');
  if(typeof s.chatOpenerEnabled!=='boolean'||!Number.isInteger(s.chatOpenerMinutes)||s.chatOpenerMinutes<1||s.chatOpenerMinutes>30)throw Error('먼저 말 걸기는 ON/OFF와 1~30분 사이의 간격을 입력하세요.');
  if(typeof s.chatName!=='string'||!/^[^\s@!"'`<>]{2,12}$/u.test(s.chatName))throw Error('봇 이름은 공백 없이 2~12자로 입력하세요.');
  if(typeof s.chatPersona!=='string'||[...s.chatPersona].length>200)throw Error('말투·분위기 설명은 200자 이하로 입력하세요.');
  if(!Array.isArray(s.autoReplies)||s.autoReplies.length>30)throw Error('키워드 응답은 최대 30개입니다.');
  const ids=new Set();for(const rule of s.autoReplies){if(typeof rule.id!=='string'||!/^[\w-]{1,64}$/.test(rule.id)||ids.has(rule.id)||typeof rule.keyword!=='string'||!rule.keyword.trim()||rule.keyword.length>50||typeof rule.text!=='string'||!rule.text.trim()||rule.text.length>200||!['exact','contains'].includes(rule.match)||typeof rule.enabled!=='boolean'||!Number.isInteger(rule.cooldown)||rule.cooldown<1||rule.cooldown>3600)throw Error('키워드·응답 문구·대기시간(1~3600초)을 확인하세요.');ids.add(rule.id);}
}
// 키워드 비교용 정규화(NFKC, 앞뒤 공백 제거, 소문자).
const normal=value=>String(value).normalize('NFKC').trim().toLocaleLowerCase('ko-KR');
// 키워드 규칙에 걸리는 말인지만 검사(쿨다운·기록 변경 없음). 걸리면 자동 대화는 끼어들지 않고 키워드 응답이 우선합니다.
// match: exact(완전 일치) / contains(포함).
// DJ가 만든 키워드 규칙에 걸리는 말인지만 검사합니다(대기시간·기록 변경 없음). 걸리면 자동 대화는 끼어들지 않고 키워드 응답이 우선합니다.
export function keywordMatches(settings,message){
  const text=normal(message);
  return (settings.autoReplies||[]).some(rule=>rule.enabled&&(rule.match==='exact'?text===normal(rule.keyword):text.includes(normal(rule.keyword))));
}
// 키워드 자동응답 1건 처리. 반환 {text:null} (응답 없음) 또는 {text, ruleId}.
// 응답하지 않는 경우: 조용 모드, 사용자 id 없음, 전체 응답 간격(responseGap 초) 이내, 규칙별 쿨다운(rule.cooldown 초) 이내.
// 규칙 id 를 키로 쓰는 autoReplyTimes 는 defineProperty 로 설정해 "__proto__" 같은 id 로도 프로토타입이 오염되지 않게 합니다. {name} 은 닉네임으로 치환.
export function keywordReply(r,event,now){
  const s=r.settings;if(s.quiet||!event.user?.id||now-r.lastResponse<s.responseGap*1000)return {text:null};
  const message=normal(event.message);
  for(const rule of s.autoReplies){
    if(!rule.enabled)continue;const key=normal(rule.keyword);if(!(rule.match==='exact'?message===key:message.includes(key)))continue;
    const last=r.autoReplyTimes&&Object.hasOwn(r.autoReplyTimes,rule.id)?r.autoReplyTimes[rule.id]:undefined;
    if(last!==undefined&&now-last<rule.cooldown*1000)continue;
    r.autoReplyTimes??={};Object.defineProperty(r.autoReplyTimes,rule.id,{value:now,enumerable:true,writable:true,configurable:true});r.lastResponse=now;
    return {text:rule.text.replaceAll('{name}',event.user.nickname||'청취자'),ruleId:rule.id};
  }return {text:null};
}
// 자동채팅(정해 둔 문구를 주기적으로 보냄) 후보. 시간이 안 됐으면 null, 됐으면 {text,index,signature}.
// 설정(간격·방식·문구)이 바뀌면 signature 가 달라져 타이머를 새로 시작. sequential 은 index 순서대로 순환, random 은 무작위.
// 실제 전송 후 index 를 올리는 일은 호출하는 쪽(core)이 합니다.
export function autoChatCandidate(r,now,int){
  const s=r.settings;if(!s.autoChatEnabled||!s.autoChatMessages.length)return null;
  const signature=JSON.stringify([s.autoChatMinutes,s.autoChatMode,s.autoChatMessages]);
  if(r.autoChat?.signature!==signature)r.autoChat={signature,dueAt:now+s.autoChatMinutes*60000,index:0};
  if(now<r.autoChat.dueAt)return null;
  const index=s.autoChatMode==='random'?int(0,s.autoChatMessages.length-1):r.autoChat.index%s.autoChatMessages.length;
  return {text:s.autoChatMessages[index],index,signature};
}
// 미니게임 명령 처리: !가위바위보 / !묵찌빠 / !주사위 / !숫자맞히기. 해당 명령이 아니면 null. 꺼져 있으면 fail(안내).
// 반환: 사용자에게 보낼 문자열. 결과는 engine.store.log 로 minigame-* 이름으로 기록.
export function playMiniGame(engine,r,u,cmd,arg,now,fail){
  const key=({'가위바위보':'rps','묵찌빠':'rps','주사위':'dice','숫자맞히기':'numberGuess'})[cmd];if(!key)return null;
  if(!r.settings[key])fail(`${cmd} 게임이 꺼져 있습니다. !게임 on으로 켜거나 게임 설정에서 활성화하세요.`);
  let text,result;
  if(cmd==='묵찌빠'){
    // 묵찌빠 규칙(원문): 가위바위보로 공격권을 정한 뒤 묵·찌·빠. 공격하는 쪽과 같은 것을 내면 공격 성공, 다르면 묵>찌>빠>묵 으로 이긴 쪽이 공격권을 가집니다.
    // 상태 u.mjp = {attacker:'user'|'bot', round, at}. 10판 넘기면 무승부, 10분 동안 입력이 없으면 새로 시작.
    // 묵찌빠: 먼저 가위바위보로 공격권을 정하고, 이어서 묵·찌·빠를 냅니다. 공격하는 쪽과 같은 것을 내면 공격 성공(승리),
    // 다르면 묵>찌>빠>묵으로 이긴 쪽이 공격권을 가져갑니다. 10판 안에 끝나지 않으면 무승부이고 10분 동안 입력이 없으면 새로 시작합니다.
    const rps=['가위','바위','보'],mjp=['묵','찌','빠'],beatsRps={'가위':'보','바위':'가위','보':'바위'},beatsMjp={'묵':'찌','찌':'빠','빠':'묵'};
    let state=u.mjp&&now-u.mjp.at<600000?u.mjp:null;if(u.mjp&&!state)delete u.mjp;
    if(!state){
      if(!rps.includes(arg))fail('사용법: !묵찌빠 가위/바위/보 (이긴 쪽이 공격권) → 이어서 !묵찌빠 묵/찌/빠');
      const bot=rps[engine.int(0,2)];
      if(arg===bot){text=`${u.name}: ${arg} / 봇: ${bot} → 비겼어요. 다시 !묵찌빠 가위/바위/보`;result={phase:'rps',choice:arg,bot,outcome:'무승부'};}
      else{const win=beatsRps[arg]===bot;u.mjp={attacker:win?'user':'bot',round:0,at:now};
        text=`${u.name}: ${arg} / 봇: ${bot} → ${win?'승리! 공격권은 당신에게':'패배… 봇이 공격권을 가져갔어요'}. 이제 !묵찌빠 묵/찌/빠`;result={phase:'rps',choice:arg,bot,outcome:win?'승리':'패배'};}
    }else{
      if(!mjp.includes(arg))fail(`사용법: !묵찌빠 묵/찌/빠 (지금 ${state.attacker==='user'?'당신':'봇'}의 공격권)`);
      const bot=mjp[engine.int(0,2)];state.round++;state.at=now;
      if(arg===bot){const won=state.attacker==='user';delete u.mjp;
        text=`${u.name}: ${arg} / 봇: ${bot} → 같아요! ${won?'공격 성공, 당신의 승리!':'봇의 공격 성공, 패배했어요'}`;result={phase:'mjp',choice:arg,bot,outcome:won?'승리':'패배',rounds:state.round};}
      else{const userWins=beatsMjp[arg]===bot;state.attacker=userWins?'user':'bot';
        if(state.round>=10){delete u.mjp;text=`${u.name}: ${arg} / 봇: ${bot} → 10판 동안 승부가 안 났어요. 무승부!`;result={phase:'mjp',choice:arg,bot,outcome:'무승부',rounds:state.round};}
        else{text=`${u.name}: ${arg} / 봇: ${bot} → ${userWins?'당신이':'봇이'} 공격권! (${state.round}/10) 다음 !묵찌빠 묵/찌/빠`;result={phase:'mjp',choice:arg,bot,outcome:'진행',attacker:state.attacker,rounds:state.round};}}
    }
  // 가위바위보: 봇이 무작위로 하나 내고 즉시 승패 판정(무승부 포함). 저장 상태 없음.
  }else if(key==='rps'){
    const choices=['가위','바위','보'];if(!choices.includes(arg))fail('사용법: !가위바위보 가위/바위/보');
    const bot=choices[engine.int(0,2)],outcome=arg===bot?'무승부':({'가위':'보','바위':'가위','보':'바위'})[arg]===bot?'승리':'패배';
    text=`${u.name}: ${arg} / 봇: ${bot} → ${outcome}`;result={choice:arg,bot,outcome};
  // 주사위: 1~6 중 하나를 맞혀 보거나(맞히면 "맞혔습니다!") 숫자 없이 굴리기만 가능. "자동"은 숫자 없는 것과 같음.
  }else if(key==='dice'){
    if(arg==='자동')arg='';
    if(arg&&!/^[1-6]$/.test(arg))fail('사용법: !주사위 또는 !주사위 1~6');const rolled=engine.int(1,6);
    text=`${u.name}님의 주사위: ${rolled}${arg?Number(arg)===rolled?' · 맞혔습니다!':' · 아쉽게 빗나갔어요.':''}`;result={rolled,guess:arg?Number(arg):null};
  }else{
    // 숫자맞히기: 1~100 비밀 숫자를 7번 안에 맞히기. u.numberGame = {secret, attempts}. 맞히거나 7회 소진하면 게임 삭제, "초기화"로 중도 리셋.
    if(arg==='초기화'){delete u.numberGame;return '숫자맞히기를 초기화했습니다. !숫자맞히기 1~100으로 새로 시작하세요.';}
    if(!/^\d{1,3}$/.test(arg)||Number(arg)<1||Number(arg)>100)fail('사용법: !숫자맞히기 1~100 (7번 안에 맞히기) / !숫자맞히기 초기화');
    u.numberGame??={secret:engine.int(1,100),attempts:0};const game=u.numberGame,guess=Number(arg);game.attempts++;
    const solved=guess===game.secret,over=game.attempts>=7;
    text=solved?`${u.name}님 정답! ${game.secret} · ${game.attempts}번 만에 성공했습니다.`:over?`7번의 기회를 모두 사용했습니다. 정답은 ${game.secret}! 다음 입력부터 새 게임입니다.`:`${guess}보다 ${guess<game.secret?'큰':'작은'} 숫자입니다. (${game.attempts}/7회)`;
    result={guess,attempts:game.attempts,solved,over};if(solved||over)delete u.numberGame;
  }
  engine.store.log(r.id,u.id,`minigame-${key}`,result,now);return text;
}
