// [live-dining-check.mjs] 개발용 점검 스크립트: 실제 네이버 검색 키로 맛집/카페 장소 검색과 채팅 명령(!맛집추천 등)을 직접 호출해 봅니다.
// 실행: node --env-file=.env live-dining-check.mjs (NAVER_CLIENT_ID/SECRET 필요). 운영 코드가 아니며 테스트 스위트(test/)에는 포함되지 않습니다. 키 값은 출력하지 않습니다.
import assert from 'node:assert/strict';
import {Store,Engine} from './core.mjs';
import {Lifestyle} from './lifestyle.mjs';
const env=process.env,service=new Lifestyle({clientId:env.NAVER_CLIENT_ID,clientSecret:env.NAVER_CLIENT_SECRET,provider:env.NAVER_SEARCH_PROVIDER||'hub'});
assert.ok(service.configured,'네이버 검색 키가 설정되지 않았습니다.');
for(const kind of ['맛집','카페']){
 const data=await service.places({region:'광주 동명동',kind});
 assert.ok(data.items.length>0,'실제 장소 검색 결과 없음');
 console.log(JSON.stringify({kind,count:data.items.length,first:data.items[0].title}));
}
const store=new Store();store.create('verify','검증');const engine=new Engine(store);engine.lifestyle=service;
let id=0;const say=message=>engine.handleAsync('verify',{id:'verify-'+(++id),user:{id:'verify'},isDj:true,message});
for(const alias of ['맛집추천','추천맛집','카페추천','추천카페']){
 const prompt=await say('!'+alias);assert.match(prompt.text,/지역을 입력/);
 const reply=await say('광주 동명동');assert.match(reply.text,/네이버 지역 검색/);assert.ok(reply.text.length<=200);console.log(JSON.stringify({alias,reply:reply.text}));
}
store.db.close();
