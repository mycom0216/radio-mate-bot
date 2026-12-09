// public/invite-tools.mjs — 봇 호출/연결 도우미의 작은 공용 함수(토큰 해석·주소 만들기·주기 확인·복사)
// invite.mjs 와 mobile.mjs 가 함께 씁니다. 순수 함수 위주라 테스트에서 가짜 timer·clipboard 를 주입합니다.
// 주소(/call/<43자 토큰>)에서 봇 호출 토큰을 꺼냅니다. 형식이 다르면 null.
export function callToken(path){return /^\/call\/([A-Za-z0-9_-]{43})\/?$/.exec(path)?.[1]||null;}
// 다른 기기로 옮겨도 열리는 주소(토큰이 있으면 /call/토큰, 없으면 /invite)를 만듭니다.
export function portableCallUrl(location){const token=callToken(location.pathname);return new URL(token?'/call/'+token:'/invite',location.origin).href;}

// pagehide also fires when Safari puts a page into its back/forward cache.
// 연결 상태 확인(check)을 3초마다 반복하되, 화면이 숨겨지면 멈추고 다시 보이면 즉시 한 번 확인합니다. 타이머 함수는 테스트에서 바꿔 끼울 수 있게 인자로 받습니다.
export function watchConnection(check,{page=window,doc=document,every=3000,setTimer=setInterval,clearTimer=clearInterval}={}){
  let timer=null;
  const refresh=()=>{if(!doc.hidden)void check();};
  const start=()=>{if(timer===null)timer=setTimer(refresh,every);refresh();};
  const stop=()=>{if(timer!==null)clearTimer(timer);timer=null;};
  page.addEventListener('pageshow',start);page.addEventListener('pagehide',stop);
  page.addEventListener('online',refresh);doc.addEventListener('visibilitychange',refresh);start();
  return ()=>{stop();page.removeEventListener('pageshow',start);page.removeEventListener('pagehide',stop);page.removeEventListener('online',refresh);doc.removeEventListener('visibilitychange',refresh);};
}

// 호출 주소를 클립보드에 복사합니다. 복사가 막힌 환경에서는 입력칸을 선택해 직접 복사하게 하고 성공 여부(true/false)를 돌려줍니다.
export async function copyCallUrl(value,field,{clipboard=globalThis.navigator?.clipboard}={}){
  field.value=value;field.hidden=false;
  if(clipboard?.writeText)try{await clipboard.writeText(value);return true;}catch{}
  field.focus();field.select();field.setSelectionRange?.(0,value.length);return false;
}
