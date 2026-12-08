// 봇 연결을 쉽게: 스푼 동의 권한과 '봇이 DJ 팔로우'를 다룹니다.
// DJ가 봇을 고정 매니저로 지정하려면 봇 계정이 DJ를 먼저 팔로우해야 합니다. dj.follow 권한이 승인된 앱이면
// 방송이 연결될 때 봇이 한 번만 자동으로 팔로우해서, DJ는 스푼 앱에서 매니저 지정만 하면 됩니다.
export const BASE_SCOPES=['me.read','listeners.read','events.chat','chat.send','events.presence','events.like','events.donation'];
const EXTRA_ALLOWED=new Set(['dj.follow','events.follow']);

// SPOON_EXTRA_SCOPES=dj.follow 처럼 개발자센터에서 승인받은 권한만 추가로 요청합니다. (승인 안 된 권한을 요청하면 동의가 실패하므로 기본은 추가 없음)
export function oauthScope(env={}){
  const extra=String(env.SPOON_EXTRA_SCOPES||'').split(/[\s,]+/u).filter(scope=>EXTRA_ALLOWED.has(scope));
  return [...new Set([...BASE_SCOPES,...extra])].join(' ');
}

export const hasScope=(token,scope)=>String(token?.scope||'').split(/\s+/u).includes(scope);

// POST /v1/live/follow 결과를 저장할 상태로 바꿉니다. followed·blocked는 다시 시도하지 않습니다.
export function followResult(status,body=''){
  if(status===204)return 'followed';
  if(status===403&&String(body).includes('OAPI_MNGR_0211'))return 'blocked';
  if(status===403)return 'no-permission';
  if(status===404)return 'not-live';
  return 'retry';
}

export const followDone=state=>['followed','blocked','no-permission'].includes(state?.status);
