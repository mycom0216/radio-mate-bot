// [live-dining-check.mjs] 개발용 점검 스크립트: 실제 네이버 검색 키로 맛집/카페 장소 검색과 채팅 명령(!맛집추천 등)을 직접 호출해 봅니다.
// 실행: node --env-file=.env live-dining-check.mjs (NAVER_CLIENT_ID/SECRET 필요). 운영 코드가 아니며 테스트 스위트(test/)에는 포함되지 않습니다. 키 값은 출력하지 않습니다.
// ----- 실행 흐름 -----
// 1) 환경변수의 네이버 검색 키로 Lifestyle 서비스를 만들고(키가 없으면 첫 assert에서 중단),
// 2) 맛집/카페 장소 검색 결과가 1건 이상인지 확인하고, 3) 임시 방 'verify'의 Engine에 채팅 명령 4가지를 보내
// '지역을 입력' 안내 -> 지역 답변 -> 200자 이하 응답 순서를 검증합니다.
// 출력: 검증마다 JSON 한 줄(콘솔). 어느 assert라도 실패하면 예외로 프로세스가 비정상 종료합니다.
// 부작용: 네이버 검색 API를 실제로 호출합니다(쿼터 사용). Store()를 기본 설정으로 열어 방 'verify'를 만들므로 저장 위치는 core.mjs의 Store 기본값을 확인하세요.
import assert from 'node:assert/strict';
import {Store,Engine} from './core.mjs';
import {Lifestyle} from './lifestyle.mjs';
// service: 네이버 지역 검색 래퍼. provider 기본값은 'hub'. 키 값은 절대 출력하지 않습니다.
const env=process.env,service=new Lifestyle({clientId:env.NAVER_CLIENT_ID,clientSecret:env.NAVER_CLIENT_SECRET,provider:env.NAVER_SEARCH_PROVIDER||'hub'});
// 키(NAVER_CLIENT_ID/SECRET)가 없으면 여기서 바로 멈춰 원인을 알려 줍니다.
assert.ok(service.configured,'네이버 검색 키가 설정되지 않았습니다.');
// [점검 1] 장소 검색 API 직접 호출: 종류별로 결과가 1건 이상이고 첫 항목 제목을 출력.
for(const kind of ['맛집','카페']){
 const data=await service.places({region:'광주 동명동',kind});
 assert.ok(data.items.length>0,'실제 장소 검색 결과 없음');
 console.log(JSON.stringify({kind,count:data.items.length,first:data.items[0].title}));
}
// [점검 2] 채팅 명령 경로: 방 'verify'를 만들고 Engine에 lifestyle 서비스를 연결합니다.
const store=new Store();store.create('verify','검증');const engine=new Engine(store);engine.lifestyle=service;
// say(message): 청취자 'verify'가 DJ 권한으로 채팅을 보낸 것처럼 Engine.handleAsync에 전달합니다. 메시지 id는 호출마다 1씩 증가시켜 중복 처리(멱등)에 걸리지 않게 합니다.
let id=0;const say=message=>engine.handleAsync('verify',{id:'verify-'+(++id),user:{id:'verify'},isDj:true,message});
// 명령 별칭 4종 각각: 1차 '!별칭' -> 지역 입력 안내, 2차 지역 답변 -> 네이버 지역 검색 결과 문구(200자 이내).
for(const alias of ['맛집추천','추천맛집','카페추천','추천카페']){
 const prompt=await say('!'+alias);assert.match(prompt.text,/지역을 입력/);
 const reply=await say('광주 동명동');assert.match(reply.text,/네이버 지역 검색/);assert.ok(reply.text.length<=200);console.log(JSON.stringify({alias,reply:reply.text}));
}
// 사용한 DB 연결을 닫습니다(닫지 않으면 프로세스 종료가 지연될 수 있음).
store.db.close();
