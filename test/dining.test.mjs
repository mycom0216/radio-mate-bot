import test from 'node:test';
import assert from 'node:assert/strict';
import {Lifestyle} from '../lifestyle.mjs';
import {diningRegions,diningAreaCount,diningGuideReply} from '../public/dining-guide.mjs';
const item=(title,address='서울 테스트구')=>({title,roadAddress:address,category:'음식점',link:'javascript:unsafe'});
test('nationwide guide covers 17 provinces, 136 distinct regional searches and bounded chat pages',async()=>{
 assert.equal(diningRegions.length,17);assert.equal(diningAreaCount,136);
 assert.equal(new Set(diningRegions.flatMap(x=>x.areas.map(a=>x.name+' '+a))).size,136);
 const service=new Lifestyle();
 for(let page=1;page<=5;page++){const text=await service.answer({kind:'맛집',arg:`전국 ${page}`});assert.ok(text.length<=200);assert.match(text,new RegExp(`${page}/5`));}
 assert.match(diningGuideReply(6),/1~5/);assert.match(await service.answer({kind:'맛집',arg:''}),/전국 맛집 탐색/);
});

test('bare nationwide recommendations search three regions, cache results and exclude businesses outside each region',async()=>{
 const queries=[],now=Date.UTC(2026,11,8);
 const service=new Lifestyle({clientId:'id',clientSecret:'secret',now:()=>now,fetcher:async url=>{
  const query=url.searchParams.get('query'),[region]=query.split(' ');
  queries.push(query);
  return {ok:true,json:async()=>({items:[item('다른 지역 업체','외국 다른 곳'),item(region+' 추천 장소',region+' 시험 주소')]})};
 }});
 for(const kind of ['카페','맛집']){
  const answer=await service.answer({kind,arg:'전국'});
  assert.match(answer,new RegExp('전국 '+kind+' 추천'));
  assert.doesNotMatch(answer,/다른 지역 업체/);
  assert.equal(answer.split('\n').filter(line=>line.includes('추천 장소')).length,3);
  assert.ok([...answer].length<=200);
  assert.equal(await service.answer({kind,arg:'전국'}),answer);
 }
 assert.equal(queries.length,6);
 assert.equal(new Set(queries.slice(0,3).map(query=>query.split(' ')[0])).size,3);
 assert.ok(queries.slice(0,3).every(query=>query.endsWith(' 카페')));
 assert.ok(queries.slice(3).every(query=>query.endsWith(' 맛집')));
 assert.match(await new Lifestyle().answer({kind:'카페',arg:'전국'}),/네이버 검색 키/);
});

