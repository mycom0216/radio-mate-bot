// [lifestyle.mjs] RadioMate의 "생활 정보" 허브입니다. 날씨·미세먼지·기상특보·맛집·카페·여행·AI 대화 요청을 받아 해당 모듈로 나누고, 외부 API 호출·캐시·대체 경로를 한곳에서 조율합니다.
// 주요 export:
// - assistantRequest(message): 채팅 문장 → {kind,arg} 요청 객체(날씨·전국날씨·맛집·카페·여행류·greeting) 또는 null
// - Lifestyle 클래스: answer(채팅 답변 문자열), weather/forecast/districtForecast(앱 화면용 데이터), places(맛집·카페 목록), travel, converse(명령어 없는 대화), collectWeather/weatherStatus(운영 점검)
// - regions(17개 시·도 대표 좌표), weatherName, coordsOf, phoneOf, cleanText(네이버 검색 결과 정리)
// 외부 API와 우선순위:
// 1) 날씨: 기상청(weather-kma.mjs, WEATHER_SOURCE=kma일 때 운영 기본). 기상청에 없는 날짜·실패한 지역만 Open-Meteo(모델 자료)로 보충하고 날짜마다 출처를 표시합니다.
//    weatherSource='openmeteo'이면 Open-Meteo만 씁니다(중계 → 직접 → 과거 예보 서버 순서로 대체, 실패한 경로는 5분 쉼).
// 2) 미세먼지: 에어코리아(air-korea.mjs), 기상특보: 기상청 특보(weather-warnings.mjs). 둘 다 공공데이터포털 서비스키(KMA_SERVICE_KEY)와 각 서비스 활용신청 승인이 필요하며 없으면 안내 문구만 돌려줍니다.
// 3) 맛집·카페·여행 시설: 네이버 지역 검색(naver-search-config.mjs). 키가 없으면 네이버 지도 검색 링크만 돌려줍니다.
// 4) AI 대화: ai-chat.mjs(OpenAI). this.ai는 생성자가 아니라 server.mjs가 만든 AIChat을 나중에 대입해 연결합니다(없거나 키가 없으면 converse.mjs의 규칙 기반 대답).
// 캐시: 메모리 Map(최대 200건)에 TTL을 두며, 같은 키의 동시 요청은 하나로 합칩니다. 날씨는 보통 10분, 장소 검색은 5분.
// 시간대: 날짜·시각 계산은 모두 한국시간(KST, UTC+9)입니다. 스푼 채팅 한 건이 200자를 넘지 않도록 문구를 줄이는 곳이 많습니다.
// 방송 서버는 시작 시 Lifestyle을 만들어 엔진(core.mjs)과 HTTP API가 공유하며, 오류는 사용자에게 보일 한국어 메시지로 만들어 던지거나(strict) 문자열로 돌려줍니다.
import {createHmac} from 'node:crypto';
import {diningRequest,diningQuery,diningPrompt,diningGuide,diningRegion,normalizeCommand} from './dining.mjs';
import {foodTypes,cafeTypes,diningRegions} from './public/dining-guide.mjs';
import {parseWeatherQuery,weatherRange,koreaDate,shiftDate,forecastReply,weatherRequest,districtChatPage,districtForecastReply} from './weather-periods.mjs';
import {districtCatalog,selectDistricts,districtPage,districtLabel,installDistricts} from './weather-districts.mjs';
import {selectDongs,collapseDongs,nearbyCells,nearbyDistricts,distanceText,distanceKm,placeLabel,installDongs} from './weather-places.mjs';
import {travelRequest,travelKinds,travelInfo,travelAnswer} from './travel.mjs';
import {smallTalk,fallbackChat} from './converse.mjs';
import {currentLine,hourlyReply,umbrellaReply,outfitReply,nationalOutfitReply,briefingReply,yesterdayReply,sunReply,weatherHelp} from './weather-extras.mjs';
import {AirKorea,sidoOf,dustReply,dustShort,dustForecastReply} from './air-korea.mjs';
import {KmaWarnings,warningReply,alertShort} from './weather-warnings.mjs';
import {naverSearchRequest} from './naver-search-config.mjs';
import {DatabaseSync} from 'node:sqlite';
import {WeatherDb} from './weather-db.mjs';
import {KmaWeather,KMA_LABEL} from './weather-kma.mjs';
// External requests run outside SQLite transactions. Keys never leave the server.
// 시·도 대표 지점 [이름, 위도, 경도]. Open-Meteo 호출(전국 목록)과 기상청 DB가 없을 때의 지역 목록으로 씁니다. 순서가 !전국날씨 페이지(6곳씩 3쪽) 순서입니다.
export const regions=[['서울',37.5665,126.978],['부산',35.1796,129.0756],['대구',35.8714,128.6014],['인천',37.4563,126.7052],['광주',35.1595,126.8526],['대전',36.3504,127.3845],['울산',35.5384,129.3114],['세종',36.48,127.289],['경기',37.2636,127.0286],['강원',37.8813,127.73],['충북',36.6424,127.489],['충남',36.6588,126.6728],['전북',35.8242,127.148],['전남',34.8161,126.4629],['경북',36.5684,128.7294],['경남',35.2285,128.6811],['제주',33.4996,126.5312]];
// 도시·약칭 → 시·도 대표 지점 이름(예: 수원 → 경기). 기상청 DB(weather-db.mjs)를 쓰지 않을 때만 resolveRegion이 사용합니다.
const aliases={수원:'경기',춘천:'강원',청주:'충북',홍성:'충남',전주:'전북',무안:'전남',안동:'경북',창원:'경남',경기도:'경기',강원도:'강원',충청북도:'충북',충청남도:'충남',전라북도:'전북',전라남도:'전남',경상북도:'경북',경상남도:'경남',제주도:'제주'};
// 여러 출처가 섞여도 기상청을 항상 먼저 표시합니다.
// 출처 이름들을 중복 없이 모아 기상청이 항상 맨 앞에 오게 정렬합니다. 예: ['Open-Meteo','기상청'] → ['기상청','Open-Meteo']
const orderSources=list=>[...new Set(list)].sort((a,b)=>(a===KMA_LABEL?0:1)-(b===KMA_LABEL?0:1));
// WMO 날씨 코드(Open-Meteo weather_code) → 한국어 상태. 0 맑음, 1·2 구름 조금, 3 흐림, 45·48 안개, 51~57 이슬비, 61~67·80~82 비, 71~77·85·86 눈, 95~99 뇌우, 그 밖은 '확인 중'.
export function weatherName(code){return code===0?'맑음':[1,2].includes(code)?'구름 조금':code===3?'흐림':[45,48].includes(code)?'안개':[51,53,55,56,57].includes(code)?'이슬비':[61,63,65,66,67,80,81,82].includes(code)?'비':[71,73,75,77,85,86].includes(code)?'눈':[95,96,99].includes(code)?'뇌우':'확인 중';}
// 네이버 지역 검색의 mapx·mapy(WGS84 경도·위도 ×10^7)를 우리나라 범위일 때만 좌표로 바꿉니다.
// 예: {mapx:'1269780000', mapy:'375665000'} → {lat:37.5665, lon:126.978}. 숫자가 아니거나 한반도 범위(위도 33~39.5, 경도 124~132.5) 밖이면 빈 객체라 거리 계산에서 제외됩니다.
export function coordsOf(item){const lon=Number(item?.mapx)/1e7,lat=Number(item?.mapy)/1e7;return Number.isFinite(lat)&&Number.isFinite(lon)&&lat>=33&&lat<=39.5&&lon>=124&&lon<=132.5?{lat,lon}:{};}
// 네이버 검색 결과 주소의 첫 낱말(시·도 정식 이름) → 짧은 이름. 전국 맛집 추천에서 검색한 지역과 결과 주소의 지역이 같은지 확인할 때 씁니다.
const PROVINCE_NAME={'서울특별시':'서울','부산광역시':'부산','대구광역시':'대구','인천광역시':'인천','대전광역시':'대전','울산광역시':'울산','세종특별자치시':'세종','경기도':'경기','강원특별자치도':'강원','충청북도':'충북','충청남도':'충남','전북특별자치도':'전북','경상북도':'경북','경상남도':'경남','제주특별자치도':'제주','전남광주통합특별시':'전남광주'};
// 네이버가 전화번호를 주는 경우에만 표시하고, 숫자·하이픈·괄호·공백·+ 모양이 아니면 버립니다(링크·스크립트 방지).
// 예: '062-123-4567' → 그대로, '+82 2-123-4567' → 그대로, '<a>링크</a>' 나 'javascript:…' → ''(버림).
// 정규식 설명: ^\+? 는 맨 앞의 + 선택, [0-9] 숫자로 시작, [0-9\-() ]{6,17} 는 숫자·하이픈·괄호·공백이 6~17개 이어짐, $ 는 끝. 그러므로 7~18자 길이의 "전화번호 모양"만 통과합니다.
export function phoneOf(value){const text=cleanText(value).trim();return /^\+?[0-9][0-9\-() ]{6,17}$/.test(text)?text:'';}
// 네이버 검색 결과의 문자열 정리: <b>…</b> 같은 HTML 태그를 지우고 &amp; &lt; &gt; &quot; &#39; 다섯 가지만 문자로 되돌린 뒤 300자까지만 씁니다. 예: '<b>맛집</b> &amp; 카페' → '맛집 & 카페'
// 정규식 /<[^>]*>/g 는 '<'로 시작해 '>' 전까지의 모든 글자를 한 태그로 보고(g: 전부) 지웁니다. 엔티티 치환은 객체 표({amp:'&',...})에서 매칭된 이름으로 원래 문자를 찾는 방식입니다. 태그를 먼저 지운 뒤 엔티티를 풀어, 풀린 '<'가 태그로 오해되지 않게 합니다.
export function cleanText(value){return String(value??'').replace(/<[^>]*>/g,'').replace(/&(amp|lt|gt|quot|#39);/g,(_,e)=>({amp:'&',lt:'<',gt:'>',quot:'"','#39':"'"}[e])).slice(0,300);}
// 채팅 한 줄을 요청 객체로 바꿉니다. 우선순위: 맛집·카페 → 여행류 → 날씨(weatherRequest) → "!날씨…" 변형 → 짧은 별칭(!우산 부산) → "!전국날씨·날씨·맛집·카페·채팅·대화".
// "!채팅 …"은 안의 문장에서 여행·날씨·맛집 의도를 다시 찾고, 못 찾으면 {kind:'greeting', arg}(AI·잡담)로 보냅니다. 해당 없으면 null.
export function assistantRequest(message){
 message=normalizeCommand(message);
 const dining=diningRequest(message);if(dining)return dining;
 const travel=travelRequest(message);if(travel)return travel;
 const weather=weatherRequest(message);if(weather)return weather;
 // body: 맨 앞의 '!'와 그 뒤 공백을 뗀 명령 본문. 위의 세 요청(맛집·여행·날씨)은 각 모듈이 먼저 판별하고, 아래는 이 파일이 직접 처리하는 별칭·변형 명령입니다.
 const body=String(message).trim().replace(/^!\s*/,'');
 // 느낌표로 시작하고 "(이번주|다음주|내일|오늘|현재)* (전국)? 날씨" 꼴이면 날씨 명령으로 봅니다. 예: "!이번주 전국 날씨 2" → {kind:'전국날씨', arg:'이번주 전국 2'}
 if(String(message).trim().startsWith('!')&&/^(?:(?:이번\s*주|다음\s*주|내일|오늘|현재)\s*)*(?:전국\s*)?(?:(?:이번\s*주|다음\s*주|내일|오늘|현재)\s*)*날씨(?:\s|$)/u.test(body))return {kind:body.includes('전국')?'전국날씨':'날씨',arg:body.replace(/날씨/u,'').trim()};
 // 짧은 별칭: !우산 부산 → !날씨 부산 우산 (시간별·옷차림·일출·일몰도 같음). 엔진은 이 별칭을 날씨 명령으로 취급합니다.
 const short=/^!\s*(우산|옷차림|일출|일몰|시간별|브리핑|어제|초미세먼지|미세먼지|먼지|기상특보|특보)(?:\s+(.*))?$/u.exec(String(message).trim());if(short)return {kind:'날씨',arg:`${short[2]||''} ${short[1]}`.trim()};
 const m=/^!\s*(전국날씨|날씨|맛집|카페|채팅|대화)(?:\s+(.*))?$/u.exec(String(message).trim());if(!m)return null;
 let [,kind,arg='']=m;
 if(['채팅','대화'].includes(kind)){
   const travel=travelRequest('!'+arg.trim());if(travel)return travel;
   const question=arg.trim();const intent=/(전국\s*날씨|날씨|맛집|카페)/u.exec(question);
   if(intent){kind=intent[1].replace(/\s/g,'');arg=question.replace(intent[0],'').replace(/(알려줘|추천해줘|추천|어때|좀|\?)/g,'').trim();}
   else if(/(시간별|시간대별|우산|옷차림|일출|일몰|브리핑|초미세먼지|미세먼지|먼지|기상특보|특보)/u.test(question))return {kind:'날씨',arg:question.replace(/(알려줘|추천해줘|추천|어때|좀|\?)/g,'').trim()};
   else return {kind:'greeting',arg:question};
 }
 return {kind,arg};
}
// Promise.allSettled와 같지만 한 번에 limit개씩만 실행합니다. (외부 API에 요청이 한꺼번에 몰리지 않도록)
// 최대 limit개씩만 동시에 실행하며 결과는 입력 순서를 유지합니다. 한 건이 실패해도 던지지 않고 {status:'rejected'}로 담습니다(그래서 Promise.allSettled와 같은 모양).
async function settleLimited(list,limit,run){
 // 동작 원리: "일꾼(worker)" 함수를 limit개 동시에 띄우고, 각 일꾼은 공용 번호표(next)를 하나씩 뽑아(next++) 자기 차례 항목을 처리합니다. JS는 한 번에 한 줄씩 실행되므로 같은 번호를 두 일꾼이 뽑는 일은 없습니다.
 // 결과는 처리가 끝난 순서가 아니라 results[i]에 원래 자리(i)로 넣어 입력 순서를 보존합니다. 항목 수보다 일꾼이 많을 필요는 없어 Math.min으로 제한합니다.
 const results=new Array(list.length);let next=0;
 const worker=async()=>{while(next<list.length){const i=next++;try{results[i]={status:'fulfilled',value:await run(list[i])};}catch(reason){results[i]={status:'rejected',reason};}}};
 await Promise.all(Array.from({length:Math.min(limit,list.length)},worker));
 return results;
}
// Lifestyle 구성: 생성자에서 설정을 받아 AirKorea·KmaWarnings·KmaWeather를 만들고, 날씨/장소/대화 요청을 처리합니다. 인스턴스 필드: cache·pending(캐시), weatherRetryAt(Open-Meteo 경로별 재시도 시각),
// weatherDb·kma(기상청 모드일 때), air·warn(서비스키가 있을 때), districtDb·districtKma(시·군·구 단위 조회용 메모리 DB, 처음 필요할 때 생성).
export class Lifestyle {
 // 옵션: clientId/clientSecret=네이버 검색 키, provider='hub'|'legacy'(네이버 API 종류), weatherProxyURL/Key=Open-Meteo 중계 서버(선택), weatherSource='kma'|'openmeteo',
 // weatherDb=기상청 모드의 SQLite 래퍼(없으면 메모리 DB), kmaKey=공공데이터포털 서비스키, kmaBase/kmaKeyParam=게이트웨이 주소·키 파라미터 이름 변경용, defaultRegion=지역을 쓰지 않았을 때의 기본 지역,
 // log=운영 로그 함수, fetcher/now=테스트에서 가짜 fetch·시간을 넣기 위한 주입 자리입니다.
 constructor({clientId='',clientSecret='',provider='hub',weatherProxyURL='',weatherProxyKey='',weatherSource='openmeteo',weatherDb=null,kmaKey='',kmaBase='',kmaKeyParam='',defaultRegion='',log=()=>{},fetcher=fetch,now=Date.now}={}){
  Object.assign(this,{clientId,clientSecret,provider,weatherProxyURL,weatherProxyKey,defaultRegion,fetcher,now,log});this.cache=new Map();this.pending=new Map();this.weatherRetryAt=new Map();
  // weatherSource: 'kma'(기상청 동네예보·중기예보, 운영 기본값) 또는 'openmeteo'(Open-Meteo 모델 자료). 기상청이 실패하거나 범위를 벗어난 날짜는 Open-Meteo로 보충합니다.
  if(!['kma','openmeteo'].includes(weatherSource))throw Error('WEATHER_SOURCE는 kma 또는 openmeteo여야 합니다.');
  this.weatherSource=weatherSource;
  this.air=String(kmaKey||'').trim()?new AirKorea({fetcher:(...args)=>this.fetcher(...args),now:()=>this.now(),key:kmaKey}):null; // 미세먼지(에어코리아)·기상특보는 같은 공공데이터포털 서비스키를 씁니다
  this.warn=String(kmaKey||'').trim()?new KmaWarnings({fetcher:(...args)=>this.fetcher(...args),now:()=>this.now(),key:kmaKey}):null;
  if(weatherSource==='kma'){this.weatherDb=weatherDb||new WeatherDb(new DatabaseSync(':memory:'));this.kma=new KmaWeather({db:this.weatherDb,fetcher:(...args)=>this.fetcher(...args),now:()=>this.now(),log:message=>this.log(message),key:kmaKey,...(kmaBase?{base:kmaBase}:{}),...(kmaKeyParam?{keyParam:kmaKeyParam}:{})});}
 }
 // 안내 문구용 지역 이름 목록(기상청 DB가 있으면 DB의 사용 중인 지역, 없으면 17개 시·도).
 regionNames(){return this.weatherDb?this.weatherDb.names():regions.map(r=>r[0]);}
 // 안내 문구용 지역 목록: 스푼 채팅 200자를 넘지 않도록 앞에서부터 담고 나머지는 "외 N곳"으로 줄입니다.
 // 140자 제한 이유: 이 목록 앞뒤에 다른 안내 문구가 붙어도 채팅 한 건 200자 안에 들어오게 여유를 두기 위함입니다. 한 곳이라도 넘기면 그 앞까지만 담고 나머지 수를 "외 N곳"으로 표시합니다.
 regionListText(){const names=this.regionNames();let text='',count=0;for(const name of names){const next=text?text+' · '+name:name;if(next.length>140)break;text=next;count++;}return text+(count<names.length?` 외 ${names.length-count}곳`:'');}
 // 입력한 지역 이름 → 지원하는 지역 id 또는 null. 기상청 DB가 있으면 DB 별칭·이름으로, 없으면 aliases 표로 찾습니다('서울특별시' → '서울' 처럼 시·도 꼬리도 뗍니다).
 resolveRegion(text){
  if(this.weatherDb)return this.weatherDb.resolve(text)?.id??null;
  const name=aliases[text]||text.replace(/(특별자치시|특별자치도|특별시|광역시)$/,'');return regions.some(r=>r[0]===name)?name:null;
 }
 // 전국 목록(17개)에 없는 추가 지역(예: 목포)은 그 지역만 따로 조회합니다.
 onlyRegion(region){const loc=region&&this.weatherDb?.get(region);return loc&&!loc.national?loc.id:null;}
 // 운영 서버가 주기적으로 호출해 동네예보 스냅샷과 일별 기록을 DB에 쌓습니다(오늘 최저기온은 새벽 발표분에만 들어 있음).
 async collectWeather(){if(this.weatherSource!=='kma')return;await this.kma.each(this.weatherDb.national(),loc=>this.kma.hourly(loc).catch(()=>{}));this.lastCollect=this.now();}
 // 운영 점검 화면용 요약(비밀 값 없음). 기상청 호출이 실패하면 hourly.ok / mid.ok가 false가 됩니다.
 weatherStatus(){return this.weatherSource==='kma'?{source:'kma',...this.kma.status(),collectedAt:this.lastCollect||null}:{source:'openmeteo'};}
 // 네이버 검색 키가 모두 설정되어 있는지.
 get configured(){return !!(this.clientId&&this.clientSecret);}
 // TTL 캐시 + 중복 요청 합치기: ttl(ms) 안의 값은 재사용하고, 같은 key로 진행 중인 요청이 있으면 그 Promise를 함께 기다립니다. 실패한 요청은 저장하지 않으며, 200건을 넘으면 가장 오래된 것부터 지웁니다.
 // 읽는 순서: ①유효한 캐시(until이 지금보다 뒤)가 있으면 그 값 ②같은 key로 이미 진행 중인 요청(pending)이 있으면 그 Promise ③없으면 fn()을 실행해 결과를 캐시에 저장. 성공했을 때만 저장하므로(.then) 실패는 다음 호출에서 다시 시도됩니다.
 // .finally는 성공·실패와 무관하게 진행 중 표시를 지웁니다. Map.keys().next().value는 가장 먼저 넣은 키라 "가장 오래된 항목"을 지우는 단순한 방식(FIFO)입니다. Promise는 "나중에 끝나는 작업"을 나타내는 객체입니다.
 async cached(key,ttl,fn){const old=this.cache.get(key);if(old&&old.until>this.now())return old.value;if(this.pending.has(key))return this.pending.get(key);const task=fn().then(value=>{if(this.cache.size>=200)this.cache.delete(this.cache.keys().next().value);this.cache.set(key,{value,until:this.now()+ttl});return value;}).finally(()=>this.pending.delete(key));this.pending.set(key,task);return task;}
 // 네이버 검색 API용 JSON GET. 6초 타임아웃으로 최대 2번 시도합니다(연결 실패·형식 오류·5xx일 때만 한 번 더). 401/403은 인증·권한, 429는 호출 한도 안내 문구로 바꿔 던집니다.
 // 키는 헤더로만 보내며 오류 메시지에 포함하지 않습니다.
 async json(url,headers={}){
  // attempt는 0(첫 시도)과 1(재시도). continue는 다음 반복(재시도)으로 넘어가며, 두 번째 시도에서도 실패하면 아래 throw로 사용자용 문구를 던집니다. 4xx(키·한도 문제)는 다시 해도 소용없어 재시도하지 않습니다.
  for(let attempt=0;attempt<2;attempt++){
   let res;try{res=await this.fetcher(url,{headers,signal:AbortSignal.timeout(6000)});}catch{if(!attempt)continue;throw Error('검색 서버에 연결하지 못했습니다. 잠시 후 다시 시도해주세요.');}
   if(res.ok){try{return await res.json();}catch{if(!attempt)continue;throw Error('검색 응답 형식을 확인하지 못했습니다.');}}
   if(res.status>=500&&!attempt)continue;
   throw Error(res.status===401||res.status===403?'검색 API 인증·사용 권한을 확인해주세요.':res.status===429?'검색 API 호출 한도를 확인하거나 잠시 후 다시 시도해주세요.':'검색 서비스가 응답하지 않습니다. 잠시 후 다시 시도해주세요.');
  }
 }

 // Open-Meteo 호출. 시도 순서: ① 중계 서버(proxy; weatherProxyURL·Key가 있을 때만, 5초) → ② 직접 호출(direct, 4초) → ③ 과거 예보 서버(archive, 7초; 호스트를 historical-forecast-api로 바꾼 같은 요청).
 // proxy·direct는 실패하면 5분 동안 건너뜁니다(weatherRetryAt). archive는 마지막 수단이라 쉬지 않으며, 이것도 실패하면 마지막 원인 문구로 예외를 던집니다.
 // 응답 검사: 배열이고 길이가 요청한 지점 수(count)와 같으며 각 항목에 current(현재) 또는 daily.time(일별)이 있어야 합니다(지점이 하나면 배열로 감쌈).
 async weatherJSON(url,period,count=regions.length,allowProxy=true){
  // 같은 요청(쿼리 포함)에서 서버 주소(호스트)만 바꾼 복사본을 만들어 마지막 대체 경로로 씁니다.
  const reserve=new URL(url);
  reserve.hostname='historical-forecast-api.open-meteo.com';
  const providers=[{id:'direct',url,timeout:4000},{id:'archive',url:reserve,timeout:7000}];
  if(allowProxy&&this.weatherProxyURL&&this.weatherProxyKey){
   // 중계 서버 요청 서명: HMAC-SHA256(timestamp + "\n" + body)을 x-radiomate-signature 헤더로 보내 서버가 요청의 진위·재전송 여부를 확인하게 합니다. 키 자체는 전송하지 않습니다.
   const timestamp=Date.now(),body=JSON.stringify({period}),signature=createHmac('sha256',this.weatherProxyKey).update(timestamp+'\n'+body).digest('hex');
   providers.unshift({id:'proxy',url:this.weatherProxyURL,timeout:5000,options:{method:'POST',headers:{'Content-Type':'application/json','x-radiomate-time':String(timestamp),'x-radiomate-signature':signature},body}});
  }
  // 경로를 순서대로 시도합니다. 최근 실패로 쉬는 중(weatherRetryAt이 아직 미래)인 경로는 건너뛰고, 성공하면 쉬는 표시를 지운 뒤 바로 반환합니다. 실패하면 300000ms(5분) 동안 그 경로를 쉽니다.
  // AbortSignal.timeout(ms)은 응답이 그 시간 안에 오지 않으면 요청을 중단시킵니다. failure는 "어느 단계에서 실패했는지"에 따라 최종 오류 문구를 바꾸기 위한 변수입니다.
  for(const provider of providers){
   if(provider.id!=='archive'&&this.weatherRetryAt.get(provider.id)>this.now())continue;
   let failure='날씨 서버에 연결하지 못했습니다. 잠시 후 다시 조회해주세요.';
   try{
    const response=await this.fetcher(provider.url,{...provider.options,signal:AbortSignal.timeout(provider.timeout)});
    if(!response.ok)throw Error('Unavailable forecast');
    failure='날씨 서버의 응답 형식을 확인하지 못했습니다. 잠시 후 다시 조회해주세요.';
    let data=await response.json();if(count===1&&!Array.isArray(data))data=[data];
    if(!Array.isArray(data)||data.length!==count||data.some(item=>!(period==='current'?item?.current:Array.isArray(item?.daily?.time))))throw Error('Invalid forecast');
    this.weatherRetryAt.delete(provider.id);
    return data;
   }catch(error){
    if(provider.id==='archive')throw Error(failure,{cause:error});
    this.weatherRetryAt.set(provider.id,this.now()+300000);
   }
  }
 }

 // 앱·채팅의 현재 날씨(17개 시·도 또는 지역 하나). period가 current가 아니면 forecast로 넘깁니다. 기상청 모드는 10분 캐시(키에 KST 날짜와 개별 지역 포함).
 // 반환: {source,sources,observed,updatedAt,note,items:[{region,temperature,condition,time,…}]}
 async weather(options={}){
  if(options.period&&options.period!=='current')return this.forecast(options.period,options.region);
  if(this.weatherSource==='kma'){const only=this.onlyRegion(options.region);return this.cached('weather:kma:'+koreaDate(this.now())+':'+(only||''),600000,()=>this.kmaCurrent(only));}
  return this.openMeteoCurrent();
 }
 // 기상청 현재 날씨: 지역별로 기상청 값을 받고, 받지 못한 지역(failed)이 있을 때만 Open-Meteo 현재값으로 보충해 항목마다 source를 표시합니다. 보충도 못 한 지역이 있으면 예외입니다.
 // observed는 모든 기상청 항목이 초단기실황(관측값)일 때만 true이며, note에 실제 어떤 자료인지(관측/예보/보충)를 적습니다.
 async kmaCurrent(only){
  const locations=only?[this.weatherDb.get(only)]:this.weatherDb.national(),{items,failed}=await this.kma.current(locations);
  let model=new Map();
  if(failed.length)try{model=new Map((await this.openMeteoCurrent()).items.map(item=>[item.region,item]));}catch{}
  const live=new Map(items.map(item=>[item.region,{...item,source:KMA_LABEL}])),merged=locations.map(loc=>live.get(loc.id)||(model.has(loc.id)?{...model.get(loc.id),source:'Open-Meteo'}:null));
  if(merged.some(item=>!item))throw Error('날씨 응답에 누락된 값이 있습니다.');
  const sources=orderSources(merged.map(item=>item.source)),kmaItems=merged.filter(item=>item.source===KMA_LABEL),seen=kmaItems.filter(item=>item.observed).length,observed=kmaItems.length>0&&seen===kmaItems.length;
  // 서비스키가 있으면 현재 기온은 기상청 초단기실황(관측값)입니다. 실황을 못 받은 지역은 현재 시각의 동네예보값을 씁니다.
  const basis=observed?'기상청 초단기실황(관측값)의 현재 기온이며 날씨 상태는 현재 시각의 동네예보를 함께 씁니다.':seen?'일부 지역은 기상청 초단기실황(관측값), 나머지는 현재 시각의 동네예보값입니다.':'기상청 동네예보(1시간 단위)의 현재 시각 예보값이며 실제 관측값이 아닙니다.';
  return {source:sources.join('+'),sources,observed,updatedAt:this.now(),note:basis+(sources.includes('Open-Meteo')?' 기상청 응답이 없는 지역은 Open-Meteo 모델로 보충했습니다.':''),items:merged};
 }
 // Open-Meteo 현재 날씨(17개 시·도 한 번에 요청, 10분 캐시). 기온·날씨 코드가 숫자가 아니면 응답 오류로 봅니다. 코드는 weatherName으로 한국어로 바꿉니다.
 async openMeteoCurrent(){return this.cached('weather:'+koreaDate(this.now()),600000,async()=>{
  const url=new URL('https://api.open-meteo.com/v1/forecast');url.search=new URLSearchParams({latitude:regions.map(r=>r[1]).join(','),longitude:regions.map(r=>r[2]).join(','),current:'temperature_2m,weather_code',timezone:'Asia/Seoul',forecast_days:'1'});
  const result=await this.weatherJSON(url,'current');if(!Array.isArray(result)||result.length!==regions.length)throw Error('날씨 응답을 확인하지 못했습니다.');
  return {source:'Open-Meteo',updatedAt:this.now(),note:'17개 시·도 대표 지점의 모델 기반 현재 날씨입니다.',items:result.map((r,i)=>{if(!Number.isFinite(r.current?.temperature_2m)||!Number.isInteger(r.current?.weather_code))throw Error('날씨 응답에 누락된 값이 있습니다.');return {region:regions[i][0],temperature:r.current.temperature_2m,condition:weatherName(r.current.weather_code),time:r.current.time};})};
 });}
 // 기간별 예보(내일·이번주·다음주). period가 current면 현재 날씨로 넘깁니다. 기상청 모드는 10분 캐시(키: KST 오늘·범위·지역).
 async forecast(period,region=null){
  const range=weatherRange(period,this.now());if(period==='current')return this.weather({region});
  if(this.weatherSource==='kma'){const only=this.onlyRegion(region);return this.cached('forecast:kma:'+range.today+':'+range.start+':'+range.end+':'+(only||''),600000,()=>this.kmaForecast(range,only));}
  return this.openMeteoForecast(range);
 }
 // 기상청(동네예보 → 중기예보 → 저장해 둔 지난 예보값)을 우선 쓰고, 비어 있는 날짜만 Open-Meteo로 보충하며 날짜마다 출처를 남깁니다.
 // selected는 대상 지역 객체 목록(없으면 전국 17곳 또는 only 한 곳), provider는 기상청 클라이언트(시·군·구 조회에서는 별도 인스턴스).
 // 날짜별 처리: 기상청 값이 최저≤최고로 정상이면 그대로(partial=오늘 남은 시간 기준, stored=지난 날짜 저장값 표시), 아니면 Open-Meteo 값, 둘 다 없으면 '예보 미제공'.
 async kmaForecast(range,only,selected=null,provider=this.kma){
  const locations=selected||(only?[this.weatherDb.get(only)]:this.weatherDb.national()),kma=await provider.days(range,locations);
  let model=new Map();
  if(locations.some(loc=>range.dates.some(date=>!kma.get(loc.id)?.has(date))))try{model=new Map((await this.openMeteoForecast(range,selected)).items.map(item=>[item.region,new Map(item.days.filter(day=>day.available).map(day=>[day.date,day]))]));}catch{}
  const items=locations.map(loc=>({region:loc.id,days:range.dates.map(date=>{
   const past=date<range.today,day=kma.get(loc.id)?.get(date);
   if(day&&Number.isFinite(day.min)&&Number.isFinite(day.max)&&day.min<=day.max)return {date,past,available:true,min:day.min,max:day.max,condition:day.condition,rainChance:Number.isFinite(day.rain)?day.rain:null,source:KMA_LABEL,...(day.partial?{partial:true}:{}),...(past?{stored:true}:{})};
   const alt=model.get(loc.id)?.get(date);
   return alt?{...alt,source:'Open-Meteo'}:{date,past,available:false,min:null,max:null,condition:'예보 미제공',rainChance:null,source:null};
  })}));
  const sources=orderSources(items.flatMap(item=>item.days).filter(day=>day.available).map(day=>day.source));
  return {...range,source:sources.join('+')||KMA_LABEL,sources,updatedAt:this.now(),note:'기상청 동네예보(오늘~글피)'+(this.kma.key?'·중기예보':'')+' 기준입니다.'+(sources.includes('Open-Meteo')?' 제공 범위 밖이거나 저장값이 없는 날짜는 Open-Meteo 모델로 보충했고 날짜마다 출처를 표시합니다.':'')+' 주간 기준은 월요일~일요일이며 지난 날짜는 저장해 둔 예보값으로 관측값이 아닙니다.'+(items.some(item=>item.days.some(day=>day.partial))?' 오늘 최저·최고는 이미 지난 시간이 빠진 값일 수 있어 "남은 시간 기준"으로 표시합니다.':''),items};
 }
 // Open-Meteo 일별 예보. 최저·최고·강수확률·날씨 코드를 날짜 배열과 맞춰 읽으며, 배열 길이·날짜 형식이 맞지 않으면 예외입니다. 강수확률은 0~100일 때만 쓰고 아니면 null(미제공)입니다.
 // selected가 있으면 그 지점들만 조회하고 중계 서버는 쓰지 않습니다(allowProxy=false).
 async openMeteoForecast(range,selected=null){
  const locations=selected||regions.map(([id,lat,lon])=>({id,lat,lon}));
  return this.cached('forecast:'+range.today+':'+range.start+':'+range.end+':'+locations.map(loc=>loc.id).join('|'),600000,async()=>{
   const url=new URL('https://api.open-meteo.com/v1/forecast');url.search=new URLSearchParams({latitude:locations.map(r=>r.lat).join(','),longitude:locations.map(r=>r.lon).join(','),daily:'weather_code,temperature_2m_min,temperature_2m_max,precipitation_probability_max',timezone:'Asia/Seoul',temperature_unit:'celsius',start_date:range.start,end_date:range.end});
   const result=await this.weatherJSON(url,range.period,locations.length,!selected);if(!Array.isArray(result)||result.length!==locations.length)throw Error('전국 예보 응답을 확인하지 못했습니다.');
   return {...range,source:'Open-Meteo',updatedAt:this.now(),note:'17개 시·도 대표 지점의 모델 예보입니다. 주간 기준은 월요일~일요일이며, 지난 날짜는 모델 기반 과거 자료입니다.',items:result.map((response,i)=>{
    const daily=response.daily;if(!Array.isArray(daily?.time)||daily.time.some(day=>typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day))||new Set(daily.time).size!==daily.time.length)throw Error('일별 예보 날짜를 확인하지 못했습니다.');
    for(const key of ['weather_code','temperature_2m_min','temperature_2m_max','precipitation_probability_max'])if(!Array.isArray(daily[key])||daily[key].length!==daily.time.length)throw Error('일별 예보 응답에 누락된 항목이 있습니다.');
    return {region:locations[i].id,days:range.dates.map(date=>{const at=daily.time.indexOf(date),min=daily.temperature_2m_min[at],max=daily.temperature_2m_max[at],code=daily.weather_code[at],chance=daily.precipitation_probability_max[at];const available=at>=0&&Number.isFinite(min)&&Number.isFinite(max)&&min<=max&&Number.isInteger(code);return {date,past:date<range.today,available,min:available?min:null,max:available?max:null,condition:available?weatherName(code):'예보 미제공',rainChance:available&&Number.isFinite(chance)&&chance>=0&&chance<=100?chance:null,source:'Open-Meteo'};})};
   })};
  });
 }
 // 앱 화면용: 전국 시·군·구 지역 목록(출처·기준일·시·도 목록·각 지역 id·이름·표시 이름).
 districtLocations(){return {source:districtCatalog.sourcePage,updatedAt:districtCatalog.retrievedAt,total:districtCatalog.locations.length,provinces:[...new Set(districtCatalog.locations.map(loc=>loc.province))],locations:districtCatalog.locations.map(loc=>({id:loc.id,province:loc.province,name:loc.name,label:districtLabel(loc)}))};}
 // 앱 화면용 시·군·구 단위 예보(페이지 나누기). 한 번에 최대 24곳까지(districtPage 검증), 결과는 10분 캐시합니다. 기상청 모드에서는 별도 메모리 DB·클라이언트(districtService)를 써서
 // 방송 운영용 표(weather_daily 등)를 건드리지 않습니다.
 async districtForecast(period,{region='',page=1,pageSize=12}={}){
  const range=weatherRange(period,this.now()),slice=districtPage(region,page,pageSize);
  return this.cached('district:'+range.today+':'+period+':'+JSON.stringify([region,page,pageSize])+':'+slice.locations.map(loc=>loc.id).join('|'),600000,async()=>{
   let data;
   if(this.weatherSource==='kma'){
    // Detailed-region weather has a separate in-memory cache; production broadcast tables are untouched.
    this.districtService();
    data=await this.kmaForecast(range,null,slice.locations.map(loc=>this.districtDb.get(loc.id)),this.districtKma);
   }else data=await this.openMeteoForecast(range,slice.locations);
   return {...data,scope:'districts',region,total:slice.total,page,pages:slice.pages,pageSize,items:data.items.map((item,i)=>({...item,displayName:districtLabel(slice.locations[i])})),note:'기상청 지역 목록의 시·군·구 및 특수지점 대표 좌표 기준입니다. '+(this.weatherSource==='kma'?'기상청 단기예보를 우선하고 없는 날짜는 해당 좌표의 Open-Meteo 모델로 보충합니다. ':'Open-Meteo 모델 예보입니다. ')+'주간은 한국시간 월~일, 지난 날짜는 과거 모델 또는 저장된 예보값으로 관측값이 아닙니다. 제공되지 않은 날짜는 미제공으로 표시합니다.'};
  });
 }
 // 시·군·구 단위 날씨용 메모리 DB와 기상청 클라이언트를 한 번만 만들어 돌려줍니다. (방송 운영용 표는 건드리지 않습니다)
  districtService(){
   if(!this.districtDb){this.districtDb=new WeatherDb(new DatabaseSync(':memory:'));installDistricts(this.districtDb.db);installDongs(this.districtDb.db);this.districtKma=new KmaWeather({db:this.districtDb,fetcher:(...args)=>this.fetcher(...args),now:()=>this.now(),log:message=>this.log(message),key:this.kma.key,base:this.kma.base,keyParam:this.kma.keyParam});}
   return {db:this.districtDb,kma:this.districtKma};
  }
  // 시·도 대표 지점이나 주요 시로 해석되지 않는 지역 이름을 전국 시·군·구 목록(257곳)에서 찾아
  // 옷차림·우산·시간별·일출·일몰·현재 날씨를 안내합니다. 이름이 여러 곳에 해당하면 후보를 보여 주고 시·도·구를 함께 입력하도록 안내하며, 어디에도 없으면 null을 돌려줍니다.
  async districtExtra(selection,text){
   const query=String(text||'').trim(),word={outfit:'옷차림',umbrella:'우산',hourly:'시간별',sun:'일출'}[selection.mode]||'날씨';
   // 읍·면·동 이름이 들어 있으면 동 단위(약 3,500곳)로 먼저 찾고, 아니면 전국 시·군·구 목록(257곳)에서 찾습니다.
   const national=/^(전국|전체|대한민국)$/u.test(query.replace(/\s/gu,'')),dongRows=national?[]:selectDongs(query),collapsed=dongRows.length?collapseDongs(dongRows):null;
   const rows=national?[]:collapsed?(collapsed.place?[collapsed.place]:collapsed.ambiguous):selectDistricts(query);
   const alsoDongs=collapsed?.others?.length?`\n(같은 이름 ${collapsed.others.join('·')}도 있어요. 번호까지 입력하면 그 동 기준이에요)`:'';
   // 시·군·구 목록에도 없으면 null을 돌려줘서, 호출한 쪽이 기존 '지원 지역' 안내를 그대로 보여 줍니다.
   if(!rows.length)return null;
   if(rows.length>1){
    const labels=rows.map(districtLabel);
    return `${query} 지역이 ${labels.length}곳이에요: ${labels.slice(0,4).join(' · ')}${labels.length>4?` 외 ${labels.length-4}곳`:''}\n시·도·구를 함께 입력해주세요. 예: !${word} ${labels[0]}`;
   }
   const loc=rows[0],label=districtLabel(loc),now=this.now(),today=koreaDate(now);
   if(selection.mode==='sun'){
    if(!Number.isFinite(loc.lat)||!Number.isFinite(loc.lon))throw Error('이 지역은 일출·일몰 위치 정보가 없어요.');
    const day=selection.date||selection.start;return sunReply(label,loc.lat,loc.lon,day,day===today?'오늘':day===shiftDate(today,1)?'내일':day.slice(5));
   }
   if(this.weatherSource!=='kma')throw Error('시·군·구 날씨 안내는 기상청 자료로 날씨를 받을 때만 제공해요.');
   const {db,kma}=this.districtService(),row=db.get(loc.id);if(!row)throw Error('지원하지 않는 지역이에요.');
   if(selection.mode==='hourly')return hourlyReply(label,(await kma.hourly(row)).rows,now)||'시간별 예보 자료가 아직 없어요. 잠시 뒤 다시 시도해주세요.';
   if(selection.mode==='umbrella'){
    const rowsHourly=(await kma.hourly(row)).rows;let wet=[];
    try{for(const period of ['thisWeek','nextWeek']){const range=weatherRange(period,now),data=await this.cached('forecast:kma:'+range.today+':'+range.start+':'+range.end+':'+loc.id,600000,()=>this.kmaForecast(range,null,[row],kma));for(const day of data.items.find(item=>item.region===loc.id)?.days||[])if(day.available&&day.date>=today&&(/비|눈|소나기/.test(day.condition)||day.rainChance>=60))wet.push(day);}}catch{wet=null;}
    return umbrellaReply(label,rowsHourly,now,wet);
   }
   const {items}=await kma.current([row]),item=items[0];if(!item)throw Error('현재 기온 자료를 받지 못했어요. 잠시 뒤 다시 시도해주세요.');
   if(selection.mode==='outfit'){
    const range=weatherRange('current',now),day=(await kma.days(range,[row])).get(row.id)?.get(range.today);
    return await this.withNearby(outfitReply(label,{temp:item.temperature,feels:item.feels,min:day?.min,max:day?.max}),loc,db,kma,alsoDongs);
   }
   return await this.withNearby(`${label} 날씨 · ${String(item.time).replace('T',' ')} KST\n${currentLine({...item,region:label},true)}\n출처 기상청${item.observed?' 실황':''} · ${loc.level==='dong'?'동 단위 격자':'시·군·구 대표 좌표'}`,loc,db,kma,alsoDongs);
  }
  // 물어본 지역의 현재 날씨·옷차림 답변 뒤에 "근처" 지점(동네예보 격자가 다른 가까운 곳 2곳)의 기온을 붙입니다.
  // 스푼 채팅 200자를 넘으면 근처 지점 수를 줄이고, 그래도 넘으면 근처 줄은 생략합니다. 근처 조회가 실패해도 본 답변은 그대로 나갑니다.
  async withNearby(main,loc,db,kma,note=''){
   let parts=[];
   try{
    const near=loc.level==='dong'?nearbyCells(loc,{limit:2}):nearbyDistricts(loc,{limit:2}),rows=near.map(entry=>({entry,row:db.get(entry.place.id)})).filter(x=>x.row);
    if(rows.length){
     const {items}=await kma.current(rows.map(x=>x.row)),byId=new Map(items.map(item=>[item.region,item]));
     parts=rows.map(({entry})=>{const item=byId.get(entry.place.id);const label=entry.place.level==='dong'&&entry.place.sigungu!==loc.sigungu?`${entry.place.sigungu} ${entry.place.name}`:entry.place.name;return item?`${label} ${item.temperature}℃ ${item.condition}(${distanceText(entry.km)})`:null;}).filter(Boolean);
    }
   }catch{parts=[];}
   const fit=(text,count)=>parts.length&&count?`${text}\n📍 근처 ${parts.slice(0,count).join(' · ')}`:text;
   const candidates=[fit(main+note,2),fit(main+note,1),fit(main,1),main+note,main];
   return candidates.find(text=>[...text].length<=200)||main;
  }
  // 여행 정보(앱 화면·채팅 공용). 실제 로직은 travel.mjs의 travelInfo입니다.
  async travel(options){return travelInfo(this,options);}
 // 물어본 지역의 기준 좌표: 읍·면·동 → 시·군·구 순서로 한 곳으로 정해질 때만 돌려주고, 시·도 전체처럼 넓거나 모호하면 null입니다.
 placeCenter(region){
  try{
   const dong=collapseDongs(selectDongs(region)).place;if(dong)return dong;
   const rows=selectDistricts(region);return rows.length===1&&!/^(전국|전체|대한민국)$/u.test(String(region).replace(/\s/gu,''))?rows[0]:null;
  }catch{return null;}
 }
 // 네이버 장소의 좌표(WGS84 ×10^7)가 우리나라 범위일 때만 거리를 계산하고, 가까운 순서로 정렬해 거리 문구를 붙입니다.
 rankByDistance(items,center){
  if(!center)return items;
  // "장식 후 정렬(decorate-sort)": 각 장소에 거리(km)와 원래 순서(index)를 붙여 두고, 거리 오름차순으로 정렬합니다. 거리를 모르면(null) Infinity로 보아 맨 뒤로 보내고, 거리가 같으면 원래 순서(네이버 관련도)를 유지합니다. 거리는 소수 둘째 자리까지 반올림합니다.
  const decorated=items.map((item,index)=>{const km=distanceKm(center,item);return {item:km===null?item:{...item,distanceKm:Math.round(km*100)/100,distance:distanceText(km)},km,index};});
  return decorated.sort((a,b)=>(a.km??Infinity)-(b.km??Infinity)||a.index-b.index).map(x=>x.item);
 }
 // 네이버 지역 검색 1번(최대 5곳): 상호·분류·주소·전화·좌표를 정리하고, 네이버 지도 검색 링크(url)와 원래 업체 링크(originalUrl; http/https만)를 붙입니다. 응답 형식이 다르면 예외입니다.
 async placeItems(matchedQuery){
  const {url,headers}=naverSearchRequest({provider:this.provider,clientId:this.clientId,clientSecret:this.clientSecret,query:matchedQuery});
  const data=await this.json(url,headers);
  if(!Array.isArray(data.items))throw Error('장소 검색 응답을 확인하지 못했습니다.');
  return data.items.slice(0,5).filter(item=>item&&typeof item.title==='string').map(item=>{
   const title=cleanText(item.title),address=cleanText(item.roadAddress||item.address);
   return {title,category:cleanText(item.category),address,telephone:phoneOf(item.telephone),...coordsOf(item),
    originalUrl:/^https?:\/\//i.test(String(item.link||''))?String(item.link):'',
    url:'https://map.naver.com/p/search/'+encodeURIComponent(title+' '+address),matchedQuery};
  });
 }

 // !맛집/카페 전국: 한국 날짜(KST)마다 바뀌는 세 지역(diningRegions에서 6칸 간격으로 선택)을 검색해 지역별 한 곳씩 보여 줍니다. 결과는 5분 캐시.
 // 검색 결과의 주소 시·도가 검색한 지역과 다르면(네이버가 엉뚱한 곳을 줄 때) 버립니다. 세 곳 모두 요청에 실패하면 첫 오류를 던지고, 키가 없으면 안내 문구를 돌려줍니다.
 async nationwideDining(kind,{meal,foodType}){
  const guide=`지역 목록: !${kind}추천 전국 1`;
  if(!this.configured)return `전국 ${kind} 추천에는 네이버 검색 키가 필요해요. ${guide}`;
  // 채팅 한 건에 담을 수 있는 세 지역을 한국 날짜가 바뀔 때마다 바꿉니다.
  // day: 한국시간 기준 "1970-01-01부터 며칠째"인 정수(밀리초 → 하루 86400000ms로 나눈 몫, 9시간=32400000ms 보정). 날짜가 바뀌면 값이 1 늘어 아래 지역 선택이 한 칸씩 이동합니다.
  // terms: 검색어 꼬리(맛집이면 식사시간·음식 종류, 마지막에 '맛집/카페'). selections: 전체 지역 목록에서 6칸 간격 세 곳(나머지 연산 %로 목록 끝을 넘으면 처음으로 돌아감).
  const day=Math.floor((this.now()+32400000)/86400000),terms=[kind==='맛집'?meal:'',foodType,kind].filter(Boolean).join(' ');
  const selections=[0,6,12].map(offset=>diningRegions[(day+offset)%diningRegions.length]);
  const rows=await this.cached('nationwide-dining:'+JSON.stringify([day,terms]),300000,async()=>{
   // Promise.allSettled: 세 검색을 동시에 실행하고 일부가 실패해도 모두 끝날 때까지 기다려 각 결과를 {status,value|reason}으로 돌려줍니다.
   const results=await Promise.allSettled(selections.map(async ({name,areas})=>{
    const area=areas[0],items=await this.placeItems(`${name} ${area} ${terms}`);
    // 검색어와 다른 지역의 검색 결과는 채팅 추천에 넣지 않습니다.
    const match=items.find(item=>{
     // 주소의 첫 낱말(예: '광주광역시')을 짧은 시·도 이름('광주')으로 바꿔 검색한 지역(name)과 비교합니다. 변환 표에 없으면 별칭표 → '특별시/광역시' 꼬리 제거 순으로 시도합니다.
     const prefix=item.address.trim().split(/\s+/u)[0];
     const province=PROVINCE_NAME[prefix]||aliases[prefix]||prefix.replace(/(?:특별자치[시도]|특별시|광역시)$/u,'');
     return item.title.trim()&&(province===name||province==='전남광주'&&['전남','광주'].includes(name)&&item.address.includes(area));
    });
    return match?`${name} · ${match.title.trim().slice(0,25)} (${match.address.slice(0,16)})`:'';
   }));
   if(results.every(result=>result.status==='rejected'))throw results[0].reason;
   return results.flatMap(result=>result.status==='fulfilled'&&result.value?[result.value]:[]);
  });
  if(!rows.length)return `오늘 선택된 지역의 ${kind} 검색 결과가 없어요. ${guide}`;
  return [`전국 ${kind} 추천 · 네이버 지역 검색`,...rows,guide].join('\n');
 }
// 넓게 찾기(extended): 네이버 지역 검색은 검색어 1번에 최대 5곳이라, 음식·카페 종류별·근처 지역별 검색어를 최대 PLACE_QUERY_MAX개까지 만들어
// 결과를 합칩니다. (검색 1번에 API 호출이 최대 60번 · 결과는 5분 동안 캐시) 결과는 최대 PLACE_MAX곳까지 돌려줍니다.
 // 한 번의 "넓게 찾기"에서 만드는 검색어 상한(=API 호출 상한) / 돌려주는 장소 상한 / 동시에 실행하는 검색 수.
 static PLACE_QUERY_MAX=60;
 static PLACE_MAX=1000;
 static PLACE_CONCURRENCY=6;
 // 맛집·카페 검색(앱 화면용 상세 결과). 흐름: 입력 검증(지역 60자 이하, 줄바꿈 금지, 종류·식사시간·음식 종류 목록 확인) → 식사시간 기본값(KST 11시 전 아침, 17시 전 점심, 그 외 저녁)
 // → 키가 없으면 네이버 지도 링크만 반환 → 검색어 여러 개 조합(기본 검색어 + 근처 지역, 넓게 찾기(extended)일 때만 대체 검색어·음식/카페 종류별 검색어 추가) → 중복 제거(상호+주소를 정규화해 비교) → 기준 지점이 있으면 가까운 순 정렬.
 // 첫 검색(primary)이 실패하면(키 거부 등) 빈 결과로 숨기지 않고 예외로 알립니다. 나머지 검색 일부가 실패하면 partial:true로 표시합니다.
 async places({region='',kind='맛집',meal='',foodType='',extended=false}={}){
  region=String(region).trim();if(/[\r\n]/.test(region))throw Error('지역을 입력해주세요. 예: 광주 동명동');
  region=diningRegion(region);if(!region||region.length>60)throw Error('지역을 입력해주세요. 예: 광주 동명동');
  if(!['맛집','카페'].includes(kind)||!['','아침','점심','저녁'].includes(meal))throw Error('검색 종류와 식사 시간을 확인해주세요.');
  if(typeof extended!=='boolean')throw Error('확장 검색 설정을 확인해주세요.');
  if(typeof foodType!=='string'||foodType&&!(kind==='카페'?cafeTypes:foodTypes).includes(foodType))throw Error('음식·카페 종류를 확인해주세요.');
  if(kind==='맛집'&&!meal){const hour=new Date(this.now()+32400000).getUTCHours();meal=hour<11?'아침':hour<17?'점심':'저녁';}
  const center=this.placeCenter(region);
  const query=`${region} ${kind==='카페'?[foodType,'카페'].filter(Boolean).join(' '):[meal,'식사',foodType,'맛집'].filter(Boolean).join(' ')}`,searchUrl='https://map.naver.com/p/search/'+encodeURIComponent(query);
  if(!this.configured)return {configured:false,query,searchUrl,items:[],message:'운영 PC에서 네이버 검색 API 키를 설정해주세요. 지도 검색은 바로 이용할 수 있습니다.'};
  return this.cached('places:'+JSON.stringify([this.provider,query,extended]),300000,async()=>{
   // Authenticate the primary search first; a denied key must not look like an empty result.
   const alternatives=kind==='카페'?[`${region} ${foodType||'디저트'} 카페`,`${region} ${foodType||'베이커리'} 카페 추천`]:foodType?[`${region} ${foodType} 전문점`,`${region} ${foodType} 음식점`]:[`${region} 한식 맛집`,`${region} 식당`];
   // 기준 지점이 한 곳으로 정해지면 동네예보 격자가 다른 가까운 동(시·군·구 기준이면 가까운 시·군·구) 2곳도 함께 검색해 근거리 장소까지 보여 줍니다.
   const terms=kind==='카페'?[foodType,'카페'].filter(Boolean).join(' '):[foodType,'맛집'].filter(Boolean).join(' ');
   const nearQueries=center?(center.level==='dong'?nearbyCells(center,{limit:2}).map(x=>`${x.place.sigungu} ${x.place.name.replace(/[0-9]+(?=동$)/u,'')} ${terms}`):nearbyDistricts(center,{limit:2}).map(x=>`${x.place.id.replace(x.place.province,PROVINCE_NAME[x.place.province]||x.place.province)} ${terms}`)):[];
   // 넓게 찾기: 종류별(한식·국밥·…·디저트 / 커피·디저트·…) 검색어를 기준 지역과 근처 지역에 대해 만듭니다.
   const suffix=kind==='카페'?'카페':'맛집',types=(kind==='카페'?cafeTypes:foodTypes).filter(type=>type!==foodType);
   const nearAreas=nearQueries.map(near=>near.slice(0,near.length-terms.length).trim()).filter(Boolean);
   const wide=extended&&!foodType?[region,...nearAreas].flatMap(area=>types.map(type=>`${area} ${type} ${suffix}`)):[];
   const queries=[...new Set([query,...(extended?alternatives:[]),...nearQueries,...wide])].slice(0,Lifestyle.PLACE_QUERY_MAX);
   // primary(기본 검색)는 먼저 단독으로 실행해 키 오류 등을 즉시 예외로 알리고, 나머지(extra)는 동시에 PLACE_CONCURRENCY(6)개씩만 실행합니다(외부 API에 요청이 몰리지 않게). 실패한 검색은 건너뛰고 partial 표시만 남깁니다.
   const primary=await this.placeItems(query),extra=await settleLimited(queries.slice(1),Lifestyle.PLACE_CONCURRENCY,query=>this.placeItems(query));
   // 중복 제거: 상호+주소를 NFKC 정규화·공백 제거·소문자화한 키로 만들어 Set(중복 없는 집합)에 넣어 이미 본 장소를 건너뜁니다. 같은 가게가 여러 검색어에서 반복해 나오기 때문입니다.
   const items=[],seen=new Set();for(const item of [...primary,...extra.flatMap(result=>result.status==='fulfilled'?result.value:[])]){const key=(item.title+'|'+item.address).normalize('NFKC').replace(/\s/gu,'').toLocaleLowerCase('ko');if(item.title.trim()&&!seen.has(key)){seen.add(key);items.push(item);}}
   const ranked=this.rankByDistance(items,center).slice(0,Lifestyle.PLACE_MAX);
   return {configured:true,source:'네이버 지역 검색',query,searchUrl,queries,expanded:extended,fetchedAt:new Date(this.now()).toISOString(),items:ranked,center:center?{label:center.level==='dong'?placeLabel(center):districtLabel(center),lat:center.lat,lon:center.lon}:null,nearby:nearQueries.length>0,partial:extra.some(result=>result.status==='rejected'),note:extended?`검색어 ${queries.length}개(음식 종류·근처 지역별)의 결과를 합쳐 중복을 제외했습니다. 최대 ${Lifestyle.PLACE_MAX}곳이며 통합 인기 순위가 아닙니다.`+' 영업시간·가격은 방문 전 확인하세요. 영업시간·전화번호는 각 장소의 지도 보기에서 확인할 수 있습니다.':'네이버 검색 관련도 순입니다. 영업시간·가격은 방문 전 확인하세요. 영업시간·전화번호는 각 장소의 지도 보기에서 확인할 수 있습니다.'};
  });
 }
 // 현재 날씨를 여러 지역에 대해 한 줄로 비교합니다.
 async compareRegions(ids){
  // 지역마다 현재 날씨를 동시에 가져옵니다(캐시 덕분에 같은 데이터를 중복 호출하지 않음). 한 곳이라도 요청 자체가 실패하면 Promise.all이 예외를 던져 전체가 실패합니다.
  const pages=await Promise.all(ids.map(id=>this.weather({region:id}))),items=ids.map((id,i)=>pages[i].items.find(item=>item.region===id)).filter(Boolean);
  if(!items.length)throw Error('날씨 정보를 가져오지 못했어요.');
  const sources=orderSources(pages.map(page=>page.source).flatMap(source=>String(source).split('+')));
  return `${ids.join('·')} 날씨 · ${items[0].time.replace('T',' ')} KST\n${items.map(item=>currentLine(item,false)).join(' · ')}\n출처 ${sources.join('+')}${pages.every(page=>page.observed)?' 실황':''} · 대표 지점`;
 }
 // 브리핑용 한 줄 기상특보: 발효 중인 특보가 있을 때만 문구, 없거나 키·승인이 없거나 실패하면 null.
 // 브리핑 한 줄 특보/미세먼지는 시·도를 찾지 못하거나(sidoOf가 null) 키가 없을 때, 또는 호출이 실패할 때 모두 null이라 브리핑이 조용히 그 줄만 빼고 나갑니다.
 async alertLine(name){const province=sidoOf(name);if(!this.warn||!province)return null;try{return alertShort(name,await this.warn.status(),name===province?null:name);}catch{return null;}}
 // 브리핑용 한 줄 미세먼지(키·승인이 없거나 실패하면 null).
 async dustLine(name){const sido=sidoOf(name);if(!this.air||!sido)return null;try{return dustShort(await this.air.realtime(sido));}catch{return null;}}
 // 어제의 최저·최고: 서버가 저장해 둔 기록을 먼저 쓰고, 없으면 전국 17곳은 Open-Meteo 과거 모델 자료를 씁니다.
 // 어제 최저·최고 → {min,max,source} 또는 null. 서버가 저장해 둔 기록(저장된 예보값)이 있으면 그것을, 없고 전국 17곳(national)이며 allowModel이면 Open-Meteo 과거 모델 값을 씁니다.
 async yesterdayDay(loc,today,allowModel=true){
  const date=shiftDate(today,-1),stored=this.weatherDb.storedDays(loc.id,[date])[0];
  if(stored)return {min:stored.min,max:stored.max,source:'저장된 예보값'};
  if(!allowModel||!loc.national)return null; // 브리핑은 같은 기상청 자료끼리만 비교합니다
  try{const model=await this.openMeteoForecast({period:'yesterday',label:'어제',today,start:date,end:date,dates:[date]}),day=model.items.find(item=>item.region===loc.id)?.days[0];return day?.available?{min:day.min,max:day.max,source:'모델 자료'}:null;}catch{return null;}
 }
 // 날씨 부가 기능(일출·시간별·우산·옷차림·브리핑·어제). 지역을 쓰지 않으면 기본 지역(WEATHER_DEFAULT_REGION, 없으면 서울)이며, 일출·일몰은 계산식이라 어느 날씨 출처에서나 됩니다.
 // selection.mode별 처리: sun(일출·일몰, 계산식) · dust(미세먼지; 내일이면 예보통보) · alert(특보) · hourly/umbrella/outfit/briefing/yesterday(기상청 모드 전용).
 // 브리핑은 현재·오늘·시간별·어제·미세먼지·특보를 병렬(Promise.allSettled)로 모아 일부 실패해도 가능한 항목만으로 만듭니다. 서비스키·승인 문제는 사용자용 안내 문구로 바꿉니다.
 async weatherExtra(selection,regionName){
  const name=regionName||this.resolveRegion(this.defaultRegion)||'서울',now=this.now(),today=koreaDate(now);
  if(selection.mode==='sun'){
   const base=this.weatherDb?.get(name)||(()=>{const row=regions.find(r=>r[0]===name);return row&&{id:row[0],lat:row[1],lon:row[2]};})();
   if(!base||!Number.isFinite(base.lat)||!Number.isFinite(base.lon))throw Error('이 지역은 일출·일몰 위치 정보가 없어요.');
   const day=selection.date||selection.start;return sunReply(base.id,base.lat,base.lon,day,day===today?'오늘':day===shiftDate(today,1)?'내일':day.slice(5));
  }
  if(selection.mode==='dust'){
   const sido=sidoOf(name);if(!sido)throw Error('미세먼지는 시·도 기준으로 안내해요. 이 지역의 시·도를 찾지 못했어요.');
   if(!this.air)throw Error('미세먼지 안내에는 서비스키(KMA_SERVICE_KEY)와 에어코리아 활용신청이 필요해요.');
   try{return selection.period==='tomorrow'?dustForecastReply(name,'내일',await this.air.forecast(name,selection.start,today)):dustReply(name===sido?name:`${name}(${sido})`,await this.air.realtime(sido));}
   catch(error){throw Error(/HTTP 40[13]|NOT_REGISTERED|ACCESS_DENIED|거절/.test(error.message)?'에어코리아 사용 승인이 아직 안 된 것 같아요(공공데이터포털 활용신청이 필요해요).':error.message);}
  }
  if(selection.mode==='alert'){
   const province=sidoOf(name);if(!province)throw Error('이 지역의 특보 구역을 찾지 못했어요.');
   if(!this.warn)throw Error('기상특보 안내에는 서비스키(KMA_SERVICE_KEY)와 기상특보 활용신청이 필요해요.');
   try{return warningReply(name,name,await this.warn.status(),name===province?null:name);}
   catch(error){throw Error(/HTTP 40[13]|NOT_REGISTERED|ACCESS_DENIED|거절/.test(error.message)?'기상특보 사용 승인이 아직 안 된 것 같아요(공공데이터포털 활용신청이 필요해요).':error.message);}
  }
  if(this.weatherSource!=='kma')throw Error('시간별·우산·옷차림 안내는 기상청 자료로 날씨를 받을 때만 제공해요.');
  const loc=this.weatherDb.get(name);if(!loc)throw Error('지원하지 않는 지역이에요.');
  if(selection.mode==='hourly')return hourlyReply(loc.id,(await this.kma.hourly(loc)).rows,now)||'시간별 예보 자료가 아직 없어요. 잠시 뒤 다시 시도해주세요.';
  if(selection.mode==='umbrella'){
   const rows=(await this.kma.hourly(loc)).rows;let wet=[];
   try{for(const period of ['thisWeek','nextWeek']){const range=weatherRange(period,now),data=await this.cached('forecast:kma:'+range.today+':'+range.start+':'+range.end+':'+loc.id,600000,()=>this.kmaForecast(range,loc.id));for(const day of data.items.find(item=>item.region===loc.id)?.days||[])if(day.available&&day.date>=today&&(/비|눈|소나기/.test(day.condition)||day.rainChance>=60))wet.push(day);}}catch{wet=null;}
   return umbrellaReply(loc.id,rows,now,wet);
  }
  if(selection.mode==='briefing'){
   const range=weatherRange('current',now),[current,days,hourly,past,dust,alert]=await Promise.allSettled([this.kma.current([loc]),this.kma.days(range,[loc]),this.kma.hourly(loc),this.yesterdayDay(loc,today,false),this.dustLine(loc.id),this.alertLine(loc.id)]);
   const item=current.status==='fulfilled'?current.value.items[0]:null,day=days.status==='fulfilled'?days.value.get(loc.id)?.get(range.today):null,rows=hourly.status==='fulfilled'?hourly.value.rows:[];
   if(!item&&!day&&!rows.length)throw Error('날씨 자료를 받지 못했어요. 잠시 뒤 다시 시도해주세요.');
   return briefingReply(loc.id,{now,item,day,rows,lat:loc.lat,lon:loc.lon,yesterday:past.status==='fulfilled'?past.value:null,dust:dust.status==='fulfilled'?dust.value:null,alert:alert.status==='fulfilled'?alert.value:null});
  }
  if(selection.mode==='yesterday'){const range=weatherRange('current',now);return yesterdayReply(loc.id,{yesterday:await this.yesterdayDay(loc,today),today:(await this.kma.days(range,[loc])).get(loc.id)?.get(range.today)||null});}
  const {items}=await this.kma.current([loc]),item=items[0];if(!item)throw Error('현재 기온 자료를 받지 못했어요. 잠시 뒤 다시 시도해주세요.');
  const range=weatherRange('current',now),day=(await this.kma.days(range,[loc])).get(loc.id)?.get(range.today);
  return outfitReply(loc.id,{temp:item.temperature,feels:item.feels,min:day?.min,max:day?.max});
 }
 // 명령어 없는 자유 대화. 방송 채팅에 오류 문구가 흘러가지 않도록 예외 대신 결과 객체로 돌려줍니다(text가 null이면 답하지 않음).
 // 명령어 없는 자유 대화. 반환 {text}(답할 문장), {text:null,reason}: unconfigured(AI 키 없음)·skipped(AI가 끼어들지 않기로 함)·error(실패, message 포함).
 async converse(text,context){
  // 호출 전 검사: AI 연결이 없거나 키가 없으면 비용·오류 없이 "답하지 않음"으로 끝냅니다. natural:true는 AIChat에 "자유 대화 모드(짧은 간격·짧은 대기·짧은 기록)"로 처리하라고 알리는 표시입니다.
  if(!this.ai?.configured)return {text:null,reason:'unconfigured'};
  try{const answer=await this.ai.answer(text,{...context,natural:true});return answer?{text:answer}:{text:null,reason:'skipped'};}
  catch(error){return {text:null,reason:'error',message:error.message};}
 }
 // 채팅 답변의 진입점. 요청 종류별로 나뉩니다: 여행류 → travelAnswer / greeting → AI 또는 규칙 기반 말동무 / 날씨·전국날씨 → 아래 날씨 분기 / 맛집·카페 → 장소 검색.
 // 오류는 context.strict면 그대로 던지고, 아니면 오류 메시지 문자열을 돌려줘 채팅에 안내가 나가게 합니다.
 async answer(request,context){try{
  // greeting: "초기화"면 AI 대화 기록 삭제, AI가 설정되어 있으면 AI 답변, 아니면 smallTalk 규칙 문구(없으면 fallbackChat). 시각은 KST 시(UTC+9)로 넘깁니다.
  const {kind,arg}=request;if(travelKinds.has(kind))return await travelAnswer(this,request);if(kind==='greeting'){if(arg==='초기화'&&this.ai&&context){this.ai.reset(context);return 'AI 대화 기록을 초기화했어요 ♡';}if(this.ai?.configured&&context)return await this.ai.answer(arg,context);return smallTalk(arg,{name:context?.nickname,botName:context?.botName,hour:new Date(this.now()+32400000).getUTCHours(),int:context?.int})||fallbackChat;}
  if(kind==='전국날씨'||kind==='날씨'){
   // 날씨 분기: parseWeatherQuery로 기간·지역·부가 기능을 읽은 뒤 ① 도움말 ② 시·군·구 주간 예보 ③ 여러 지역 비교 ④ 전국 단위 부가 안내 ⑤ 지역 해석(시·도 → 실패 시 시·군·구·동) ⑥ 부가 기능 ⑦ 기간 예보 ⑧ 현재 날씨 순서로 처리합니다.
   // selection: 입력 문장을 해석한 결과 {period(기간), region(지역 문자열), mode(부가 기능), page, date/start...}. 이후 분기는 이 값을 기준으로 합니다.
   const selection=parseWeatherQuery(arg,this.now());let region=selection.region;
   if(selection.mode==='help')return weatherHelp;
   // 이번주·다음주 예보이면서 시·도 대표 지점이 아닌 시·군·구가 한 곳으로 정해질 때(또는 !전국날씨)는 한 번에 한 지역·이틀씩 페이지로 안내합니다(257곳 전체를 한꺼번에 조회하지 않음).
   if(!selection.mode&&['thisWeek','nextWeek'].includes(selection.period)&&(kind==='전국날씨'||selectDistricts(region).length===1&&!this.resolveRegion(region))){
    const locations=selectDistricts(region);if(!locations.length)return '지역을 찾지 못했어요. 예: !전국날씨 이번주 서울 / !날씨 서울 강남구 다음주';
    const plan=districtChatPage(selection,locations),data=await this.districtForecast(selection.period,{region:plan.location.id,pageSize:1});
    return districtForecastReply(data,selection,plan);
   }
   // 현재 날씨는 지역을 여러 개(최대 6) 적어 한 번에 비교할 수 있습니다: !날씨 서울 부산 제주
   const names=region?region.split(' ').filter(Boolean):[];
   if(!selection.mode&&selection.period==='current'&&names.length>1&&names.length<=6){const resolved=names.map(name=>this.resolveRegion(name));if(resolved.every(Boolean))return await this.compareRegions([...new Set(resolved)]);}
   // '전국'·'전체'·'대한민국' 같은 말은 지역 이름에서 빠지므로 지역이 비어 서울로 답하게 됩니다. 이를 알아보고, 옷차림은 전국 요약을 보여 주며
    // 나머지 부가 기능(우산·시간별 등)은 서울 값을 전국인 것처럼 보여 주지 않고 지역을 함께 입력하게 안내합니다.
    if(selection.mode&&selection.mode!=='help'&&!region&&/전국|전체|대한민국|우리나라|한국|지역별/u.test(String(arg))){
     if(selection.mode==='outfit'&&this.weatherSource==='kma'){
      const national=await this.weather({});
      return nationalOutfitReply(national.items)||'전국 날씨 자료를 받지 못했어요. 잠시 뒤 다시 시도해주세요.';
     }
     if(selection.mode!=='outfit'&&selection.mode!=='sun')return '전국 단위는 !옷차림 전국 · !전국날씨 로 볼 수 있어요. 이 안내는 지역을 함께 입력해주세요. 예: !우산 부산 · !시간별 서울 강남구';
    }
    if(region){
     const typed=region,resolved=this.resolveRegion(typed);
     // 시·도 대표 지점·주요 시로 찾지 못하면 전국 시·군·구 목록에서 찾습니다. (옷차림·우산·시간별·일출·현재 날씨)
     if(resolved)region=resolved;
     else{
      // 일출·일몰은 계산식이라 어느 날씨 출처에서나 되고, 나머지는 기상청 모드에서만 됩니다.
      const canTry=selection.mode==='sun'||(this.weatherSource==='kma'&&(!selection.mode||['outfit','umbrella','hourly'].includes(selection.mode)));
      const district=canTry?await this.districtExtra(selection,typed):null;
      if(district!==null)return district;
      return '지원 지역: '+this.regionListText()+' (시·도 대표 지점)';
     }
    }
   if(selection.mode)return await this.weatherExtra(selection,region);
   if(selection.period!=='current'){
    const forecast=await this.forecast(selection.period,region),data=region?{...forecast,items:forecast.items.filter(x=>x.region===region)}:forecast;
    return forecastReply(data,{...selection,region});
   }
   // 현재 날씨 채팅 답변. 지역이 없으면 전국 17곳을 6곳씩 3쪽으로 나눠 보여 줍니다(1~3쪽, 그 밖은 안내 문구).
   const data=await this.weather({region});let items=region?data.items.filter(x=>x.region===region):data.items,heading=region?selection.region+' 날씨':'전국 날씨';
   if(!region){if(selection.page>3)return '전국 날씨: !전국날씨 1 / 2 / 3';items=items.slice((selection.page-1)*6,selection.page*6);heading+=` ${selection.page}/3`;}
   return `${heading} · ${items[0].time.replace('T',' ')} KST\n${items.map(x=>currentLine(x,!!region)).join(' · ')}\n출처 ${data.source}${data.observed?' 실황':''} · 대표 지점`;
  }

  // 맛집·카페: 도움말·지역 목록 → 지역을 안 썼으면 되묻기 → '전국'이면 오늘의 전국 추천 → 일반 검색(places). 결과는 상위 2곳만 채팅 한 건(200자 이내)에 맞춰 보여 주고 지도 링크를 붙입니다.
  const guide=diningGuide(arg,kind);if(guide)return guide;
  const query=diningQuery(arg,kind);if(!query.region)return diningPrompt(kind);
  if(query.region==='전국')return await this.nationwideDining(kind,query);
  let result;try{result=await this.places({...query,kind});}catch(error){if(context?.strict)throw error;return '장소 검색을 완료하지 못했어요. '+error.message+'\n!'+kind+' '+query.region+' 으로 다시 시도해주세요.';}
  if(!result.configured)return result.searchUrl.length<=160?'네이버 검색 키 설정이 필요해요. 지도에서 직접 찾아보세요.\n'+result.searchUrl:'네이버 검색 키 설정이 필요해요. 앱의 날씨·맛집 메뉴에서 지도 검색을 열어주세요. 검색어: '+result.query;
  if(!result.items.length)return '검색 결과가 없어요. 지역명을 조금 더 자세히 입력해주세요.';
  // 200자 제한 처리: 제목 22자·주소 28자로 줄인 상위 2곳을 한 줄로 만들고, 앞(prefix)과 뒤(tail) 길이를 뺀 나머지 자리만큼만 본문을 자른 뒤 합칩니다. 링크(tail)가 잘리지 않도록 링크 자리는 먼저 확보합니다.
  const names=result.items.slice(0,2).map((x,i)=>`${i+1}. ${x.title.slice(0,22)}${x.distance?`(${x.distance})`:''} · ${x.address.slice(0,28)}${x.telephone?' ☎'+x.telephone:''}`).join(' / '),prefix='네이버 지역 검색 · '+result.query+'\n',tail='\n'+(result.searchUrl.length<=100?result.searchUrl:'지도·더 많은 결과: 앱의 날씨·맛집 메뉴');
  return prefix+names.slice(0,Math.max(0,200-prefix.length-tail.length))+tail;

 }catch(e){if(context?.strict)throw e;return e.message;}}
}
