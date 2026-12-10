// public/request-json.mjs — 모든 화면이 쓰는 fetch 래퍼(requestJSON)
// 쿠키 인증(same-origin) + CSRF 헤더 + 시간 초과 + 오류 문구 통일을 한곳에서 처리합니다. 연결: app.js(api), invite.mjs, mobile.mjs, voice-alert.mjs
// JSON 서버 호출 공통 함수. data 가 없으면 GET, 있으면 POST. 인자: csrf(X-CSRF-Token 헤더), timeoutMs(기본 15초), onUnauthorized(401 때 호출), fetchImpl(테스트용 가짜 fetch).
// 실패하면 사람이 읽을 한국어 메시지의 Error 를 던지고(HTTP 상태는 error.status), 시간 초과 때는 '기록을 확인한 뒤 다시 시도'하라고 안내합니다(이미 처리됐을 수 있기 때문).
// 흐름: fetch(시간 제한) -> 401 이면 onUnauthorized -> JSON 파싱 -> HTTP 오류면 서버 error 문구로 예외. 항상 finally 에서 타이머를 정리합니다.
// 서버 응답은 항상 JSON 이라고 가정합니다(HTML 오류 페이지 등이 오면 '응답을 읽지 못했습니다' 오류). cache:no-store 로 오래된 응답 재사용을 막고, credentials:same-origin 으로 세션 쿠키를 보냅니다.
export async function requestJSON(path,data,{csrf='',fetchImpl=globalThis.fetch,timeoutMs=15000,onUnauthorized=()=>{}}={}){
 // timeoutMs 가 지나면 AbortController 로 요청을 취소합니다.
 let response;const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
 try{
 try{
  // Content-Type 은 GET 에도 붙지만 본문이 없으므로 무해합니다. csrf 값이 비어도 헤더는 보냅니다.
  response=await fetchImpl(path,{method:data===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:data===undefined?undefined:JSON.stringify(data),signal:controller.signal,cache:'no-store',credentials:'same-origin'});
 // 네트워크 오류/시간 초과는 HTTP 상태가 없으므로 status 없이 한국어 문구 Error 를 던지고 원래 오류는 cause 에 보관합니다. 지급·사용 같은 요청은 서버에서 이미 처리됐을 수 있어 기록 확인을 안내합니다.
 }catch(error){
  const message=['TimeoutError','AbortError'].includes(error.name)?'서버 응답 시간이 초과되었습니다. 지급·사용 요청은 기록을 확인한 뒤 다시 시도해 주세요.':'서버에 연결하지 못했습니다. 연결 상태와 처리 기록을 확인해 주세요.';
  throw Object.assign(Error(message),{cause:error});
 }
 // 로그인 만료: 호출자가 지정한 콜백(예: 로그인 화면으로 이동)을 부른 뒤에도 아래에서 오류는 그대로 던집니다.
 if(response.status===401)onUnauthorized();
 // 본문을 읽는 도중 타임아웃이 났다면(signal.aborted) 시간 초과 문구, 아니면 JSON 형식 오류 문구로 구분합니다.
 let json;try{json=await response.json();}catch(error){if(controller.signal.aborted)throw Object.assign(Error('서버 응답 시간이 초과되었습니다. 처리 기록을 확인한 뒤 다시 시도해 주세요.'),{cause:error});throw Object.assign(Error('서버 응답을 읽지 못했습니다. 처리 기록을 확인한 뒤 다시 시도해 주세요.'),{status:response.status});}
 // 4xx/5xx: 서버가 보낸 json.error 를 그대로 메시지로 쓰고, 없으면 상태 코드를 붙인 기본 문구. error.status 로 호출자가 분기할 수 있습니다(예: donation-voice 의 401/409).
 if(!response.ok){throw Object.assign(Error(json.error||`요청을 처리하지 못했습니다. (${response.status})`),{status:response.status});}
 return json;
 }finally{clearTimeout(timer);}
}
