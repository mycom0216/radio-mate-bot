// 봇 연결을 쉽게: 스푼 동의 권한과 '봇이 DJ 팔로우'를 다룹니다.
// DJ가 봇을 고정 매니저로 지정하려면 봇 계정이 DJ를 먼저 팔로우해야 합니다. dj.follow 권한이 승인된 앱이면
// 방송이 연결될 때 봇이 한 번만 자동으로 팔로우해서, DJ는 스푼 앱에서 매니저 지정만 하면 됩니다.
// OAuth 동의 때 항상 요청하는 기본 권한 목록(읽기·채팅 이벤트·채팅 전송 등).
export const BASE_SCOPES=['me.read','listeners.read','events.chat','chat.send','events.presence','events.like','events.donation'];
// 환경변수로 추가 요청할 수 있는 권한 화이트리스트(그 외 값은 무시).
const EXTRA_ALLOWED=new Set(['dj.follow','events.follow','donations.read']);

// SPOON_EXTRA_SCOPES=dj.follow 처럼 개발자센터에서 승인받은 권한만 추가로 요청합니다. (승인 안 된 권한을 요청하면 동의가 실패하므로 기본은 추가 없음)
// 기본 권한 + 허용 목록 안의 추가 권한을 공백으로 이은 scope 문자열을 만듭니다(중복 제거). 승인되지 않은 권한을 요청하면 동의 자체가 실패하므로 기본은 추가 없음.
export function oauthScope(env={}){
  const extra=String(env.SPOON_EXTRA_SCOPES||'').split(/[\s,]+/u).filter(scope=>EXTRA_ALLOWED.has(scope));
  return [...new Set([...BASE_SCOPES,...extra])].join(' ');
}

// 저장된 토큰 정보의 scope(공백 구분)에 해당 권한이 있는지 확인.
export const hasScope=(token,scope)=>String(token?.scope||'').split(/\s+/u).includes(scope);

// POST /v1/live/follow 결과를 저장할 상태로 바꿉니다. followed·blocked는 다시 시도하지 않습니다.
// follow API의 HTTP 상태를 저장용 상태 문자열로 변환: followed(완료)/blocked(차단됨)/no-permission(권한 없음)/not-live(방송 중 아님, 나중에 재시도)/retry(일시 오류).
export function followResult(status,body=''){
  if(status===204)return 'followed';
  if(status===403&&String(body).includes('OAPI_MNGR_0211'))return 'blocked';
  if(status===403)return 'no-permission';
  if(status===404)return 'not-live';
  return 'retry';
}

// 더 이상 재시도하지 않아도 되는 종료 상태인지 판단(followed·blocked·no-permission).
export const followDone=state=>['followed','blocked','no-permission'].includes(state?.status);
