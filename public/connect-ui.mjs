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
// 1) 동의 2) 방송 켜기 3) 자동 연결 단계 표시
export function stepStates({signedIn,phase}={}){
  if(!signedIn||phase==='reconsent')return {consent:'current',live:'',connected:''};
  if(phase==='connected')return {consent:'done',live:'done',connected:'done'};
  if(phase==='waiting')return {consent:'done',live:'current',connected:''};
  return {consent:'done',live:'done',connected:'current'};
}
export function waitingMeta(view={}){
  if(view.phase!=='waiting'||!view.waitingSeconds)return '';
  const s=view.waitingSeconds;return `방송을 기다린 시간: ${s<60?s+'초':Math.floor(s/60)+'분 '+(s%60)+'초'} · 3초마다 자동으로 확인해요.`;
}
