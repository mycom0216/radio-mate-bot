// [live-expanded-http-check.mjs] 개발용 점검 스크립트: 이미 실행 중인 로컬 서버(PORT, 기본 4395)에 데모 로그인 후 날씨·관광·숙박 등 확장 생활정보 API를 호출해 응답을 확인합니다.
// 필요: PUBLIC_URL(Origin 검사 통과용). 끝나면 로그아웃합니다. 운영 코드가 아닙니다.
// ----- 실행 방법 / 흐름 -----
// 실행: 서버를 먼저 켜 두고 `node --env-file=.env live-expanded-http-check.mjs` (PORT 기본 4395, PUBLIC_URL 필요).
// 흐름: 데모 로그인 -> 전체 날씨 지역 수 확인 -> 날씨/관광/숙박/교통/옷차림 명령 9종 검증 -> 여행 종합(/api/lifestyle kind=travel) 검증 -> 로그아웃(finally).
// 출력: 지역 수와 명령별 JSON 한 줄. assert 실패 시 예외로 종료.
// 부작용: 서버가 외부 날씨·여행 API를 실제 호출합니다. 가짜 사용자 'verified-travel' 기록이 남을 수 있습니다.
import assert from 'node:assert/strict';
// 로그인과 공통 헤더(쿠키+CSRF+Origin)·post 도우미는 live-http-check.mjs 와 같은 방식입니다(한 줄로 압축돼 있음).
const base='http://127.0.0.1:'+(process.env.PORT||4395),login=await fetch(base+'/api/demo',{method:'POST'});assert.equal(login.status,200);
// Set-Cookie에서 세션 쿠키만 추출, 본문에서 csrf 토큰을 읽어 headers에 넣습니다.
const cookie=login.headers.get('set-cookie').split(';')[0],{csrf}=await login.json(),headers={'Content-Type':'application/json',Cookie:cookie,'X-CSRF-Token':csrf,Origin:process.env.PUBLIC_URL};
// post(path,body): JSON POST, 200이 아니면 assert로 중단, 응답 JSON 반환.
const post=async(path,body)=>{const response=await fetch(base+path,{method:'POST',headers,body:JSON.stringify(body)});assert.equal(response.status,200);return response.json();};
// try/finally: 실패해도 마지막에 반드시 로그아웃.
try{
 // 날씨 지역 목록 API: 전체 지역 수가 정확히 257개여야 통과합니다(지역 데이터가 바뀌면 이 숫자도 갱신 필요).
 const directory=await post('/api/lifestyle',{kind:'weather-locations'});assert.equal(directory.total,257);console.log('운영 HTTP 전체 지역: '+directory.total);
 // 채팅 명령 9종: 응답이 비어 있지 않고 200자 이하이며, 실패 문구(다시 요청/지원 지역/찾지 못했/연결하지 못/응답 형식)가 들어 있지 않아야 합니다.
 for(const message of ['이번주 전국날씨','!이번주 대한민국 각 지역별 전국날씨','!다음주 대한민국 각 지역별 전국날씨','!전국날씨 다음주 서울 2','!날씨 서울 강남구 다음주','!관광 서울 강남구','!숙박 서울 강남구','!교통 서울 강남구','!계절옷차림 서울 강남구 겨울']){
  const result=await post('/api/test',{message,user:'verified-travel',dj:true});assert.ok(result.text?.length>0);assert.ok(result.text.length<=200);assert.doesNotMatch(result.text,/다시 요청|지원 지역:|찾지 못했|연결하지 못|응답 형식/);console.log(JSON.stringify({message,length:result.text.length,firstLine:result.text.split('\n')[0]}));
 }
 // 여행 종합: 숙박·항공 섹션에 항목이 있고 날씨는 7일치(다음 주)여야 합니다. period:'nextWeek'.
 const data=await post('/api/lifestyle',{kind:'travel',region:'서울 강남구',travelKind:'여행',period:'nextWeek'});assert.ok(data.sections.find(section=>section.kind==='숙박').items.length>0);assert.ok(data.sections.find(section=>section.kind==='항공').items.length>0);assert.equal(data.weather.items[0].days.length,7);console.log(JSON.stringify({travelSections:data.sections.map(section=>({kind:section.kind,count:section.items.length})),weatherDays:data.weather.items[0].days.length}));
}finally{await post('/api/logout',{});}
