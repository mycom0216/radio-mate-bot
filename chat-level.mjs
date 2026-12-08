// 봇 수다 단계: DJ가 채팅 한 줄(!봇수다 조용)로 봇이 얼마나 말할지 정합니다.
// 단계마다 대답 방식(chatMode)·수다 정도(chatTalk)·먼저 말 걸기(chatOpener*)를 한꺼번에 바꿉니다.
import {CHAT_LEVELS,LEVEL_TEXT,currentLevel,applyLevel} from './public/chat-levels.mjs';
export {CHAT_LEVELS,LEVEL_TEXT,currentLevel,applyLevel};
const ALIASES={off:'끄기',꺼:'끄기',끔:'끄기',조용히:'조용',적게:'조용',quiet:'조용',normal:'보통',많이:'활발',lively:'활발'};
export function parseLevel(arg){
  const key=String(arg||'').trim().toLowerCase();
  const level=CHAT_LEVELS[key]?key:ALIASES[key];
  if(!level)throw Error('사용법: !봇수다 끄기 / 조용 / 보통 / 활발');
  return level;
}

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
