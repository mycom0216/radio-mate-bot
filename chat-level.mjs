// 봇 수다 단계: DJ가 채팅 한 줄(!봇수다 조용)로 봇이 얼마나 말할지 정합니다.
// 단계마다 대답 방식(chatMode)·수다 정도(chatTalk)·먼저 말 걸기(chatOpener*)를 한꺼번에 바꿉니다.
export const CHAT_LEVELS={
  끄기:{chatMode:'off',chatTalk:'quiet',chatOpenerEnabled:false,chatOpenerMinutes:10,chatOpenerJoin:false},
  조용:{chatMode:'auto',chatTalk:'quiet',chatOpenerEnabled:true,chatOpenerMinutes:10,chatOpenerJoin:true},
  보통:{chatMode:'all',chatTalk:'normal',chatOpenerEnabled:true,chatOpenerMinutes:5,chatOpenerJoin:true},
  활발:{chatMode:'all',chatTalk:'lively',chatOpenerEnabled:true,chatOpenerMinutes:3,chatOpenerJoin:true},
};
const ALIASES={off:'끄기',꺼:'끄기',끔:'끄기',조용히:'조용',적게:'조용',quiet:'조용',normal:'보통',많이:'활발',lively:'활발'};
export const LEVEL_TEXT={
  끄기:'명령어에만 대답하고 먼저 말 걸지 않아요',
  조용:'이름을 부르거나 "봇아"처럼 말을 걸면 바로 짧게 대답하고, 아무도 봇에게 말을 안 걸어도 10분마다 먼저 말 걸어요',
  보통:'평범한 말에도 가끔 대답하고, 아무도 봇에게 말을 안 걸어도 5분마다 먼저 말 걸어요',
  활발:'자주 대답하고, 3분마다 먼저 말 걸어요',
};

export function parseLevel(arg){
  const key=String(arg||'').trim().toLowerCase();
  const level=CHAT_LEVELS[key]?key:ALIASES[key];
  if(!level)throw Error('사용법: !봇수다 끄기 / 조용 / 보통 / 활발');
  return level;
}

// 지금 설정이 어느 단계와 같은지 (DJ가 관리 화면에서 따로 바꿨으면 '직접 설정')
export function currentLevel(s){
  for(const [name,values] of Object.entries(CHAT_LEVELS)){
    if(name==='끄기'?s.chatMode==='off':Object.entries(values).every(([k,v])=>s[k]===v))return name;
  }
  return '직접 설정';
}

export function applyLevel(s,level){Object.assign(s,CHAT_LEVELS[level]);return s;}

// 한 번만: 예전 기본값(모든 채팅에 대답·보통·3분마다 말 걸기) 그대로인 방은 '조용' 단계로 바꿉니다.
// DJ가 직접 바꾼 방은 그대로 두고, 대화 끼어들기도 예전처럼 켜 둡니다.
export function calmMigration(s){
  if(s.chatCalmApplied!==undefined)return s;
  const oldDefault=(s.chatMode===undefined||s.chatMode==='all')&&(s.chatTalk===undefined||s.chatTalk==='normal')&&(s.chatOpenerMinutes===undefined||s.chatOpenerMinutes===3);
  if(oldDefault){s.chatMode='auto';s.chatTalk='quiet';s.chatOpenerMinutes=10;s.chatOpenerJoin=true;}
  else s.chatOpenerJoin??=true;
  s.chatCalmApplied=true;
  return s;
}

// 한 번만: 청취자나 DJ가 봇에게 말을 안 걸어도 봇이 먼저 말 걸도록, 먼저 말 걸기가 켜진 방은 '채팅 중에도 말 걸기'를 켭니다.
// (조용 단계로 바꿀 때 잠깐 꺼 두었던 것을 되돌림. 먼저 말 걸기를 끈 방은 그대로)
export function openerJoinMigration(s){
  if(s.chatJoinApplied!==undefined)return s;
  if(s.chatOpenerEnabled!==false)s.chatOpenerJoin=true;
  s.chatJoinApplied=true;
  return s;
}
