// state가 올바른 형식(64자 hex)일 때만 "oauth_<state>" 쿠키 이름을 돌려줍니다. 형식이 틀리면 null이라, 임의 문자열로 쿠키 이름을 만들 수 없습니다.
// [oauth-flow.mjs] 스푼 OAuth 연결 과정에서 쓰는 작은 도우미 모음.
// 주요 export: oauthCookieName, oauthCookieMatches (state<->쿠키 대조), oauthProviderError (스푼이 준 오류 코드 -> 사용자 안내 Error), oauthFailurePage (실패 안내 HTML).
// 연결: server.mjs의 /oauth/start, /oauth/callback 라우트가 사용합니다.
// 알아둘 점: state는 CSRF 방지용 64자리 hex 난수이며, 같은 브라우저가 시작한 흐름인지 쿠키로 다시 확인합니다. 실패 페이지는 사용자 메시지를 반드시 HTML 이스케이프해 넣습니다.
export function oauthCookieName(state){if(!/^[a-f0-9]{64}$/.test(state))return null;return 'oauth_'+state;}
// Cookie 헤더에 "oauth_<state>=<state>"가 정확히 들어 있는지 확인합니다. 콜백을 시작한 그 브라우저가 맞는지 증명하는 CSRF 방어 단계입니다.
export function oauthCookieMatches(header,state){
 const name=oauthCookieName(state);if(!name)return false;
 const cookies=String(header||'').split(';').map(value=>value.trim());
 return cookies.includes(name+'='+state);
}
// 스푼이 콜백에 붙여 준 error 값을 DJ가 이해할 문장으로 바꿉니다. oauthReason은 로그·분기용 짧은 코드입니다.
export function oauthProviderError(error){
 if(error==='invalid_scope')return Object.assign(Error('스푼 개발자 앱의 승인된 권한과 서버 요청 권한이 일치하지 않습니다. 운영자가 앱 권한 설정을 확인해야 합니다.'),{oauthReason:'invalid-scope'});
 if(error==='access_denied')return Object.assign(Error('스푼 연결 동의가 허용되지 않았습니다. 방송하는 DJ 본인 계정으로 연결을 다시 시작해주세요.'),{oauthReason:'access-denied'});
 return Object.assign(Error('스푼에서 연결 요청을 완료하지 못했습니다. 연결을 처음부터 다시 시작해주세요.'),{oauthReason:'provider-error'});
}
// HTML 특수문자 이스케이프(XSS 방지). 오류 메시지를 HTML에 넣기 전에 항상 거칩니다.
const escape=text=>String(text).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
// 연결 실패 때 보여 줄 완성된 HTML 문서를 만듭니다. referrer를 보내지 않도록(no-referrer) 해서 주소의 code/state가 새어 나가지 않게 합니다.
export function oauthFailurePage(message){return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>DJ 연결 확인 필요 · 라디오메이트</title><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/petal.css"><link rel="stylesheet" href="/invite.css"></head><body class="invite-page"><main class="invite-main"><section class="card"><h1>DJ 연결을 완료하지 못했습니다</h1><p role="alert">${escape(message)}</p><p>이 화면은 봇 연결 완료 화면이 아닙니다. 방송하는 DJ 본인 계정으로 같은 브라우저에서 로그인과 동의를 이어서 진행해주세요.</p><div class="actions"><a href="/oauth/start?return_to=invite">DJ 연결 다시 시작</a><a href="/invite">연결 안내로 돌아가기</a></div></section></main></body></html>`;}
