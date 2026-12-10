// public/connect-ui.mjs — 연결 도우미(invite.html) 화면에서 쓰는 순수 함수 모음(브라우저·테스트 공용)
// 주소 만들기(connectStartUrl), 앱 내 브라우저 감지, 단계 표시 상태(stepStates), 안내 문구를 계산합니다. DOM·서버 호출은 하지 않습니다.
// 연결: invite.mjs 가 import. 서버의 /oauth/start 로 보낼 주소를 만들어 줍니다.
// 연결 도우미 화면에서 쓰는 순수 함수들(브라우저·테스트 공용).
const HANDLE=/^@?([A-Za-z0-9_.-]{1,100})$/;
// 입력한 @아이디를 붙여 스푼 동의 화면으로 보내는 주소를 만듭니다. 비워 두면 아이디 없이 진행합니다.
export function connectStartUrl(raw){
  const value=String(raw||'').trim(),params=new URLSearchParams({return_to:'invite'});
  if(value){const m=HANDLE.exec(value);if(!m)throw Error('스푼 @아이디를 확인해주세요. 글자, 숫자, _, ., -를 사용할 수 있습니다.');params.set('handle',m[1]);}
  return '/oauth/start?'+params;
}
// 카카오톡·인스타그램·페이스북·라인·네이버 앱 안 브라우저는 스푼 로그인이 막히는 경우가 많습니다.
export function inAppBrowser(ua=''){return /KAKAOTALK|Instagram|FBAN|FBAV|\bLine\/|NAVER\(inapp/i.test(ua);}
// 안드로이드에서는 Chrome으로 바로 여는 intent 주소를 만들 수 있습니다. 그 밖의 기기는 null.
export function chromeIntentUrl(href,ua=''){
  if(!/Android/i.test(ua))return null;
  const url=new URL(href);return `intent://${url.host}${url.pathname}${url.search}#Intent;scheme=${url.protocol.replace(':','')};package=com.android.chrome;end`;
}
// 1) 동의 2) 방송 켜기 3) 자동 연결 4) 봇 매니저 지정(선택) 단계 표시
export function stepStates({signedIn,phase,managerReady=false}={}){
  if(!signedIn||phase==='reconsent')return {consent:'current',live:'',connected:'',manager:''};
  if(phase==='connected')return {consent:'done',live:'done',connected:'done',manager:managerReady?'done':'current'};
  if(phase==='waiting')return {consent:'done',live:'current',connected:'',manager:''};
  return {consent:'done',live:'done',connected:'current',manager:''};
}
// 연결된 뒤 마지막 한 단계(봇 매니저 지정)를 안내합니다. 매니저여야 입장 인사·인사 없이 나간 청취자 기록이 동작해요.
export function managerTip(view={}){
  if(view.phase!=='connected')return '';
  if(view.managerReady)return '✅ 모든 준비가 끝났어요! 방송 채팅에 !도움말 을 쳐 보세요.';
  // 봇 자동 팔로우 권한을 새로 받아야 하는 DJ(예전에 동의한 DJ)에게만 보이는 안내. 다시 동의하면 다음 방송 연결 때 봇이 자동으로 팔로우해요.
  if(view.followNeedsConsent)return '봇이 DJ님을 자동으로 팔로우하려면 위의 "스푼 계정으로 연결하기"로 한 번만 다시 동의해 주세요. 다시 동의한 뒤 방송을 켜면 봇이 알아서 팔로우하고, 스푼 앱에서 바로 고정 매니저로 지정할 수 있어요.';
  return `마지막 한 단계(선택): 입장 인사를 쓰려면 방송을 마친 뒤 스푼 앱 → 내 방송 설정 → 매니저에서 봇 계정을 고정 매니저로 지정해 주세요.${view.botFollowed?' 봇이 이미 DJ님을 팔로우해서 목록에서 바로 고를 수 있어요.':' 봇 계정이 DJ님을 팔로우하고 있어야 목록에 나와요.'} 채팅·신청곡·게임은 지금 바로 쓸 수 있어요.`;
}
export function waitingMeta(view={}){
  if(view.phase!=='waiting'||!view.waitingSeconds)return '';
  const s=view.waitingSeconds;return `방송을 기다린 시간: ${s<60?s+'초':Math.floor(s/60)+'분 '+(s%60)+'초'} · 3초마다 자동으로 확인해요.`;
}
