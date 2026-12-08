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
export const regions=[['서울',37.5665,126.978],['부산',35.1796,129.0756],['대구',35.8714,128.6014],['인천',37.4563,126.7052],['광주',35.1595,126.8526],['대전',36.3504,127.3845],['울산',35.5384,129.3114],['세종',36.48,127.289],['경기',37.2636,127.0286],['강원',37.8813,127.73],['충북',36.6424,127.489],['충남',36.6588,126.6728],['전북',35.8242,127.148],['전남',34.8161,126.4629],['경북',36.5684,128.7294],['경남',35.2285,128.6811],['제주',33.4996,126.5312]];
const aliases={수원:'경기',춘천:'강원',청주:'충북',홍성:'충남',전주:'전북',무안:'전남',안동:'경북',창원:'경남',경기도:'경기',강원도:'강원',충청북도:'충북',충청남도:'충남',전라북도:'전북',전라남도:'전남',경상북도:'경북',경상남도:'경남',제주도:'제주'};
// 여러 출처가 섞여도 기상청을 항상 먼저 표시합니다.
const orderSources=list=>[...new Set(list)].sort((a,b)=>(a===KMA_LABEL?0:1)-(b===KMA_LABEL?0:1));
export function weatherName(code){return code===0?'맑음':[1,2].includes(code)?'구름 조금':code===3?'흐림':[45,48].includes(code)?'안개':[51,53,55,56,57].includes(code)?'이슬비':[61,63,65,66,67,80,81,82].includes(code)?'비':[71,73,75,77,85,86].includes(code)?'눈':[95,96,99].includes(code)?'뇌우':'확인 중';}
// 네이버 지역 검색의 mapx·mapy(WGS84 경도·위도 ×10^7)를 우리나라 범위일 때만 좌표로 바꿉니다.
export function coordsOf(item){const lon=Number(item?.mapx)/1e7,lat=Number(item?.mapy)/1e7;return Number.isFinite(lat)&&Number.isFinite(lon)&&lat>=33&&lat<=39.5&&lon>=124&&lon<=132.5?{lat,lon}:{};}
const PROVINCE_NAME={'서울특별시':'서울','부산광역시':'부산','대구광역시':'대구','인천광역시':'인천','대전광역시':'대전','울산광역시':'울산','세종특별자치시':'세종','경기도':'경기','강원특별자치도':'강원','충청북도':'충북','충청남도':'충남','전북특별자치도':'전북','경상북도':'경북','경상남도':'경남','제주특별자치도':'제주','전남광주통합특별시':'전남광주'};
// 네이버가 전화번호를 주는 경우에만 표시하고, 숫자·하이픈·괄호·공백·+ 모양이 아니면 버립니다(링크·스크립트 방지).
export function phoneOf(value){const text=cleanText(value).trim();return /^\+?[0-9][0-9\-() ]{6,17}$/.test(text)?text:'';}
export function cleanText(value){return String(value??'').replace(/<[^>]*>/g,'').replace(/&(amp|lt|gt|quot|#39);/g,(_,e)=>({amp:'&',lt:'<',gt:'>',quot:'"','#39':"'"}[e])).slice(0,300);}
export function assistantRequest(message){
 message=normalizeCommand(message);
 const dining=diningRequest(message);if(dining)return dining;
 const travel=travelRequest(message);if(travel)return travel;
 const weather=weatherRequest(message);if(weather)return weather;
 const body=String(message).trim().replace(/^!\s*/,'');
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
async function settleLimited(list,limit,run){
 const results=new Array(list.length);let next=0;
 const worker=async()=>{while(next<list.length){const i=next++;try{results[i]={status:'fulfilled',value:await run(list[i])};}catch(reason){results[i]={status:'rejected',reason};}}};
 await Promise.all(Array.from({length:Math.min(limit,list.length)},worker));
 return results;
}
export class Lifestyle {
 constructor({clientId='',clientSecret='',provider='hub',weatherProxyURL='',weatherProxyKey='',weatherSource='openmeteo',weatherDb=null,kmaKey='',kmaBase='',kmaKeyParam='',defaultRegion='',log=()=>{},fetcher=fetch,now=Date.now}={}){
  Object.assign(this,{clientId,clientSecret,provider,weatherProxyURL,weatherProxyKey,defaultRegion,fetcher,now,log});this.cache=new Map();this.pending=new Map();this.weatherRetryAt=new Map();
  // weatherSource: 'kma'(기상청 동네예보·중기예보, 운영 기본값) 또는 'openmeteo'(Open-Meteo 모델 자료). 기상청이 실패하거나 범위를 벗어난 날짜는 Open-Meteo로 보충합니다.
  if(!['kma','openmeteo'].includes(weatherSource))throw Error('WEATHER_SOURCE는 kma 또는 openmeteo여야 합니다.');
  this.weatherSource=weatherSource;
  this.air=String(kmaKey||'').trim()?new AirKorea({fetcher:(...args)=>this.fetcher(...args),now:()=>this.now(),key:kmaKey}):null; // 미세먼지(에어코리아)·기상특보는 같은 공공데이터포털 서비스키를 씁니다
  this.warn=String(kmaKey||'').trim()?new KmaWarnings({fetcher:(...args)=>this.fetcher(...args),now:()=>this.now(),key:kmaKey}):null;
  if(weatherSource==='kma'){this.weatherDb=weatherDb||new WeatherDb(new DatabaseSync(':memory:'));this.kma=new KmaWeather({db:this.weatherDb,fetcher:(...args)=>this.fetcher(...args),now:()=>this.now(),log:message=>this.log(message),key:kmaKey,...(kmaBase?{base:kmaBase}:{}),...(kmaKeyParam?{keyParam:kmaKeyParam}:{})});}
 }
 regionNames(){return this.weatherDb?this.weatherDb.names():regions.map(r=>r[0]);}
 // 안내 문구용 지역 목록: 스푼 채팅 200자를 넘지 않도록 앞에서부터 담고 나머지는 "외 N곳"으로 줄입니다.
 regionListText(){const names=this.regionNames();let text='',count=0;for(const name of names){const next=text?text+' · '+name:name;if(next.length>140)break;text=next;count++;}return text+(count<names.length?` 외 ${names.length-count}곳`:'');}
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
 get configured(){return !!(this.clientId&&this.clientSecret);}
 async cached(key,ttl,fn){const old=this.cache.get(key);if(old&&old.until>this.now())return old.value;if(this.pending.has(key))return this.pending.get(key);const task=fn().then(value=>{if(this.cache.size>=200)this.cache.delete(this.cache.keys().next().value);this.cache.set(key,{value,until:this.now()+ttl});return value;}).finally(()=>this.pending.delete(key));this.pending.set(key,task);return task;}
 async json(url,headers={}){
  for(let attempt=0;attempt<2;attempt++){
   let res;try{res=await this.fetcher(url,{headers,signal:AbortSignal.timeout(6000)});}catch{if(!attempt)continue;throw Error('검색 서버에 연결하지 못했습니다. 잠시 후 다시 시도해주세요.');}
   if(res.ok){try{return await res.json();}catch{if(!attempt)continue;throw Error('검색 응답 형식을 확인하지 못했습니다.');}}
   if(res.status>=500&&!attempt)continue;
   throw Error(res.status===401||res.status===403?'검색 API 인증·사용 권한을 확인해주세요.':res.status===429?'검색 API 호출 한도를 확인하거나 잠시 후 다시 시도해주세요.':'검색 서비스가 응답하지 않습니다. 잠시 후 다시 시도해주세요.');
  }
 }

 async weatherJSON(url,period,count=regions.length,allowProxy=true){
  const reserve=new URL(url);
  reserve.hostname='historical-forecast-api.open-meteo.com';
  const providers=[{id:'direct',url,timeout:4000},{id:'archive',url:reserve,timeout:7000}];
  if(allowProxy&&this.weatherProxyURL&&this.weatherProxyKey){
   const timestamp=Date.now(),body=JSON.stringify({period}),signature=createHmac('sha256',this.weatherProxyKey).update(timestamp+'\n'+body).digest('hex');
   providers.unshift({id:'proxy',url:this.weatherProxyURL,timeout:5000,options:{method:'POST',headers:{'Content-Type':'application/json','x-radiomate-time':String(timestamp),'x-radiomate-signature':signature},body}});
  }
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

 async weather(options={}){
  if(options.period&&options.period!=='current')return this.forecast(options.period,options.region);
  if(this.weatherSource==='kma'){const only=this.onlyRegion(options.region);return this.cached('weather:kma:'+koreaDate(this.now())+':'+(only||''),600000,()=>this.kmaCurrent(only));}
  return this.openMeteoCurrent();
 }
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
 async openMeteoCurrent(){return this.cached('weather:'+koreaDate(this.now()),600000,async()=>{
  const url=new URL('https://api.open-meteo.com/v1/forecast');url.search=new URLSearchParams({latitude:regions.map(r=>r[1]).join(','),longitude:regions.map(r=>r[2]).join(','),current:'temperature_2m,weather_code',timezone:'Asia/Seoul',forecast_days:'1'});
  const result=await this.weatherJSON(url,'current');if(!Array.isArray(result)||result.length!==regions.length)throw Error('날씨 응답을 확인하지 못했습니다.');
  return {source:'Open-Meteo',updatedAt:this.now(),note:'17개 시·도 대표 지점의 모델 기반 현재 날씨입니다.',items:result.map((r,i)=>{if(!Number.isFinite(r.current?.temperature_2m)||!Number.isInteger(r.current?.weather_code))throw Error('날씨 응답에 누락된 값이 있습니다.');return {region:regions[i][0],temperature:r.current.temperature_2m,condition:weatherName(r.current.weather_code),time:r.current.time};})};
 });}
 async forecast(period,region=null){
  const range=weatherRange(period,this.now());if(period==='current')return this.weather({region});
  if(this.weatherSource==='kma'){const only=this.onlyRegion(region);return this.cached('forecast:kma:'+range.today+':'+range.start+':'+range.end+':'+(only||''),600000,()=>this.kmaForecast(range,only));}
  return this.openMeteoForecast(range);
 }
 // 기상청(동네예보 → 중기예보 → 저장해 둔 지난 예보값)을 우선 쓰고, 비어 있는 날짜만 Open-Meteo로 보충하며 날짜마다 출처를 남깁니다.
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
 districtLocations(){return {source:districtCatalog.sourcePage,updatedAt:districtCatalog.retrievedAt,total:districtCatalog.locations.length,provinces:[...new Set(districtCatalog.locations.map(loc=>loc.province))],locations:districtCatalog.locations.map(loc=>({id:loc.id,province:loc.province,name:loc.name,label:districtLabel(loc)}))};}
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
  const decorated=items.map((item,index)=>{const km=distanceKm(center,item);return {item:km===null?item:{...item,distanceKm:Math.round(km*100)/100,distance:distanceText(km)},km,index};});
  return decorated.sort((a,b)=>(a.km??Infinity)-(b.km??Infinity)||a.index-b.index).map(x=>x.item);
 }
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

 async nationwideDining(kind,{meal,foodType}){
  const guide=`지역 목록: !${kind}추천 전국 1`;
  if(!this.configured)return `전국 ${kind} 추천에는 네이버 검색 키가 필요해요. ${guide}`;
  // 채팅 한 건에 담을 수 있는 세 지역을 한국 날짜가 바뀔 때마다 바꿉니다.
  const day=Math.floor((this.now()+32400000)/86400000),terms=[kind==='맛집'?meal:'',foodType,kind].filter(Boolean).join(' ');
  const selections=[0,6,12].map(offset=>diningRegions[(day+offset)%diningRegions.length]);
  const rows=await this.cached('nationwide-dining:'+JSON.stringify([day,terms]),300000,async()=>{
   const results=await Promise.allSettled(selections.map(async ({name,areas})=>{
    const area=areas[0],items=await this.placeItems(`${name} ${area} ${terms}`);
    // 검색어와 다른 지역의 검색 결과는 채팅 추천에 넣지 않습니다.
    const match=items.find(item=>{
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
 static PLACE_QUERY_MAX=60;
 static PLACE_MAX=1000;
 static PLACE_CONCURRENCY=6;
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
   const primary=await this.placeItems(query),extra=await settleLimited(queries.slice(1),Lifestyle.PLACE_CONCURRENCY,query=>this.placeItems(query));
   const items=[],seen=new Set();for(const item of [...primary,...extra.flatMap(result=>result.status==='fulfilled'?result.value:[])]){const key=(item.title+'|'+item.address).normalize('NFKC').replace(/\s/gu,'').toLocaleLowerCase('ko');if(item.title.trim()&&!seen.has(key)){seen.add(key);items.push(item);}}
   const ranked=this.rankByDistance(items,center).slice(0,Lifestyle.PLACE_MAX);
   return {configured:true,source:'네이버 지역 검색',query,searchUrl,queries,expanded:extended,fetchedAt:new Date(this.now()).toISOString(),items:ranked,center:center?{label:center.level==='dong'?placeLabel(center):districtLabel(center),lat:center.lat,lon:center.lon}:null,nearby:nearQueries.length>0,partial:extra.some(result=>result.status==='rejected'),note:extended?`검색어 ${queries.length}개(음식 종류·근처 지역별)의 결과를 합쳐 중복을 제외했습니다. 최대 ${Lifestyle.PLACE_MAX}곳이며 통합 인기 순위가 아닙니다.`+' 영업시간·가격은 방문 전 확인하세요. 영업시간·전화번호는 각 장소의 지도 보기에서 확인할 수 있습니다.':'네이버 검색 관련도 순입니다. 영업시간·가격은 방문 전 확인하세요. 영업시간·전화번호는 각 장소의 지도 보기에서 확인할 수 있습니다.'};
  });
 }
 // 현재 날씨를 여러 지역에 대해 한 줄로 비교합니다.
 async compareRegions(ids){
  const pages=await Promise.all(ids.map(id=>this.weather({region:id}))),items=ids.map((id,i)=>pages[i].items.find(item=>item.region===id)).filter(Boolean);
  if(!items.length)throw Error('날씨 정보를 가져오지 못했어요.');
  const sources=orderSources(pages.map(page=>page.source).flatMap(source=>String(source).split('+')));
  return `${ids.join('·')} 날씨 · ${items[0].time.replace('T',' ')} KST\n${items.map(item=>currentLine(item,false)).join(' · ')}\n출처 ${sources.join('+')}${pages.every(page=>page.observed)?' 실황':''} · 대표 지점`;
 }
 // 브리핑용 한 줄 기상특보: 발효 중인 특보가 있을 때만 문구, 없거나 키·승인이 없거나 실패하면 null.
 async alertLine(name){const province=sidoOf(name);if(!this.warn||!province)return null;try{return alertShort(name,await this.warn.status(),name===province?null:name);}catch{return null;}}
 // 브리핑용 한 줄 미세먼지(키·승인이 없거나 실패하면 null).
 async dustLine(name){const sido=sidoOf(name);if(!this.air||!sido)return null;try{return dustShort(await this.air.realtime(sido));}catch{return null;}}
 // 어제의 최저·최고: 서버가 저장해 둔 기록을 먼저 쓰고, 없으면 전국 17곳은 Open-Meteo 과거 모델 자료를 씁니다.
 async yesterdayDay(loc,today,allowModel=true){
  const date=shiftDate(today,-1),stored=this.weatherDb.storedDays(loc.id,[date])[0];
  if(stored)return {min:stored.min,max:stored.max,source:'저장된 예보값'};
  if(!allowModel||!loc.national)return null; // 브리핑은 같은 기상청 자료끼리만 비교합니다
  try{const model=await this.openMeteoForecast({period:'yesterday',label:'어제',today,start:date,end:date,dates:[date]}),day=model.items.find(item=>item.region===loc.id)?.days[0];return day?.available?{min:day.min,max:day.max,source:'모델 자료'}:null;}catch{return null;}
 }
 // 날씨 부가 기능(일출·시간별·우산·옷차림·브리핑·어제). 지역을 쓰지 않으면 기본 지역(WEATHER_DEFAULT_REGION, 없으면 서울)이며, 일출·일몰은 계산식이라 어느 날씨 출처에서나 됩니다.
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
 async converse(text,context){
  if(!this.ai?.configured)return {text:null,reason:'unconfigured'};
  try{const answer=await this.ai.answer(text,{...context,natural:true});return answer?{text:answer}:{text:null,reason:'skipped'};}
  catch(error){return {text:null,reason:'error',message:error.message};}
 }
 async answer(request,context){try{
  const {kind,arg}=request;if(travelKinds.has(kind))return await travelAnswer(this,request);if(kind==='greeting'){if(arg==='초기화'&&this.ai&&context){this.ai.reset(context);return 'AI 대화 기록을 초기화했어요 ♡';}if(this.ai?.configured&&context)return await this.ai.answer(arg,context);return smallTalk(arg,{name:context?.nickname,botName:context?.botName,hour:new Date(this.now()+32400000).getUTCHours(),int:context?.int})||fallbackChat;}
  if(kind==='전국날씨'||kind==='날씨'){
   const selection=parseWeatherQuery(arg,this.now());let region=selection.region;
   if(selection.mode==='help')return weatherHelp;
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
   const data=await this.weather({region});let items=region?data.items.filter(x=>x.region===region):data.items,heading=region?selection.region+' 날씨':'전국 날씨';
   if(!region){if(selection.page>3)return '전국 날씨: !전국날씨 1 / 2 / 3';items=items.slice((selection.page-1)*6,selection.page*6);heading+=` ${selection.page}/3`;}
   return `${heading} · ${items[0].time.replace('T',' ')} KST\n${items.map(x=>currentLine(x,!!region)).join(' · ')}\n출처 ${data.source}${data.observed?' 실황':''} · 대표 지점`;
  }

  const guide=diningGuide(arg,kind);if(guide)return guide;
  const query=diningQuery(arg,kind);if(!query.region)return diningPrompt(kind);
  if(query.region==='전국')return await this.nationwideDining(kind,query);
  let result;try{result=await this.places({...query,kind});}catch(error){if(context?.strict)throw error;return '장소 검색을 완료하지 못했어요. '+error.message+'\n!'+kind+' '+query.region+' 으로 다시 시도해주세요.';}
  if(!result.configured)return result.searchUrl.length<=160?'네이버 검색 키 설정이 필요해요. 지도에서 직접 찾아보세요.\n'+result.searchUrl:'네이버 검색 키 설정이 필요해요. 앱의 날씨·맛집 메뉴에서 지도 검색을 열어주세요. 검색어: '+result.query;
  if(!result.items.length)return '검색 결과가 없어요. 지역명을 조금 더 자세히 입력해주세요.';
  const names=result.items.slice(0,2).map((x,i)=>`${i+1}. ${x.title.slice(0,22)}${x.distance?`(${x.distance})`:''} · ${x.address.slice(0,28)}${x.telephone?' ☎'+x.telephone:''}`).join(' / '),prefix='네이버 지역 검색 · '+result.query+'\n',tail='\n'+(result.searchUrl.length<=100?result.searchUrl:'지도·더 많은 결과: 앱의 날씨·맛집 메뉴');
  return prefix+names.slice(0,Math.max(0,200-prefix.length-tail.length))+tail;

 }catch(e){if(context?.strict)throw e;return e.message;}}
}
