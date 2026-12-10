// ==============================================================================
// chat-level.mjs : 봇 수다 단계 (!봇수다 끄기/조용/보통/활발) 와 !봇상태, 설정 마이그레이션
// ==============================================================================
// 단계 하나가 여러 설정(chatMode 대답 방식, chatTalk 수다 정도, chatOpenerEnabled/Minutes 먼저 말 걸기 ...)을 한꺼번에 바꿉니다.
// 단계 정의(CHAT_LEVELS, applyLevel, currentLevel, LEVEL_TEXT)는 브라우저와 서버가 함께 쓰는 public/chat-levels.mjs 에 있고,
// 여기서는 그것을 다시 내보내면서(re-export) 명령 파싱, 상태 문구, "한 번만 적용되는 마이그레이션"을 더합니다.
// 방 상태: r.settings 의 chat* 필드들, chat*Applied 플래그(이미 마이그레이션한 방 표시)
// 호출 위치: core.mjs (!봇수다 / !봇상태), extras.mjs 의 normalizeExtras(마이그레이션들 호출).
// 마이그레이션 공통 원칙: 플래그(chatXxxApplied)가 undefined 일 때만 1회 실행 -> DJ가 이후에 직접 바꾼 값은 존중.
// 봇 수다 단계: DJ가 채팅 한 줄(!봇수다 조용)로 봇이 얼마나 말할지 정합니다.
// 단계마다 대답 방식(chatMode)·수다 정도(chatTalk)·먼저 말 걸기(chatOpener*)를 한꺼번에 바꿉니다.
import {CHAT_LEVELS,LEVEL_TEXT,currentLevel,applyLevel} from './public/chat-levels.mjs';
export {CHAT_LEVELS,LEVEL_TEXT,currentLevel,applyLevel};
// !봇수다 인자 별칭 -> 정식 단계 이름. (영문 off/quiet/normal/lively, "꺼/끔", "조용히/적게", "많이" 등)
const ALIASES={off:'끄기',꺼:'끄기',끔:'끄기',조용히:'조용',적게:'조용',quiet:'조용',normal:'보통',많이:'활발',lively:'활발',max:'최고',hyper:'최고',최고활발:'최고',완전활발:'최고',풀:'최고',풀가동:'최고',폭주:'최고'};
// !봇상태 응답: 봇이 대화하는지, 안 한다면 이유와 켜는 방법을 한 줄로(최대 200자). dj=true 면 DJ용 해결 명령 안내도 포함.
// !봇상태: 봇이 대화하는지, 안 한다면 왜인지와 어떻게 켜는지 한 줄로 알려 줍니다. (200자 이내)
// chatMode 값 -> 한국어 설명.
const MODE_TEXT={all:'모든 채팅에 대답',auto:'자유 대화',call:'부르면 대답',off:'꺼짐'};
// 상태 한 줄 조립. 먼저 말 걸기는 "켜짐 + 대화 꺼짐 아님 + 조용 모드 아님"일 때만 "N분마다", 아니면 "꺼짐".
// 경고 우선순위: 봇 꺼짐(botOff) > 명령어에만 대답(chatMode=off) > 조용 모드(quiet).
export function botStatusText(s,{dj=false}={}){
  const level=currentLevel(s),name=s.chatName||'메이트';
  const parts=[`🤖 봇 상태: 수다 ${level==='조용'?'조용히':level}`,`대화 ${MODE_TEXT[s.chatMode]||s.chatMode}`,`먼저 말 걸기 ${s.chatOpenerEnabled&&s.chatMode!=='off'&&!s.quiet?s.chatOpenerMinutes+'분마다':'꺼짐'}`,`조용 모드 ${s.quiet?'ON':'OFF'}`,`부르는 말: ${name}아 · 봇아`];
  const warn=s.botOff?'⚠ 봇이 꺼져 있어요 (!봇켜기)':s.chatMode==='off'?`⚠ 명령어에만 대답해요${dj?' (켜기: !봇수다 조용)':''}`:s.quiet?`⚠ 조용 모드라 부를 때만 대답해요${dj?' (끄기: !조용 off)':''}`:'';
  return [parts.join(' · '),warn].filter(Boolean).join(' ').slice(0,200);
}

