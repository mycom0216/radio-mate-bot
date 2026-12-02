// 읍·면·동 단위 날씨·옷차림과 "근처" 지점 안내 테스트. 기상청 응답은 가짜로 만들고 실제로 그 동의 코드를 요청했는지도 확인합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {Lifestyle,assistantRequest} from '../lifestyle.mjs';
import {districtCatalog} from '../weather-districts.mjs';
import {dongPlaces,selectDongs,collapseDongs,nearbyCells,nearbyDistricts,distanceKm,distanceText,placeLabel} from '../weather-places.mjs';

const NOW=Date.parse('2026-11-19T01:30:00Z');
const ZONES=new Map([...districtCatalog.locations,...dongPlaces].map(loc=>[loc.zone,loc]));
const field=value=>Number(value).toFixed(1);
function xml(offset,name){
 const rows=[];for(let day=0;day<4;day++)for(let hour=day===0?10:1;hour<=24;hour++)rows.push({day,hour,temp:offset+(hour<7?-3:hour<16?3:0),tmx:offset+3,tmn:offset-3});
 return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>기상청 - ${name}</title><item><author>기상청</author><category>${name}</category><description><header><tm>202611190800</tm><ts>2</ts><x>60</x><y>127</y></header><body>${rows.map((r,i)=>`<data seq="${i}"><hour>${r.hour}</hour><day>${r.day}</day><temp>${field(r.temp)}</temp><tmx>${field(r.tmx)}</tmx><tmn>${field(r.tmn)}</tmn><sky>1</sky><pty>0</pty><wfKor>맑음</wfKor><pop>0</pop><reh>50</reh><ws>1.0</ws></data>`).join('')}</body></description></item></channel></rss>`;
}
function world(){
 const zones=[];
 const fetcher=async input=>{
  const url=new URL(input);if(url.hostname!=='www.weather.go.kr')throw Error('unexpected host '+url.hostname);
  const zone=url.searchParams.get('zone'),loc=ZONES.get(zone);zones.push(zone);
  if(!loc)return {ok:false,status:404};
  // 격자마다 기온이 다르도록 nx로 정합니다.
  return {ok:true,status:200,text:async()=>xml(((loc.nx||0)%7)+2,loc.kmaName)};
 };
 return {fetcher,zones};
}
const service=(w=world())=>new Lifestyle({weatherSource:'kma',now:()=>NOW,fetcher:w.fetcher});
const ask=(svc,message)=>svc.answer(assistantRequest(message));

test('동 이름을 시·도·시·군·구와 함께 또는 단독으로 찾고 번호만 다른 동은 한 곳으로 묶는다',()=>{
 assert.equal(dongPlaces.length,3566);
 const one=(query)=>{const c=collapseDongs(selectDongs(query));assert.ok(c.place,query);return c;};
 assert.equal(placeLabel(one('서울 강남구 역삼동').place),'서울 강남구 역삼1동');assert.deepEqual(one('역삼동').others,['역삼2동']);
 assert.equal(placeLabel(one('역삼2동').place),'서울 강남구 역삼2동');
 assert.equal(placeLabel(one('제주시 한림읍').place),'제주 제주시 한림읍');
 assert.equal(placeLabel(one('광주 상무1동').place),'전남광주 서구 상무1동');
 assert.equal(placeLabel(one('광주 동구 동명동').place),'전남광주 동구 동명동');
 assert.equal(placeLabel(one('경기 광주 오포1동').place),'경기 광주시 오포1동');
 // 같은 이름이 서로 다른 시·군·구에 있으면 모호함으로 알린다.
 const ambiguous=collapseDongs(selectDongs('동명동'));assert.equal(ambiguous.place,null);assert.ok(ambiguous.ambiguous.length>=2);
 // 동이 아닌 입력은 동 질의가 아니다.
 assert.deepEqual(selectDongs('서울 강남구'),[]);assert.deepEqual(selectDongs('서울 없는동'),[]);assert.deepEqual(selectDongs('부산 역삼동'),[]);
});

test('근처 지점은 같은 격자를 제외하고 가까운 순서이며 거리 표기가 맞다',()=>{
 const center=collapseDongs(selectDongs('서울 강남구 역삼동')).place,near=nearbyCells(center,{limit:3});
 assert.equal(near.length,3);
 for(const entry of near){assert.ok(!(entry.place.nx===center.nx&&entry.place.ny===center.ny));assert.ok(entry.km<=12);}
 assert.deepEqual(near.map(x=>x.km),[...near.map(x=>x.km)].sort((a,b)=>a-b));
 assert.equal(new Set(near.map(x=>x.place.nx+','+x.place.ny)).size,3);
 const gu=nearbyDistricts(districtCatalog.locations.find(loc=>loc.name==='강남구'),{limit:2});assert.equal(gu.length,2);assert.ok(gu.every(x=>x.km<=25));
 assert.equal(distanceText(0.43),'430m');assert.equal(distanceText(2.26),'2.3km');assert.equal(distanceText(14.6),'15km');
 assert.ok(Math.abs(distanceKm({lat:37.5665,lon:126.978},{lat:35.1796,lon:129.0756})-325)<10,'서울-부산 직선거리');
});

test('!날씨와 !옷차림이 동 단위로 그 동의 코드를 요청하고 근처 기온을 200자 안에서 덧붙인다',async()=>{
 const w=world(),svc=service(w),center=collapseDongs(selectDongs('서울 강남구 역삼동')).place;
 const weather=await ask(svc,'!날씨 서울 강남구 역삼동');
 assert.ok(w.zones.includes(center.zone),'역삼1동 코드로 요청');
 assert.match(weather,/서울 강남구 역삼1동 날씨/);assert.match(weather,/동 단위 격자/);assert.match(weather,/같은 이름 역삼2동도 있어요|📍 근처/);
 assert.ok([...weather].length<=200,weather);
 const outfit=await ask(svc,'!옷차림 서울 강남구 역삼1동');
 assert.match(outfit,/역삼1동/);assert.match(outfit,/📍 근처 .+℃.+\(\d/);assert.ok([...outfit].length<=200,outfit);
 const district=await ask(svc,'!날씨 서울 강남구');assert.match(district,/📍 근처/);assert.ok([...district].length<=200);
});

test('이름이 모호한 동은 후보를 보여 주고 모르는 동은 기존 지원 지역 안내로 돌아간다',async()=>{
 const svc=service(),text=await ask(svc,'!날씨 동명동');
 assert.match(text,/동명동 지역이 \d+곳이에요/);assert.match(text,/시·도·구를 함께 입력/);
 assert.match(await ask(svc,'!날씨 서울 없는동'),/지원 지역/);
});

// ── 맛집·카페: 기준 지점에서 가까운 순서, 근처 동까지 함께 검색 ──
const e7=value=>String(Math.round(value*1e7));
function placesWorld(){
 const queries=[];
 const fetcher=async input=>{
  const url=new URL(input);if(url.hostname==='www.weather.go.kr')throw Error('unexpected host');
  const query=url.searchParams.get('query');queries.push(query);
  // 역삼동 기준: 가까운 집(약 0.3km), 먼 집(약 3km), 좌표 없는 집, 그리고 한국 밖 좌표(무시되어야 함)
  const rows=query.includes('역삼')?[
   {title:'<b>먼식당</b>',roadAddress:'서울 서초구 멀리 1',category:'음식점',mapx:e7(127.0765),mapy:e7(37.5),telephone:'02-111-2222'},
   {title:'가까운식당',roadAddress:'서울 강남구 역삼로 1',category:'음식점',mapx:e7(127.0366),mapy:e7(37.5013),telephone:'02-333-4444'},
   {title:'좌표없는식당',roadAddress:'서울 강남구 어딘가',category:'음식점'},
   {title:'이상한좌표',roadAddress:'서울 강남구 이상',category:'음식점',mapx:'10',mapy:'20'},
  ]:[{title:'이웃동식당 '+query.slice(0,6),roadAddress:'서울 서초구 이웃 1',category:'음식점',mapx:e7(127.0207),mapy:e7(37.5046)}];
  return {ok:true,json:async()=>({items:rows})};
 };
 return {fetcher,queries};
}

test('맛집 검색은 기준 동과 가까운 2개 동도 함께 검색하고 거리 가까운 순으로 정렬해 거리를 표시한다',async()=>{
 const w=placesWorld(),svc=new Lifestyle({clientId:'id',clientSecret:'secret',fetcher:w.fetcher,now:()=>NOW});
 const result=await svc.places({region:'서울 강남구 역삼동'});
 assert.equal(w.queries.length,3);assert.match(w.queries[0],/역삼동/);
 assert.ok(w.queries.slice(1).every(q=>/동 맛집$/.test(q)&&!/[0-9]동/.test(q)),w.queries.join('|'));
 assert.equal(result.nearby,true);assert.equal(result.center.label,'서울 강남구 역삼1동');
 const withDistance=result.items.filter(x=>x.distance);
 assert.ok(withDistance.length>=3);assert.equal(result.items[0].title,'가까운식당');assert.match(result.items[0].distance,/^\d+m$/);
 assert.deepEqual(withDistance.map(x=>x.distanceKm),[...withDistance.map(x=>x.distanceKm)].sort((a,b)=>a-b));
 // 좌표가 없거나 우리나라 밖인 장소는 거리 없이 뒤로 간다.
 const tail=result.items.slice(withDistance.length);assert.ok(tail.every(x=>x.distance===undefined));assert.ok(tail.some(x=>x.title==='좌표없는식당'));
 const chat=await svc.answer({kind:'맛집',arg:'서울 강남구 역삼동'});
 assert.match(chat,/1\. 가까운식당\(\d+m\)/);assert.ok([...chat].length<=200,chat);
});

test('기준이 시·도 전체처럼 모호하면 근처 검색·거리 정렬을 하지 않는다',async()=>{
 const w=placesWorld(),svc=new Lifestyle({clientId:'id',clientSecret:'secret',fetcher:w.fetcher,now:()=>NOW});
 const result=await svc.places({region:'서울'});
 assert.equal(w.queries.length,1);assert.equal(result.center,null);assert.equal(result.nearby,false);assert.ok(result.items.every(x=>x.distance===undefined));
});

test('시·군·구 기준 검색은 가까운 시·군·구 2곳을 함께 검색한다',async()=>{
 const w=placesWorld(),svc=new Lifestyle({clientId:'id',clientSecret:'secret',fetcher:w.fetcher,now:()=>NOW});
 const result=await svc.places({region:'서울 강남구',kind:'카페'});
 assert.equal(w.queries.length,3);assert.ok(w.queries.slice(1).every(q=>/^서울 .+구 카페$/.test(q)),w.queries.join('|'));assert.equal(result.center.label,'서울 강남구');
});
