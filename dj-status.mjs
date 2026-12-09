// ==============================================================================
// dj-status.mjs : DJ 상태 표시 (자리비움·화장실·통화 중 ...)
// ==============================================================================
// DJ가 채팅 명령(예: !자리비움 10분)이나 관리 화면에서 상태를 정하면, 청취자가 "DJ 어디 갔어?" 같은 질문을 했을 때
// 봇이 상태와 경과/복귀 예정 시간을 알려 줍니다.
// 방 상태 r 필드: r.djStatus = {text, since(시작 ms), backAt?(복귀 예정 ms)}
// 규칙: 상태 문구 최대 30자 / 복귀 예정은 1~180분 / 해제를 잊어도 12시간 뒤엔 자동으로 "없음" 취급.
// 호출 위치: core.mjs (명령 처리, 대화방 응답), 관리 화면 API.
// DJ 상태(자리비움·화장실·통화 중 등)를 채팅 명령·관리 화면·청취자 대화방에서 함께 쓰는 규칙입니다.
// 방 데이터의 r.djStatus = { text, since } 로 저장합니다.
// 자주 쓰는 상태 단축어 -> 실제 표시 문구.
export const DJ_STATUS_PRESETS={잠시:'잠시 자리비움',자리비움:'자리비움',화장실:'화장실',통화중:'통화 중',일중:'일하는 중',식사중:'식사 중'};
// 상태 해제를 뜻하는 단어들.
export const DJ_STATUS_CLEAR=['해제','끝','복귀','off'];
// 상태 문구 최대 30자.
export const DJ_STATUS_MAX=30;
// 잊고 해제하지 않은 상태는 12시간(TTL) 뒤 자동 무효.
// 깜빡 잊고 해제하지 않은 상태는 12시간 뒤 없는 것으로 봅니다.
export const DJ_STATUS_TTL=12*3600000;
// 밀리초 -> "5분" / "2시간 5분" / "2시간". 최소 1분으로 표시(0분이라고 말하지 않음).
export function djElapsed(ms){const m=Math.max(1,Math.round(ms/60000));return m<60?`${m}분`:`${Math.floor(m/60)}시간${m%60?` ${m%60}분`:''}`;}
// 유효한(12시간 이내, 값이 정상인) 상태만 {text,since,backAt?} 로 복사해 돌려주고, 아니면 null. 저장 객체를 그대로 노출하지 않으려는 복사입니다.
export function activeDjStatus(r,now=Date.now()){const s=r?.djStatus;return s&&typeof s.text==='string'&&Number.isFinite(s.since)&&now-s.since<DJ_STATUS_TTL?{text:s.text,since:s.since,...(Number.isFinite(s.backAt)?{backAt:s.backAt}:{})}:null;}
// "자리비움 10분" -> {text:"자리비움", minutes:10}. 끝에 "N분"이 없으면 minutes:null. N 이 1~180 밖이면 분 표시는 떼고 minutes:null.
// '10분' 처럼 끝에 붙은 복귀 예정 시간을 떼어 냅니다. (1~180분)
export function parseAway(text){const m=String(text||'').trim().match(/^(.*?)\s*(\d{1,3})\s*분$/u);if(!m)return {text:String(text||'').trim(),minutes:null};const minutes=Number(m[2]);return {text:m[1].trim(),minutes:minutes>=1&&minutes<=180?minutes:null};}
// 상태 저장/해제. text 가 null/빈 문자열이면 해제하고 {cleared:true, previous}. 문자열이 아니면 status 400 Error, 30자 초과도 400.
// 연속 공백은 한 칸으로 정리. minutes>0 이면 backAt = now + minutes분.
// 상태 문구를 정하거나(text) 해제합니다(null 또는 빈 글자). 해제하면 이전 상태를 돌려줍니다.
export function setDjStatus(r,text,now=Date.now(),minutes=null){
  if(text===null||text===undefined||(typeof text==='string'&&!text.trim())){const prev=activeDjStatus(r,now);delete r.djStatus;return {cleared:true,previous:prev};}
  if(typeof text!=='string')throw Object.assign(Error('DJ 상태 문구를 확인하세요.'),{status:400});
  const clean=text.replace(/\s+/gu,' ').trim();
  if([...clean].length>DJ_STATUS_MAX)throw Object.assign(Error(`DJ 상태는 ${DJ_STATUS_MAX}자 이내로 입력하세요.`),{status:400});
  r.djStatus={text:clean,since:now};if(Number.isFinite(minutes)&&minutes>0)r.djStatus.backAt=now+minutes*60000;return {cleared:false,status:{...r.djStatus}};
}
// 청취자에게 보여 줄 한 줄. 상태 없음 -> "DJ는 지금 방송 중입니다."
// 예: "DJ 상태: 화장실 (3분 전부터) · 약 7분 뒤 복귀 예정" (복귀 예정이 지났으면 "곧 돌아올 거예요").
export function djStatusLine(r,now=Date.now()){
  const s=activeDjStatus(r,now);if(!s)return 'DJ는 지금 방송 중입니다.';
  const back=s.backAt?(s.backAt>now?` · 약 ${djElapsed(s.backAt-now)} 뒤 복귀 예정`:' · 곧 돌아올 거예요'):'';
  return `DJ 상태: ${s.text} (${djElapsed(now-s.since)} 전부터)${back}`;
}
