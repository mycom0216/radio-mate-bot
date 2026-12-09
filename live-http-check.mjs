// [live-http-check.mjs] 개발용 점검 스크립트: 실행 중인 로컬 서버(PORT, 기본 4395)에 데모 세션으로 로그인해 맛집·카페 추천 명령과 장소 검색 API 응답을 확인합니다.
// 쿠키+CSRF 토큰+Origin 헤더를 직접 붙여 server.mjs의 보호 장치를 통과하는 방식을 보여 주는 예시이기도 합니다. 운영 코드가 아닙니다.
import assert from 'node:assert/strict';
const base='http://127.0.0.1:'+(process.env.PORT||4395);
const login=await fetch(base+'/api/demo',{method:'POST'});assert.equal(login.status,200);
const cookie=login.headers.get('set-cookie').split(';')[0],{csrf}=await login.json();
const headers={'Content-Type':'application/json',Cookie:cookie,'X-CSRF-Token':csrf,Origin:process.env.PUBLIC_URL};
const post=async(path,body)=>{const response=await fetch(base+path,{method:'POST',headers,body:JSON.stringify(body)});assert.equal(response.status,200);return response.json();};
try{
 for(const alias of ['맛집추천','추천맛집','카페','카페추천','추천카페']){
  const user='verify-'+alias;
  const prompt=await post('/api/test',{message:'!'+alias,user,dj:true});assert.match(prompt.text,/지역을 입력/);
  const result=await post('/api/test',{message:'광주 동명동',user,dj:true});assert.match(result.text,/네이버 지역 검색/);assert.ok(result.text.length<=200);
  console.log(JSON.stringify({alias,prompt:true,result:true,length:result.text.length}));
 }
 const data=await post('/api/lifestyle',{kind:'places',kindPlace:'카페',region:'광주 동명동',foodType:'디저트',extended:true});assert.ok(data.items.length>0);assert.ok(data.items.length<=15);console.log(JSON.stringify({expandedCafe:data.items.length,partial:data.partial}));
 const data2=await post('/api/lifestyle',{kind:'places',kindPlace:'맛집',region:'부산',foodType:'국밥',extended:true});assert.ok(data2.items.length>0);console.log(JSON.stringify({expandedRestaurant:data2.items.length,partial:data2.partial}));
}finally{await post('/api/logout',{});}
