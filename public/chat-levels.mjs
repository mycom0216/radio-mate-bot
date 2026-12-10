// public/chat-levels.mjs — 봇 수다 단계(끄기·조용·보통·활발·최고) 정의
// 채팅 명령 !봇수다 와 관리 화면의 단계 버튼이 같은 표(CHAT_LEVELS)를 씁니다. 서버·브라우저 양쪽에서 import 합니다.
// 연결: app.js(클릭 data-chat-level -> applyLevel -> /api/settings), extra-ui.mjs(자동채팅 화면의 버튼)
// 봇 수다 단계(끄기·조용·보통·활발·최고): 채팅 명령(!봇수다)과 관리 화면 버튼이 같은 값을 씁니다.
// 단계마다 대답 방식(chatMode)·수다 정도(chatTalk)·먼저 말 걸기(chatOpener*)를 한꺼번에 바꿉니다.
// 필드 설명: chatMode=대답 방식(off 명령어만 / auto 부르거나 말 걸 때 / all 평범한 말에도), chatTalk=수다 정도(quiet·normal·lively·hyper), chatOpenerEnabled=먼저 말 걸기 사용, chatOpenerMinutes=먼저 말 걸기 간격(분), chatOpenerJoin=사람들이 채팅 중일 때도 끼어들어 말 걸기.
// 주의: 이 표를 바꾸면 currentLevel 이 '지금 단계' 를 판별하는 기준도 바뀝니다(옛 값으로 저장된 방은 '직접 설정' 으로 보임 -> chat-level.mjs 의 마이그레이션 참고). 또 LEVEL_TEXT 의 설명(분 수)도 같이 고치세요.
export const CHAT_LEVELS={
  끄기:{chatMode:'off',chatTalk:'quiet',chatOpenerEnabled:false,chatOpenerMinutes:10,chatOpenerJoin:false},
  조용:{chatMode:'auto',chatTalk:'quiet',chatOpenerEnabled:true,chatOpenerMinutes:5,chatOpenerJoin:true},
  보통:{chatMode:'all',chatTalk:'normal',chatOpenerEnabled:true,chatOpenerMinutes:3,chatOpenerJoin:true},
  활발:{chatMode:'all',chatTalk:'lively',chatOpenerEnabled:true,chatOpenerMinutes:1,chatOpenerJoin:true},
  // 최고: 활발보다 더 — 같은 사람에게 더 자주(4초), 방 전체 5분 60번까지, 더 긴 답(190자), 이어 말하기 5분. 먼저 말 걸기는 최소 간격인 1분 그대로.
  최고:{chatMode:'all',chatTalk:'hyper',chatOpenerEnabled:true,chatOpenerMinutes:1,chatOpenerJoin:true},
};
// 단계별 설명 문장(버튼 툴팁과 안내문에 쓰임). 분 단위 숫자는 CHAT_LEVELS 의 chatOpenerMinutes 와 사람이 직접 맞춰야 합니다(자동 연동 아님).
export const LEVEL_TEXT={
  끄기:'명령어에만 대답하고 먼저 말 걸지 않아요',
  조용:'이름을 부르거나 "봇아"처럼 말을 걸면 바로 짧게 대답하고, 아무도 말을 안 걸어도 5분마다 DJ와 청취자들에게 먼저 말 걸어요',
  보통:'평범한 말에도 가끔 대답하고, 아무도 말을 안 걸어도 3분마다 DJ와 청취자들에게 먼저 말 걸어요',
  활발:'평범한 말에도 자주 대답하고, 1분마다 DJ와 청취자들에게 먼저 말 걸어요',
  최고:'활발보다 더 신나게! 거의 모든 말에 더 자주·더 길게 대답하고, 1분마다 먼저 말 걸어요 (AI 사용량 많음)',
};

// 지금 설정이 어느 단계와 같은지 (DJ가 관리 화면에서 따로 바꿨으면 '직접 설정')
// 판별 규칙: '끄기' 는 chatMode==='off' 하나만 보고(다른 필드는 무시), 나머지 단계는 표의 모든 필드가 정확히 일치해야 합니다. 객체 순서대로 처음 일치하는 단계를 돌려줍니다. 어느 단계와도 안 맞으면 '직접 설정'.
export function currentLevel(s){
  for(const [name,values] of Object.entries(CHAT_LEVELS)){
    if(name==='끄기'?s.chatMode==='off':Object.entries(values).every(([k,v])=>s[k]===v))return name;
  }
  return '직접 설정';
}

// 설정 객체 s 에 단계 값을 덮어씁니다(저장은 호출한 쪽이 /api/settings 로).
// Object.assign 으로 s 를 직접 수정합니다(복사 아님). 모르는 level 이면 아무것도 바뀌지 않지만 오류도 없습니다 - 검증은 parseLevel 등 호출 쪽에서 합니다.
export function applyLevel(s,level){Object.assign(s,CHAT_LEVELS[level]);return s;}

// 관리 화면: 누르면 바로 저장되는 단계 버튼 (지금 단계는 강조 · aria-pressed)
// 반환: HTML 문자열(innerHTML 로 삽입). 주의: title 에는 따옴표를, 설명문에는 '<' 를 이스케이프합니다. 단계 이름은 코드의 고정 값이라 이스케이프하지 않으므로, 사용자 입력을 CHAT_LEVELS 키로 쓰면 안 됩니다.
// 버튼 클릭 처리는 app.js 가 data-chat-level 속성을 읽어서 합니다.
export function chatLevelButtons(s){
  const now=currentLevel(s);
  const buttons=Object.keys(CHAT_LEVELS).map(level=>`<button type="button" data-chat-level="${level}" aria-pressed="${now===level}"${now===level?' class="primary"':''} title="${LEVEL_TEXT[level].replace(/"/gu,'&quot;')}">${level==='조용'?'조용히':level}</button>`).join('');
  const text=LEVEL_TEXT[now]||'관리 화면에서 대화 방식을 따로 정했어요. 버튼을 누르면 그 단계로 바뀝니다';
  return `<div class="line"><div><strong>봇 수다 · 지금 ${now==='조용'?'조용히':now}</strong><div class="small">${text.replace(/</gu,'&lt;')}. 버튼을 누르면 바로 저장돼요. (채팅: !봇수다 끄기 / 조용 / 보통 / 활발 / 최고)</div></div></div><div class="actions" role="group" aria-label="봇 수다 단계">${buttons}</div>`;
}
