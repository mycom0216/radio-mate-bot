// public/chat-levels.mjs — 봇 수다 단계(끄기·조용·보통·활발) 정의
// 채팅 명령 !봇수다 와 관리 화면의 단계 버튼이 같은 표(CHAT_LEVELS)를 씁니다. 서버·브라우저 양쪽에서 import 합니다.
// 연결: app.js(클릭 data-chat-level -> applyLevel -> /api/settings), extra-ui.mjs(자동채팅 화면의 버튼)
// 봇 수다 단계(끄기·조용·보통·활발): 채팅 명령(!봇수다)과 관리 화면 버튼이 같은 값을 씁니다.
// 단계마다 대답 방식(chatMode)·수다 정도(chatTalk)·먼저 말 걸기(chatOpener*)를 한꺼번에 바꿉니다.
export const CHAT_LEVELS={
  끄기:{chatMode:'off',chatTalk:'quiet',chatOpenerEnabled:false,chatOpenerMinutes:10,chatOpenerJoin:false},
  조용:{chatMode:'auto',chatTalk:'quiet',chatOpenerEnabled:true,chatOpenerMinutes:5,chatOpenerJoin:true},
  보통:{chatMode:'all',chatTalk:'normal',chatOpenerEnabled:true,chatOpenerMinutes:3,chatOpenerJoin:true},
  활발:{chatMode:'all',chatTalk:'lively',chatOpenerEnabled:true,chatOpenerMinutes:1,chatOpenerJoin:true},
};
export const LEVEL_TEXT={
  끄기:'명령어에만 대답하고 먼저 말 걸지 않아요',
  조용:'이름을 부르거나 "봇아"처럼 말을 걸면 바로 짧게 대답하고, 아무도 말을 안 걸어도 5분마다 DJ와 청취자들에게 먼저 말 걸어요',
  보통:'평범한 말에도 가끔 대답하고, 아무도 말을 안 걸어도 3분마다 DJ와 청취자들에게 먼저 말 걸어요',
  활발:'평범한 말에도 자주 대답하고, 1분마다 DJ와 청취자들에게 먼저 말 걸어요',
};

// 지금 설정이 어느 단계와 같은지 (DJ가 관리 화면에서 따로 바꿨으면 '직접 설정')
export function currentLevel(s){
  for(const [name,values] of Object.entries(CHAT_LEVELS)){
    if(name==='끄기'?s.chatMode==='off':Object.entries(values).every(([k,v])=>s[k]===v))return name;
  }
  return '직접 설정';
}

// 설정 객체 s 에 단계 값을 덮어씁니다(저장은 호출한 쪽이 /api/settings 로).
export function applyLevel(s,level){Object.assign(s,CHAT_LEVELS[level]);return s;}

// 관리 화면: 누르면 바로 저장되는 단계 버튼 (지금 단계는 강조 · aria-pressed)
export function chatLevelButtons(s){
  const now=currentLevel(s);
  const buttons=Object.keys(CHAT_LEVELS).map(level=>`<button type="button" data-chat-level="${level}" aria-pressed="${now===level}"${now===level?' class="primary"':''} title="${LEVEL_TEXT[level].replace(/"/gu,'&quot;')}">${level==='조용'?'조용히':level}</button>`).join('');
  const text=LEVEL_TEXT[now]||'관리 화면에서 대화 방식을 따로 정했어요. 버튼을 누르면 그 단계로 바뀝니다';
  return `<div class="line"><div><strong>봇 수다 · 지금 ${now==='조용'?'조용히':now}</strong><div class="small">${text.replace(/</gu,'&lt;')}. 버튼을 누르면 바로 저장돼요. (채팅: !봇수다 끄기 / 조용 / 보통 / 활발)</div></div></div><div class="actions" role="group" aria-label="봇 수다 단계">${buttons}</div>`;
}