test('detailed comma-separated regions reach the place provider as one ordered query',async()=>{
 const queries=[];
 const service=new Lifestyle({clientId:'id',clientSecret:'secret',fetcher:async url=>{
  queries.push(url.searchParams.get('query'));return {ok:true,json:async()=>({items:[]})};
 }});
 await service.places({kind:'카페',region:'광주, 동구, 동명동'});
 await service.answer({kind:'맛집',arg:'경기, 수원시, 영통구, 이의동, 한식, 점심'});
 assert.equal(queries[0],'광주 동구 동명동 카페');
 assert.ok(queries.includes('경기 수원시 영통구 이의동 점심 식사 한식 맛집'));
});
test('expanded searches stay within provider limit, merge distinct restaurants and coalesce concurrent requests',async()=>{
 let calls=0;const queries=[];
 const service=new Lifestyle({clientId:'id',clientSecret:'secret',fetcher:async url=>{const batch=++calls;queries.push(url.searchParams.get('query'));assert.equal(url.searchParams.get('display'),'5');return {ok:true,json:async()=>({items:[item('공통 식당'),...Array.from({length:4},(_,i)=>item(`검색${batch} 식당${i}`))]})};}});
 const input={region:'부산',foodType:'국밥',extended:true};
 const [a,b]=await Promise.all([service.places(input),service.places(input)]);
 assert.equal(calls,3);assert.equal(new Set(queries).size,3);assert.equal(a,b);assert.equal(a.items.length,13);assert.ok(a.items.every(x=>x.originalUrl===''&&x.matchedQuery.includes('부산')));assert.equal(a.partial,false);
 await service.places(input);assert.equal(calls,3);assert.ok(!JSON.stringify(a).includes('secret'));assert.equal(a.items[0].rating,undefined);
});
test('branch addresses are preserved while whitespace duplicates are removed',async()=>{
 const service=new Lifestyle({clientId:'id',clientSecret:'secret',fetcher:async()=>({ok:true,json:async()=>({items:[item('밥집','서울 가'),item('밥 집','서울 가'),item('밥집','서울 나')]})})});
 assert.equal((await service.places({region:'서울',extended:true})).items.length,2);
});
test('missing keys still provide food-specific map search without remote calls',async()=>{
 const result=await new Lifestyle({fetcher:()=>{throw Error('must not call');}}).places({region:'제주 애월',foodType:'해산물',extended:true});
 assert.equal(result.configured,false);assert.equal(result.items.length,0);assert.match(decodeURIComponent(result.searchUrl),/제주 애월.*해산물/);
});
test('validation rejects unknown food categories and unbounded expansion values before remote calls',async()=>{
 const service=new Lifestyle({fetcher:()=>{throw Error('must not call');}});
 await assert.rejects(service.places({region:'서울',foodType:'<script>'}),/종류/);
 await assert.rejects(service.places({region:'서울',extended:'100'}),/설정/);
});
test('expanded search surfaces authentication failure instead of returning empty success',async()=>{
 let calls=0;const service=new Lifestyle({clientId:'id',clientSecret:'secret',fetcher:async()=>{calls++;return {ok:false,status:401};}});
 await assert.rejects(service.places({region:'서울',extended:true}),/인증/);assert.equal(calls,1);
});
test('secondary search failure returns verified primary items with an explicit partial indicator',async()=>{
 let calls=0;const service=new Lifestyle({clientId:'id',clientSecret:'secret',fetcher:async()=>++calls===1?{ok:true,json:async()=>({items:[item('확인된 식당')]})}:{ok:false,status:400}});
 const r=await service.places({region:'서울',extended:true});assert.equal(r.items.length,1);assert.equal(r.partial,true);assert.equal(calls,r.queries.length);assert.ok(calls>3);
});
test('different food categories have separate cache entries',async()=>{
 let calls=0;const service=new Lifestyle({clientId:'id',clientSecret:'secret',fetcher:async()=>{calls++;return {ok:true,json:async()=>({items:[]})};}});
 await service.places({region:'서울',foodType:'초밥'});await service.places({region:'서울',foodType:'한식'});assert.equal(calls,2);
});
test('전화번호는 형식이 맞을 때만 결과와 채팅 답변에 표시되고 링크·스크립트는 버린다',async()=>{
 const rows=[{title:'<b>밥집</b>',roadAddress:'서울 마포구 월드컵로 1',category:'음식점',telephone:'02-123-4567'},{title:'둘째집',roadAddress:'서울 마포구 월드컵로 2',category:'음식점',telephone:'javascript:alert(1)'},{title:'셋째집',roadAddress:'서울 마포구 월드컵로 3',category:'음식점'}];
 const service=new Lifestyle({clientId:'id',clientSecret:'secret',fetcher:async()=>({ok:true,json:async()=>({items:rows})})});
 const result=await service.places({region:'서울 마포'});
 assert.deepEqual(result.items.map(x=>x.telephone),['02-123-4567','','']);
 assert.match(result.items[0].url,/^https:\/\/map\.naver\.com\/p\/search\//);
 assert.match(result.note,/영업시간·전화번호/);
 const chat=await service.answer({kind:'맛집',arg:'서울 마포'});
 assert.match(chat,/☎02-123-4567/);assert.ok(chat.length<=200);assert.ok(!chat.includes('javascript'));
});
test('넓게 찾기는 음식 종류·근처 지역별 검색어를 최대 60개까지 만들고, 동시에 6개까지만 요청하며 결과는 최대 PLACE_MAX곳',async()=>{
 let active=0,peak=0,calls=0;const queries=[];
 const service=new Lifestyle({clientId:'id',clientSecret:'secret',fetcher:async url=>{const batch=++calls;queries.push(url.searchParams.get('query'));active++;peak=Math.max(peak,active);await new Promise(r=>setTimeout(r,2));active--;return {ok:true,json:async()=>({items:Array.from({length:5},(_,i)=>item(`검색${batch} 식당${i}`,`서울 마포구 ${batch}-${i}`))})};}});
 const r=await service.places({region:'서울 마포구',extended:true});
 assert.ok(r.queries.length>20&&r.queries.length<=Lifestyle.PLACE_QUERY_MAX,String(r.queries.length));
 assert.equal(new Set(queries).size,queries.length,'같은 검색어는 한 번만');assert.equal(calls,r.queries.length);
 assert.ok(queries.some(q=>/한식 맛집$/.test(q))&&queries.some(q=>/국밥 맛집$/.test(q)),'음식 종류별 검색어');
 assert.ok(peak<=Lifestyle.PLACE_CONCURRENCY,'동시 요청 '+peak);
 assert.ok(r.items.length>100,'결과가 15곳 제한 없이 늘어남: '+r.items.length);assert.match(r.note,/최대 1000곳/);
 const max=Lifestyle.PLACE_MAX;Lifestyle.PLACE_MAX=7;
 try{const capped=await new Lifestyle({clientId:'id',clientSecret:'secret',fetcher:async url=>({ok:true,json:async()=>({items:Array.from({length:5},(_,i)=>item(url.searchParams.get('query')+i))})})}).places({region:'서울 마포구',extended:true});assert.equal(capped.items.length,7);}
 finally{Lifestyle.PLACE_MAX=max;}
});
test('카페 넓게 찾기는 카페 종류 검색어를 쓰고, 종류를 고르면 예전처럼 적게 찾습니다',async()=>{
 const queries=[];const service=new Lifestyle({clientId:'id',clientSecret:'secret',fetcher:async url=>{queries.push(url.searchParams.get('query'));return {ok:true,json:async()=>({items:[]})};}});
 await service.places({kind:'카페',region:'서울 마포구',extended:true});
 assert.ok(queries.length>5&&queries.every(q=>q.includes('카페')),queries.join());
 queries.length=0;await service.places({region:'부산',foodType:'국밥',extended:true});assert.ok(queries.length<=3);
});
