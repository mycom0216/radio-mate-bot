// 봇 수다 단계: DJ가 채팅 한 줄(!봇수다 조용)로 봇이 얼마나 말할지 정합니다.
// 단계마다 대답 방식(chatMode)·수다 정도(chatTalk)·먼저 말 걸기(chatOpener*)를 한꺼번에 바꿉니다.
import {CHAT_LEVELS,LEVEL_TEXT,currentLevel,applyLevel} from './public/chat-levels.mjs';
export {CHAT_LEVELS,LEVEL_TEXT,currentLevel,applyLevel};
const ALIASES={off:'끄기',꺼:'끄기',끔:'끄기',조용히:'조용',적게:'조용',quiet:'조용',normal:'보통',많이:'활발',lively:'활발'};
// !봇상태: 봇이 대화하는지, 안 한다면 왜인지와 어떻게 켜는지 한 줄로 알려 줍니다. (200자 이내)
const MODE_TEXT={all:'모든 채팅에 대답',auto:'자유 대화',call:'부르면 대답',off:'꺼짐'};
export function botStatusText(s,{dj=false}={}){
  const level=currentLevel(s),name=s.chatName||'메이트';
  const parts=[`🤖 봇 상태: 수다 ${level==='조용'?'조용히':level}`,`대화 ${MODE_TEXT[s.chatMode]||s.chatMode}`,`먼저 말 걸기 ${s.chatOpenerEnabled&&s.chatMode!=='off'&&!s.quiet?s.chatOpenerMinutes+'분마다':'꺼짐'}`,`조용 모드 ${s.quiet?'ON':'OFF'}`,`부르는 말: ${name}아 · 봇아`];
  const warn=s.botOff?'⚠ 봇이 꺼져 있어요 (!봇켜기)':s.chatMode==='off'?`⚠ 명령어에만 대답해요${dj?' (켜기: !봇수다 조용)':''}`:s.quiet?`⚠ 조용 모드라 부를 때만 대답해요${dj?' (끄기: !조용 off)':''}`:'';
  return [parts.join(' · '),warn].filter(Boolean).join(' ').slice(0,200);
}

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

// 한 번만: 먼저 말 걸기를 더 자주 하도록 단계별 간격을 줄였습니다(조용 10→5 · 보통 5→3 · 활발 3→2분).
// 예전 단계 값 그대로인 방만 새 간격으로 바꾸고, DJ가 직접 정한 간격은 그대로 둡니다.
const OLD_LEVEL_MINUTES={quiet:10,normal:5,lively:3};
export function openerFasterMigration(s){
  if(s.chatFastApplied!==undefined)return s;
  const level=Object.entries({quiet:'조용',normal:'보통',lively:'활발'}).find(([talk])=>s.chatTalk===talk)?.[1];
  if(level&&s.chatOpenerEnabled!==false&&s.chatMode!=='off'&&s.chatOpenerMinutes===OLD_LEVEL_MINUTES[s.chatTalk])s.chatOpenerMinutes=CHAT_LEVELS[level].chatOpenerMinutes;
  s.chatFastApplied=true;
  return s;
}

// 한 번만: 운영자 요청으로 기본 단계를 '활발'(말 많이 · 1분마다 먼저 말 걸기)로 올렸습니다.
// 기본 '조용' 단계 그대로인 방만 활발로 바꾸고, 끄기·보통·직접 설정한 방은 그대로 둡니다. (조용 모드 스위치는 건드리지 않음)
export function chattyMigration(s){
  if(s.chatChattyApplied!==undefined)return s;
  if(currentLevel(s)==='조용')applyLevel(s,'활발');
  s.chatChattyApplied=true;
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
