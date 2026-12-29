// public/connect-ui.mjs — 연결 도우미(invite.html) 화면에서 쓰는 순수 함수 모음(브라우저·테스트 공용)
// 주소 만들기(connectStartUrl), 앱 내 브라우저 감지·외부 브라우저로 열기(externalBrowserUrl), DJ 맞춤 초대 링크·안내문(inviteLink·inviteMessage),
// 단계 표시 상태(stepStates), 안내 문구를 계산합니다. DOM·서버 호출은 하지 않습니다.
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
// 앱 안 브라우저에서 이 화면을 기기의 기본 브라우저(Chrome·Safari)로 다시 여는 주소입니다. 만들 수 없으면 null.
//  - 카카오톡(아이폰·안드로이드 모두): 카카오톡의 외부 브라우저 열기 주소(kakaotalk://web/openExternal?url=...)
//  - 라인: 주소에 openExternalBrowser=1 을 붙이면 라인이 외부 브라우저로 엽니다.
//  - 그 밖의 안드로이드 앱(인스타그램·페이스북·네이버 등): Chrome intent 주소
//  - 아이폰의 인스타그램·페이스북 등은 밖으로 여는 주소가 없어 null(주소 복사 안내로 대신합니다).
export function externalBrowserUrl(href,ua=''){
  if(/KAKAOTALK/i.test(ua))return 'kakaotalk://web/openExternal?url='+encodeURIComponent(href);
  if(/\bLine\//i.test(ua)){const url=new URL(href);url.searchParams.set('openExternalBrowser','1');return url.href;}
  return chromeIntentUrl(href,ua);
}
// 앱이 스스로 외부 브라우저를 열어 주는 경우(카카오톡·라인)에만 화면을 열자마자 한 번 자동으로 넘깁니다.
export function autoExternal(ua=''){return /KAKAOTALK|\bLine\//i.test(ua);}
// 초대 링크(/start?dj=아이디)에 담긴 DJ 아이디를 읽습니다. 형식이 맞지 않으면 빈 값입니다(화면에 잘못된 값을 넣지 않음).
export function inviteHandle(search=''){
  const params=new URLSearchParams(search),m=HANDLE.exec(String(params.get('dj')||params.get('handle')||'').trim());
  return m?m[1]:'';
}
// 다른 DJ에게 보낼 맞춤 연결 주소입니다. 아이디를 적으면 연결 화면에 그 아이디가 미리 채워지고 "이 계정으로 로그인" 안내가 나옵니다.
export function inviteLink(origin,raw=''){
  const value=String(raw||'').trim(),url=new URL('/start',origin);
  if(value){const m=HANDLE.exec(value);if(!m)throw Error('초대할 DJ의 스푼 @아이디를 확인해주세요. 글자, 숫자, _, ., -를 사용할 수 있습니다.');url.searchParams.set('dj',m[1]);}
  return url.href;
}
// 카카오톡 등에 그대로 붙여 넣을 초대 안내문입니다. 앱 안 브라우저에서 막히는 일을 줄이려고 "Chrome·Safari에서 열기"를 첫 줄에 둡니다.
export function inviteMessage(link,handle=''){
  const who=handle?`@${handle} 계정`:'방송하는 본인 계정';
  return ['🎙 라디오메이트 봇 연결 안내','',link,'Chrome이나 Safari에서 열어 주세요.',
    `1) [스푼 계정으로 연결하기] → ${who}으로 로그인하고 동의해 주세요.`,
    '2) 스푼에서 방송을 켜세요. 이미 방송 중이면 그대로 두세요.',
    '3) 연결 화면에서 봇이 연결됐는지 확인해 주세요.',
    '4) 스푼 채팅에 !도움말 을 보내 응답을 확인하세요.',
    '5) 입장 인사를 쓰려면 고정 매니저로 지정하세요. (선택)'].join('\n');
}
// 서버가 방송을 확인하기 전에는 방송 시작이나 연결을 완료 처리하지 않습니다.
// 첫 명령어 응답은 DJ 본인이 확인합니다. 매니저 권한의 신호는 별개로 보존합니다.
export function stepStates({signedIn,phase,managerReady=false,commandChecked=false}={}){
  const progress={consent:'current',live:'',connected:'',command:'',manager:''};
  if(!signedIn||phase==='reconsent')return progress;
  progress.consent='done';
  if(phase!=='connected'){
    progress[phase==='waiting'||phase==='starting'?'live':'connected']='current';
    return progress;
  }
  progress.live=progress.connected='done';
  progress.command=commandChecked?'done':'current';
  progress.manager=managerReady?'done':commandChecked?'current':'';
  return progress;
}
// 연결된 뒤 마지막 한 단계(봇 매니저 지정)를 안내합니다. 매니저여야 입장 인사·인사 없이 나간 청취자 기록이 동작해요.
export function managerTip(view={}){
  if(view.phase!=='connected')return '';
  if(view.managerReady)return '✅ 모든 준비가 끝났어요! 방송 채팅에 !도움말 을 쳐 보세요.';
  // 봇 자동 팔로우 권한을 새로 받아야 하는 DJ(예전에 동의한 DJ)에게만 보이는 안내. 다시 동의하면 다음 방송 연결 때 봇이 자동으로 팔로우해요.
  if(view.followNeedsConsent)return '봇이 DJ님을 자동으로 팔로우하려면 아래 계정 연결 버튼으로 한 번만 다시 동의해 주세요. 다음 방송에서 팔로우가 확인되면 매니저로 지정할 수 있어요.';
  return `마지막 한 단계(선택): 입장 인사를 쓰려면 방송을 마친 뒤 스푼 앱 → 내 방송 설정 → 매니저에서 봇 계정을 고정 매니저로 지정해 주세요.${view.botFollowed?' 봇이 이미 DJ님을 팔로우해서 목록에서 바로 고를 수 있어요.':' 봇 계정이 DJ님을 팔로우하고 있어야 목록에 나와요.'} 채팅·신청곡·게임은 지금 바로 쓸 수 있어요.`;
}
export function waitingMeta(view={}){
  if(view.phase!=='waiting'||!view.waitingSeconds)return '';
  const s=view.waitingSeconds;return `방송을 기다린 시간: ${s<60?s+'초':Math.floor(s/60)+'분 '+(s%60)+'초'} · 3초마다 자동으로 확인해요.`;
}
