// DJ 상태(자리비움·화장실·통화 중 등)를 채팅 명령·관리 화면·청취자 대화방에서 함께 쓰는 규칙입니다.
// 방 데이터의 r.djStatus = { text, since } 로 저장합니다.
export const DJ_STATUS_PRESETS={잠시:'잠시 자리비움',자리비움:'자리비움',화장실:'화장실',통화중:'통화 중',일중:'일하는 중',식사중:'식사 중'};
export const DJ_STATUS_CLEAR=['해제','끝','복귀','off'];
export const DJ_STATUS_MAX=30;
// 깜빡 잊고 해제하지 않은 상태는 12시간 뒤 없는 것으로 봅니다.
export const DJ_STATUS_TTL=12*3600000;
export function djElapsed(ms){const m=Math.max(1,Math.round(ms/60000));return m<60?`${m}분`:`${Math.floor(m/60)}시간${m%60?` ${m%60}분`:''}`;}
export function activeDjStatus(r,now=Date.now()){const s=r?.djStatus;return s&&typeof s.text==='string'&&Number.isFinite(s.since)&&now-s.since<DJ_STATUS_TTL?{text:s.text,since:s.since,...(Number.isFinite(s.backAt)?{backAt:s.backAt}:{})}:null;}
// '10분' 처럼 끝에 붙은 복귀 예정 시간을 떼어 냅니다. (1~180분)
export function parseAway(text){const m=String(text||'').trim().match(/^(.*?)\s*(\d{1,3})\s*분$/u);if(!m)return {text:String(text||'').trim(),minutes:null};const minutes=Number(m[2]);return {text:m[1].trim(),minutes:minutes>=1&&minutes<=180?minutes:null};}
// 상태 문구를 정하거나(text) 해제합니다(null 또는 빈 글자). 해제하면 이전 상태를 돌려줍니다.
export function setDjStatus(r,text,now=Date.now(),minutes=null){
  if(text===null||text===undefined||(typeof text==='string'&&!text.trim())){const prev=activeDjStatus(r,now);delete r.djStatus;return {cleared:true,previous:prev};}
  if(typeof text!=='string')throw Object.assign(Error('DJ 상태 문구를 확인하세요.'),{status:400});
  const clean=text.replace(/\s+/gu,' ').trim();
  if([...clean].length>DJ_STATUS_MAX)throw Object.assign(Error(`DJ 상태는 ${DJ_STATUS_MAX}자 이내로 입력하세요.`),{status:400});
  r.djStatus={text:clean,since:now};if(Number.isFinite(minutes)&&minutes>0)r.djStatus.backAt=now+minutes*60000;return {cleared:false,status:{...r.djStatus}};
}
export function djStatusLine(r,now=Date.now()){
  const s=activeDjStatus(r,now);if(!s)return 'DJ는 지금 방송 중입니다.';
  const back=s.backAt?(s.backAt>now?` · 약 ${djElapsed(s.backAt-now)} 뒤 복귀 예정`:' · 곧 돌아올 거예요'):'';
  return `DJ 상태: ${s.text} (${djElapsed(now-s.since)} 전부터)${back}`;
}
