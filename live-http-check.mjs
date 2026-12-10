// [live-http-check.mjs] 개발용 점검 스크립트: 실행 중인 로컬 서버(PORT, 기본 4395)에 데모 세션으로 로그인해 맛집·카페 추천 명령과 장소 검색 API 응답을 확인합니다.
// 쿠키+CSRF 토큰+Origin 헤더를 직접 붙여 server.mjs의 보호 장치를 통과하는 방식을 보여 주는 예시이기도 합니다. 운영 코드가 아닙니다.
// ----- 실행 방법 / 흐름 -----
// 실행: 서버를 먼저 켜 두고 `node --env-file=.env live-http-check.mjs` (PORT 기본 4395, PUBLIC_URL 필요: Origin 헤더로 사용).
// 흐름: 데모 로그인(/api/demo) -> 별칭 5종에 대해 /api/test 로 '!별칭' 후 '광주 동명동' 전송 -> /api/lifestyle 확장 검색(카페·맛집) -> 로그아웃.
// 출력: 검증마다 JSON 한 줄. assert 실패 시 예외로 종료(finally에서 로그아웃은 항상 시도).
// 부작용: 로컬 서버 HTTP 호출 + 서버가 외부(네이버) 검색 API를 실제 호출. 데모 세션/가짜 청취자(verify-*)가 서버 데이터에 남을 수 있습니다.
import assert from 'node:assert/strict';
// base: 점검 대상 서버 주소(로컬 루프백, 포트는 PORT 환경값 또는 4395).
const base='http://127.0.0.1:'+(process.env.PORT||4395);
// 데모 로그인: 200이 아니면 즉시 중단. 응답의 Set-Cookie(세션)와 본문의 csrf 토큰을 이후 요청에 재사용합니다.
const login=await fetch(base+'/api/demo',{method:'POST'});assert.equal(login.status,200);
// cookie: 'name=value' 부분만(속성 제외). csrf: 상태 변경 요청에 필요한 토큰.
const cookie=login.headers.get('set-cookie').split(';')[0],{csrf}=await login.json();
// server.mjs의 보호 장치 통과용 헤더: 세션 쿠키 + X-CSRF-Token + Origin(PUBLIC_URL과 같아야 함; 미설정이면 Origin 헤더 값이 유효하지 않아 거절될 수 있음).
const headers={'Content-Type':'application/json',Cookie:cookie,'X-CSRF-Token':csrf,Origin:process.env.PUBLIC_URL};
// post(path,body): JSON POST 후 상태가 200이 아니면 assert로 중단하고 응답 JSON을 돌려줍니다.
const post=async(path,body)=>{const response=await fetch(base+path,{method:'POST',headers,body:JSON.stringify(body)});assert.equal(response.status,200);return response.json();};
// try/finally: 중간에 어떤 assert가 실패해도 마지막에 반드시 로그아웃해 세션을 남기지 않습니다.
try{
 // 명령 별칭마다 별도 가짜 사용자(verify-별칭)로 2단계 대화를 검증합니다. dj:true 는 DJ 권한으로 보냄.
 for(const alias of ['맛집추천','추천맛집','카페','카페추천','추천카페']){
  const user='verify-'+alias;
  // 1차: '!별칭' -> '지역을 입력' 안내가 와야 함. 2차: 지역 답변 -> 네이버 지역 검색 결과, 길이 200자 이하(채팅 글자 제한).
  const prompt=await post('/api/test',{message:'!'+alias,user,dj:true});assert.match(prompt.text,/지역을 입력/);
  const result=await post('/api/test',{message:'광주 동명동',user,dj:true});assert.match(result.text,/네이버 지역 검색/);assert.ok(result.text.length<=200);
  console.log(JSON.stringify({alias,prompt:true,result:true,length:result.text.length}));
 }
 // 확장 검색(extended): 카페 디저트 결과가 1~15건인지 확인. partial은 일부 결과만 왔는지 여부를 출력합니다.
 const data=await post('/api/lifestyle',{kind:'places',kindPlace:'카페',region:'광주 동명동',foodType:'디저트',extended:true});assert.ok(data.items.length>0);assert.ok(data.items.length<=15);console.log(JSON.stringify({expandedCafe:data.items.length,partial:data.partial}));
 // 두 번째 확장 검색: 부산 국밥 맛집이 1건 이상인지 확인.
 const data2=await post('/api/lifestyle',{kind:'places',kindPlace:'맛집',region:'부산',foodType:'국밥',extended:true});assert.ok(data2.items.length>0);console.log(JSON.stringify({expandedRestaurant:data2.items.length,partial:data2.partial}));
}finally{await post('/api/logout',{});}
