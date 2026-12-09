// [live-expanded-http-check.mjs] 개발용 점검 스크립트: 이미 실행 중인 로컬 서버(PORT, 기본 4395)에 데모 로그인 후 날씨·관광·숙박 등 확장 생활정보 API를 호출해 응답을 확인합니다.
// 필요: PUBLIC_URL(Origin 검사 통과용). 끝나면 로그아웃합니다. 운영 코드가 아닙니다.
import assert from 'node:assert/strict';
const base='http://127.0.0.1:'+(process.env.PORT||4395),login=await fetch(base+'/api/demo',{method:'POST'});assert.equal(login.status,200);
const cookie=login.headers.get('set-cookie').split(';')[0],{csrf}=await login.json(),headers={'Content-Type':'application/json',Cookie:cookie,'X-CSRF-Token':csrf,Origin:process.env.PUBLIC_URL};
const post=async(path,body)=>{const response=await fetch(base+path,{method:'POST',headers,body:JSON.stringify(body)});assert.equal(response.status,200);return response.json();};
try{
 const directory=await post('/api/lifestyle',{kind:'weather-locations'});assert.equal(directory.total,257);console.log('운영 HTTP 전체 지역: '+directory.total);
 for(const message of ['이번주 전국날씨','!이번주 대한민국 각 지역별 전국날씨','!다음주 대한민국 각 지역별 전국날씨','!전국날씨 다음주 서울 2','!날씨 서울 강남구 다음주','!관광 서울 강남구','!숙박 서울 강남구','!교통 서울 강남구','!계절옷차림 서울 강남구 겨울']){
  const result=await post('/api/test',{message,user:'verified-travel',dj:true});assert.ok(result.text?.length>0);assert.ok(result.text.length<=200);assert.doesNotMatch(result.text,/다시 요청|지원 지역:|찾지 못했|연결하지 못|응답 형식/);console.log(JSON.stringify({message,length:result.text.length,firstLine:result.text.split('\n')[0]}));
 }
 const data=await post('/api/lifestyle',{kind:'travel',region:'서울 강남구',travelKind:'여행',period:'nextWeek'});assert.ok(data.sections.find(section=>section.kind==='숙박').items.length>0);assert.ok(data.sections.find(section=>section.kind==='항공').items.length>0);assert.equal(data.weather.items[0].days.length,7);console.log(JSON.stringify({travelSections:data.sections.map(section=>({kind:section.kind,count:section.items.length})),weatherDays:data.weather.items[0].days.length}));
}finally{await post('/api/logout',{});}