// !봇수다 인자 -> 단계 이름. 소문자로 바꿔 정식 이름이면 그대로, 아니면 별칭 표에서 찾고, 없으면 사용법 Error.
export function parseLevel(arg){
  const key=String(arg||'').trim().toLowerCase();
  const level=CHAT_LEVELS[key]?key:ALIASES[key];
  if(!level)throw Error('사용법: !봇수다 끄기 / 조용 / 보통 / 활발 / 최고');
  return level;
}

// 마이그레이션 1: 예전 기본값(모든 채팅 대답·보통·3분 말 걸기) 그대로인 방을 "조용" 단계로 낮춤(자유 대화, 10분 간격).
// 이미 DJ가 바꾼 방은 그대로 두되 "대화 끼어들기"만 켭니다.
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

// 마이그레이션 2: 먼저 말 걸기 간격을 단계별로 단축(조용 10->5분, 보통 5->3분, 활발 3->2분).
// 옛 단계 값 그대로인 방만 새 값으로 바꾸고, 직접 정한 간격은 유지.
// 한 번만: 먼저 말 걸기를 더 자주 하도록 단계별 간격을 줄였습니다(조용 10→5 · 보통 5→3 · 활발 3→2분).
// 예전 단계 값 그대로인 방만 새 간격으로 바꾸고, DJ가 직접 정한 간격은 그대로 둡니다.
// 이전 단계별 먼저 말 걸기 간격(분) - "손대지 않은 방" 판별용.
const OLD_LEVEL_MINUTES={quiet:10,normal:5,lively:3};
// 위 마이그레이션 2 구현. 단계가 정해져 있고 말 걸기 켜짐 + 대화 꺼짐 아님 + 간격이 옛 값과 같을 때만 새 단계 간격으로.
export function openerFasterMigration(s){
  if(s.chatFastApplied!==undefined)return s;
  const level=Object.entries({quiet:'조용',normal:'보통',lively:'활발'}).find(([talk])=>s.chatTalk===talk)?.[1];
  if(level&&s.chatOpenerEnabled!==false&&s.chatMode!=='off'&&s.chatOpenerMinutes===OLD_LEVEL_MINUTES[s.chatTalk])s.chatOpenerMinutes=CHAT_LEVELS[level].chatOpenerMinutes;
  s.chatFastApplied=true;
  return s;
}

// 마이그레이션 3: 기본 단계를 "활발"(말 많이, 1분마다 먼저 말 걸기)로. 현재 "조용"인 방만 올리고 끄기/보통/직접 설정은 그대로. 조용 모드(quiet) 스위치는 건드리지 않음.
// 한 번만: 운영자 요청으로 기본 단계를 '활발'(말 많이 · 1분마다 먼저 말 걸기)로 올렸습니다.
// 기본 '조용' 단계 그대로인 방만 활발로 바꾸고, 끄기·보통·직접 설정한 방은 그대로 둡니다. (조용 모드 스위치는 건드리지 않음)
// 위 마이그레이션 3 구현.
export function chattyMigration(s){
  if(s.chatChattyApplied!==undefined)return s;
  if(currentLevel(s)==='조용')applyLevel(s,'활발');
  s.chatChattyApplied=true;
  return s;
}

// 마이그레이션 4: 먼저 말 걸기가 켜진 방은 "채팅 중에도 말 걸기(chatOpenerJoin)"를 켬(조용 단계 전환 때 꺼졌던 것을 복구). 먼저 말 걸기를 끈 방은 그대로.
// 한 번만: 청취자나 DJ가 봇에게 말을 안 걸어도 봇이 먼저 말 걸도록, 먼저 말 걸기가 켜진 방은 '채팅 중에도 말 걸기'를 켭니다.
// (조용 단계로 바꿀 때 잠깐 꺼 두었던 것을 되돌림. 먼저 말 걸기를 끈 방은 그대로)
// 위 마이그레이션 4 구현.
export function openerJoinMigration(s){
  if(s.chatJoinApplied!==undefined)return s;
  if(s.chatOpenerEnabled!==false)s.chatOpenerJoin=true;
  s.chatJoinApplied=true;
  return s;
}
