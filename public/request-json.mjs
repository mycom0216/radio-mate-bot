// public/request-json.mjs — 모든 화면이 쓰는 fetch 래퍼(requestJSON)
// 쿠키 인증(same-origin) + CSRF 헤더 + 시간 초과 + 오류 문구 통일을 한곳에서 처리합니다. 연결: app.js(api), invite.mjs, mobile.mjs, voice-alert.mjs
// JSON 서버 호출 공통 함수. data 가 없으면 GET, 있으면 POST. 인자: csrf(X-CSRF-Token 헤더), timeoutMs(기본 15초), onUnauthorized(401 때 호출), fetchImpl(테스트용 가짜 fetch).
// 실패하면 사람이 읽을 한국어 메시지의 Error 를 던지고(HTTP 상태는 error.status), 시간 초과 때는 '기록을 확인한 뒤 다시 시도'하라고 안내합니다(이미 처리됐을 수 있기 때문).
export async function requestJSON(path,data,{csrf='',fetchImpl=globalThis.fetch,timeoutMs=15000,onUnauthorized=()=>{}}={}){
 let response;const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
 try{
 try{
  response=await fetchImpl(path,{method:data===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:data===undefined?undefined:JSON.stringify(data),signal:controller.signal,cache:'no-store',credentials:'same-origin'});
 }catch(error){
  const message=['TimeoutError','AbortError'].includes(error.name)?'서버 응답 시간이 초과되었습니다. 지급·사용 요청은 기록을 확인한 뒤 다시 시도해 주세요.':'서버에 연결하지 못했습니다. 연결 상태와 처리 기록을 확인해 주세요.';
  throw Object.assign(Error(message),{cause:error});
 }
 if(response.status===401)onUnauthorized();
 let json;try{json=await response.json();}catch(error){if(controller.signal.aborted)throw Object.assign(Error('서버 응답 시간이 초과되었습니다. 처리 기록을 확인한 뒤 다시 시도해 주세요.'),{cause:error});throw Object.assign(Error('서버 응답을 읽지 못했습니다. 처리 기록을 확인한 뒤 다시 시도해 주세요.'),{status:response.status});}
 if(!response.ok){throw Object.assign(Error(json.error||`요청을 처리하지 못했습니다. (${response.status})`),{status:response.status});}
 return json;
 }finally{clearTimeout(timer);}
}
