// [weather-kma.mjs] 기상청 날씨 연동의 핵심 모듈입니다. 아래 "자료 → 쓰임" 순서로 읽으면 이해하기 쉽습니다.
// 주요 export: KmaWeather 클래스(hourly/current/days/observe/mid/status), 파서(parseHourlyRss·parseVilage·parseMid), 계산(dailyFromRows·currentFromRows),
// 발표시각 계산(vilageBases·ncstBases·latestTmFc), normalizeKey, KMA_LABEL('기상청'), KMA_HOURLY_URL
// 자료 출처와 호출 방식:
// 1) 동네예보 RSS(hr1-forecast.do, 서비스키 불필요): 지역 zone 코드로 1시간 단위 예보(오늘~글피)를 받습니다. 기본 경로이며 6초 타임아웃.
// 2) 단기예보 API(getVilageFcst, 공공데이터포털 서비스키 필요): RSS가 실패하면 대신 쓰고(RSS는 30분 쉼), 오늘 최저·최고 보충에도 씁니다.
// 3) 초단기실황(getUltraSrtNcst): 현재 기온·습도·바람의 "관측값". 실패해도 동네예보값으로 대신합니다.
// 4) 중기예보(getMidLandFcst·getMidTa): 글피 이후(+3~+10일). 하루 2번(06시·18시) 발표.
// 캐시·대체 동작(바깥쪽부터):
// 메모리 캐시(once, 30분/6시간/10분 등 자료별) → DB 스냅샷(weather-db.mjs, 재시작 후에도 유지) → 새 요청 → 실패하면 12시간 이내 스냅샷(stale)으로 대신.
// 같은 요청이 동시에 오면 하나로 합칩니다(inflight). 실패는 note()가 로그로 남기되 같은 실패는 6시간에 한 번만 알립니다.
// 모든 시각은 KST(UTC+9) 기준 문자열이며, 시간별 행의 hour는 1~24(24는 다음 날 0시)입니다.
// 외부 요청은 SQLite 트랜잭션 밖에서만 하고 DB에는 파싱된 값만 저장합니다. 서비스키는 URL 쿼리로만 보내고 로그·오류 메시지에 쓰지 않습니다.
// 연결: weather-db.mjs(저장), weather-extras.mjs(체감온도), weather-periods.mjs(날짜 계산), lifestyle.mjs(Lifestyle.kma로 생성해 사용).
// 기상청 동네예보(1시간 단위 RSS, 서비스키 불필요)와 중기예보·단기예보·초단기실황(공공데이터포털 서비스키 필요) 연동.
// 네이버에는 날씨 공식 API가 없고(NAVER API HUB: 검색·검색어트렌드·쇼핑인사이트만 제공), 기상청 공식 자료를 사용합니다.
// 외부 요청은 SQLite 트랜잭션 밖에서만 실행하며 DB에는 파싱된 값만 저장합니다.
import {shiftDate} from './weather-periods.mjs';
import {feelsLike} from './weather-extras.mjs';
// 출처 표시 이름. 답변과 날짜별 source 값으로 쓰며 Open-Meteo 보충분과 구분합니다.
export const KMA_LABEL='기상청';
// 동네예보 RSS 주소(1시간 단위). zone 파라미터로 지역을 고릅니다.
export const KMA_HOURLY_URL='https://www.weather.go.kr/w/rss/dfs/hr1-forecast.do';
// 시간 상수(ms): HOURLY_TTL 동네예보 캐시 30분 / STALE_MAX 실패 시 낡은 스냅샷을 허용하는 한도 12시간 / MID_TTL 중기예보 캐시 1시간 /
// MID_RETRY 중기예보 실패 후 재시도 간격 10분 / CURRENT_MAX_AGE 현재값으로 쓸 수 있는 예보 자료의 최대 나이 6시간.
// TTL = Time To Live(캐시를 믿고 쓰는 유효 시간). 60000ms = 1분이므로 30*60000 = 30분, 3600000ms = 1시간입니다. 너무 자주 요청하면 기상청 서버에 부담이 되고, 너무 길면 예보가 낡아 균형을 잡은 값입니다.
const HOURLY_TTL=30*60000,STALE_MAX=12*3600000,MID_TTL=60*60000,MID_RETRY=10*60000,CURRENT_MAX_AGE=6*3600000;
const RSS_RETRY=30*60000,VILAGE_TTL=6*3600000,OBS_TTL=10*60000,OBS_RETRY=10*60000; // RSS 실패 후 API만 쓰는 시간 · 단기예보 발표분 캐시 · 실황 캐시/재시도
// 단기예보 API 경로와 발표 시각(02·05·08·11·14·17·20·23시, 하루 8번). 발표 후 약 10분이 지나야 조회됩니다.
const VILAGE_PATH='/VilageFcstInfoService_2.0',VILAGE_BASES=['0200','0500','0800','1100','1400','1700','2000','2300'];
// 기상청 코드 → 한국어 문구. PTY(강수형태) 1비·2비/눈·3눈·4소나기, SKY(하늘상태) 1맑음·3구름많음·4흐림(2는 사용하지 않음).
// OBS_PTY_WORD는 초단기실황용 코드표로 5빗방울·6빗방울눈날림·7눈날림이 더 있습니다.
const PTY_WORD={1:'비',2:'비/눈',3:'눈',4:'소나기'},SKY_WORD={1:'맑음',3:'구름많음',4:'흐림'},OBS_PTY_WORD={1:'비',2:'비/눈',3:'눈',5:'빗방울',6:'빗방울눈날림',7:'눈날림'};
// "20261209" → "2026-12-09"
const dashed=compactDate=>`${compactDate.slice(0,4)}-${compactDate.slice(4,6)}-${compactDate.slice(6,8)}`;
const skyOnly=word=>/비|눈|소나기/.test(word)?'흐림':word; // 실황에 강수가 없으면 비·눈 예보 시각의 하늘 상태는 흐림으로 봅니다.
// 간단한 XML 태그 추출: <name>값</name>의 값만 꺼냅니다(RSS가 단순한 구조라 XML 파서 없이 정규식으로 충분). 없으면 undefined.
const tag=(text,name)=>new RegExp('<'+name+'>([^<]*)</'+name+'>').exec(text)?.[1];
// 빈 값·숫자가 아닌 값은 null, 그 밖에는 Number. (기상청 응답은 모두 문자열로 옵니다)
const number=value=>{if(value===undefined||value===null||String(value).trim()==='')return null;const n=Number(value);return Number.isFinite(n)?n:null;};
const known=value=>value!==null&&value>-900; // 기상청은 값이 없을 때 -999를 씁니다.
// 공백을 모두 제거. 예: '구름 많음' → '구름많음'
const compact=text=>String(text??'').replace(/\s+/g,'');
// 하늘 상태의 심한 정도(동률일 때 더 흐린 쪽을 대표로 고르기 위한 순서).
const SKY_RANK={'맑음':0,'구름많음':1,'흐림':2};
// 시간별 행 → 실제 시각(UTC 밀리초). 'YYYY-MM-DD'를 UTC 자정으로 읽고 hour시간을 더한 뒤 KST(UTC+9) 9시간을 빼서, KST 날짜·시각을 UTC 에폭(ms)으로 바꿉니다. 그래서 now(Date.now())와 바로 비교할 수 있습니다.
const rowTime=row=>Date.parse(row.date+'T00:00:00Z')+row.hour*3600000-9*3600000; // hour 24 = 다음 날 0시
// 값 목록에서 가장 많이 나온 값(대표 날씨)을 고릅니다. 개수가 같으면 SKY_RANK가 더 큰(더 흐린) 값을 택합니다.
function dominant(values){
 const counts=new Map();for(const value of values)counts.set(value,(counts.get(value)||0)+1);
 let best=null;for(const [value,count] of counts){if(best===null||count>counts.get(best)||(count===counts.get(best)&&(SKY_RANK[value]??-1)>(SKY_RANK[best]??-1)))best=value;}
 return best;
}
// 시간별 RSS → {issued,name,x,y,rows}. 잘못된 지역 코드는 기상청이 다른 지역을 돌려주므로 표기 대조로 걸러냅니다.
// RSS 예: <category>서울특별시 중구</category> <tm>202612091700</tm> 아래 <data seq="0"><day>0</day><hour>18</hour><temp>3.0</temp><pop>20</pop><pty>0</pty><wfKor>구름 많음</wfKor>…</data> 가 줄줄이 옵니다.
// day는 발표일 기준 +일수(0~6), hour는 1~24이므로 날짜 = shiftDate(발표일, day)로 만듭니다. 값이 이상하면 예외, 12행 미만이면 자료 부족으로 봅니다.
export function parseHourlyRss(xml,expectedName=''){
 // 점검 순서: ① <rss 로 시작하는 XML인지 ② 지역 표기(category) 일치 ③ 발표시각(tm)이 숫자 12자리(YYYYMMDDHHMM)인지 ④ 각 시간 행의 값 범위 ⑤ 최소 12행.
 // ①은 기상청이 점검 중 HTML 오류 페이지를 돌려주는 경우를 걸러 냅니다. 값이 하나라도 이상하면 일부만 쓰지 않고 전체를 실패로 처리해 잘못된 예보가 섞이는 것을 막습니다.
 const text=String(xml);
 if(!/<rss[\s>]/.test(text))throw Error('기상청 응답 형식을 확인하지 못했습니다.');
 const name=tag(text,'category')?.trim();
 if(expectedName&&name!==expectedName)throw Error('기상청 지역 코드를 확인해주세요: '+expectedName);
 const issued=tag(text,'tm');if(!/^\d{12}$/.test(issued||''))throw Error('기상청 발표시각을 확인하지 못했습니다.');
 const base=`${issued.slice(0,4)}-${issued.slice(4,6)}-${issued.slice(6,8)}`,rows=[];
 for(const match of text.matchAll(/<data seq="\d+">([\s\S]*?)<\/data>/g)){
  const block=match[1],day=number(tag(block,'day')),hour=number(tag(block,'hour')),temp=number(tag(block,'temp')),pop=number(tag(block,'pop'));
  // 강수확률(pop)은 0~100 범위일 때만 쓰고 아니면 null(모름)로 둡니다. pty(강수형태) 0은 "강수 없음", wfKor는 한글 날씨 문구입니다.
  if(!Number.isInteger(day)||day<0||day>6||!Number.isInteger(hour)||hour<1||hour>24||!known(temp))throw Error('기상청 시간별 예보 값을 확인하지 못했습니다.');
  rows.push({date:shiftDate(base,day),hour,temp,tmx:number(tag(block,'tmx')),tmn:number(tag(block,'tmn')),pop:known(pop)&&pop>=0&&pop<=100?pop:null,pty:number(tag(block,'pty'))??0,wf:compact(tag(block,'wfKor'))||'확인 중'});
 }
 if(rows.length<12)throw Error('기상청 시간별 예보가 부족합니다.');
 return {issued,name,x:number(tag(text,'x')),y:number(tag(text,'y')),rows};
}
// 날짜별 요약: 기온은 기상청 일 최저/최고(tmn/tmx), 없으면 시간별 값에서 계산. 강수확률은 하루 중 최댓값, 날씨는 낮(6~21시) 우세 상태,
// 비·눈이 3시간 이상이면 그 강수 형태로 표시합니다. 오늘은 이미 지난 시간이 빠져 있어 exact=false(부분값)일 수 있습니다.
// 일별 계산 세부: min/max는 기상청 일 최저(tmn)/최고(tmx)가 있으면 그것을, 없으면 시간별 기온의 최저·최고를 씁니다.
// exactMin/exactMax는 확정값 여부(tmn/tmx가 있거나 하루 24시간 자료가 다 있을 때)이며 아니면 오늘처럼 이미 지난 시간이 빠진 부분값입니다.
// 대표 날씨 후보(pool): 비·눈이 3시간 이상이면 그 시간들, 아니면 낮(06~21시), 그것도 없으면 전체.
export function dailyFromRows(rows){
 const byDate=new Map();for(const row of rows){if(!byDate.has(row.date))byDate.set(row.date,[]);byDate.get(row.date).push(row);}
 const days=new Map();
 for(const [date,list] of byDate){
  const temps=list.map(row=>row.temp),tmn=list.map(row=>row.tmn).find(known)??null,tmx=list.map(row=>row.tmx).find(known)??null;
  const wet=list.filter(row=>row.pty>0),daytime=list.filter(row=>row.hour>=6&&row.hour<=21),pool=wet.length>=3?wet:daytime.length?daytime:list;
  const pops=list.map(row=>row.pop).filter(Number.isFinite),full=list.length>=24;
  days.set(date,{date,min:tmn??Math.min(...temps),max:tmx??Math.max(...temps),exactMin:tmn!==null||full,exactMax:tmx!==null||full,rain:pops.length?Math.max(...pops):null,condition:dominant(pool.map(row=>row.wf)),hours:list.length});
 }
 return days;
}
// 현재 시각 이전 중 가장 가까운 시간의 예보값(관측값이 아님). 자료가 6시간 넘게 지났으면 쓰지 않습니다.
// now 이전 행이 없으면 가장 이른 행을 쓰며, 6시간(CURRENT_MAX_AGE) 넘게 낡았으면 예외입니다.
// 반환 time은 'YYYY-MM-DDTHH:MM'(KST) 형태입니다.
export function currentFromRows(rows,now){
 let best=null;for(const row of rows)if(rowTime(row)<=now&&(!best||rowTime(row)>rowTime(best)))best=row;
 best??=rows.reduce((a,b)=>rowTime(b)<rowTime(a)?b:a);
 if(Math.abs(now-rowTime(best))>CURRENT_MAX_AGE)throw Error('기상청 예보 자료가 오래되었습니다.');
 return {temperature:best.temp,condition:best.wf,rainChance:best.pop,time:new Date(rowTime(best)+9*3600000).toISOString().slice(0,16)};
}
// 중기예보 발표(매일 06시·18시, 약 10분 뒤 조회 가능) 중 가장 최근 것의 tmFc
// 예: KST 07:00 → 당일 '0600', 05:00 → 전날 '1800' → "202612080600" 꼴 문자열.
export function latestTmFc(now){
 // 트릭: Date에 9시간(ms)을 더해 두고 getUTC*/toISOString으로 읽으면 서버 시간대와 상관없이 항상 KST 값이 나옵니다.
 // 18*60+10 = 1090분 = 18시 10분(발표 후 10분 뒤부터 조회 가능), 6*60+10 = 06시 10분. 그 전이면 아직 이전 발표분입니다.
 const kst=new Date(now+9*3600000),date=kst.toISOString().slice(0,10),minutes=kst.getUTCHours()*60+kst.getUTCMinutes();
 const [day,time]=minutes>=18*60+10?[date,'1800']:minutes>=6*60+10?[date,'0600']:[shiftDate(date,-1),'1800'];
 return day.replaceAll('-','')+time;
}
// 단기예보 발표(02·05·08·11·14·17·20·23시, 약 10분 뒤 조회 가능) 중 가장 최근 것부터 count개. [{date:'YYYYMMDD',time:'HHMM'}]
// 발표 10분 뒤부터 조회되므로 now에서 10분을 뺀 시각 기준으로 오늘·어제의 발표 시각 중 이미 지난 것을 고릅니다.
export function vilageBases(now,count=3){
 const kst=new Date(now-10*60000+9*3600000),day=kst.toISOString().slice(0,10),minutes=kst.getUTCHours()*60+kst.getUTCMinutes(),out=[];
 // 오늘은 "현재 분(minutes) 이전" 발표 시각만, 어제는 하루 전체(24*60분)를 후보로 둡니다. VILAGE_BASES를 뒤집어(.reverse) 최신 발표분이 먼저 오게 하고, 호출한 쪽은 앞에서부터 시도합니다.
 for(const [date,limit] of [[day,minutes],[shiftDate(day,-1),24*60]])for(const time of [...VILAGE_BASES].reverse())if(Number(time.slice(0,2))*60<=limit)out.push({date:date.replaceAll('-',''),time});
 return out.slice(0,count);
}
// 초단기실황은 매시 정각 자료를 10분 뒤부터 조회할 수 있어, 가장 최근 정시와 그 한 시간 전을 차례로 시도합니다.
// 반환: [{date:'YYYYMMDD',time:'HH00'}]
export function ncstBases(now){
 // (now-10분)을 정시(3600000ms 단위)로 내림하면 "발표가 끝난 가장 최근 정시"가 됩니다. 이 값은 UTC 에폭이라 아래에서 9시간을 더해 KST 날짜·시각 문자열로 만듭니다.
 const hour=Math.floor((now-10*60000)/3600000)*3600000;
 return [hour,hour-3600000].map(ms=>{const kst=new Date(ms+9*3600000).toISOString();return {date:kst.slice(0,10).replaceAll('-',''),time:kst.slice(11,13)+'00'};});
}
// 단기예보(getVilageFcst) 응답 → parseHourlyRss와 같은 {issued,name,x,y,rows}. 일 최저·최고(TMN·TMX)는 날짜별 한 건이라 그날의 모든 행에 채웁니다.
// 단기예보 항목 구성: category TMP(기온)·SKY(하늘)·PTY(강수형태)·POP(강수확률)·TMN(일 최저)·TMX(일 최고). fcstDate+fcstTime별로 묶어 한 시간 행으로 만듭니다.
// TMN·TMX는 날짜별 한 건이라 같은 날 모든 행에 채우고, 기온이 없는 시각은 버립니다. -999 같은 값은 known()으로 걸러냅니다.
export function parseVilage(items,{name='',x=null,y=null}={}){
 if(!Array.isArray(items)||!items.length)throw Error('기상청 단기예보 응답이 비어 있습니다.');
 const slots=new Map(),daily={TMN:new Map(),TMX:new Map()};
 for(const item of items){
  const {category,fcstDate,fcstTime}=item;
  if(!/^\d{8}$/.test(fcstDate||'')||!/^\d{4}$/.test(fcstTime||''))continue;
  const date=dashed(fcstDate),value=number(item.fcstValue);
  if(category==='TMN'||category==='TMX'){if(known(value))daily[category].set(date,value);continue;}
  if(category!=='TMP'&&category!=='SKY'&&category!=='PTY'&&category!=='POP')continue;
  const key=fcstDate+fcstTime;if(!slots.has(key))slots.set(key,{date,hour:Number(fcstTime.slice(0,2))});slots.get(key)[category]=value;
 }
 const rows=[];
 for(const key of [...slots.keys()].sort()){
  const slot=slots.get(key);if(!known(slot.TMP??null))continue;
  const [date,hour]=slot.hour===0?[shiftDate(slot.date,-1),24]:[slot.date,slot.hour],pty=slot.PTY??0; // 0시 예보는 전날의 24시
  rows.push({date,hour,temp:slot.TMP,tmx:daily.TMX.get(date)??null,tmn:daily.TMN.get(date)??null,pop:known(slot.POP??null)&&slot.POP>=0&&slot.POP<=100?slot.POP:null,pty,wf:PTY_WORD[pty]||SKY_WORD[slot.SKY]||'확인 중'});
 }
 if(rows.length<12)throw Error('기상청 단기예보 자료가 부족합니다.');
 const issued=`${items[0].baseDate}${items[0].baseTime}`;if(!/^\d{12}$/.test(issued))throw Error('기상청 발표시각을 확인하지 못했습니다.');
 return {issued,name,x,y,rows};
}
// 중기예보: 발표일 기준 +3~+10일. 육상예보(강수확률·날씨)와 기온예보(최저/최고)를 날짜별로 합칩니다.
// 육상예보(강수확률 rnSt·날씨 wf; +3~+7일은 오전/오후로 나뉘어 있어 최댓값·"비/눈 문구 우선"으로 합침)와
// 기온예보(taMin·taMax)를 날짜별로 합칩니다. 최저·최고 값이 없거나 최저가 최고보다 크면 그 날짜는 버립니다.
export function parseMid(land,temp,issuedDate){
 // k = 발표일로부터 며칠 뒤인지(3~10). 응답 필드 이름에 k가 들어갑니다(예: taMin3, rnSt3Am, wf8). +3~+7일은 오전(Am)/오후(Pm)로 나뉘고, +8일부터는 하루 한 값입니다.
 const days=new Map();
 for(let k=3;k<=10;k++){
  const min=number(temp?.[`taMin${k}`]),max=number(temp?.[`taMax${k}`]);
  if(!known(min)||!known(max)||min>max)continue;
  const rains=(k<=7?[`rnSt${k}Am`,`rnSt${k}Pm`]:[`rnSt${k}`]).map(key=>number(land?.[key])).filter(value=>value!==null&&value>=0&&value<=100);
  const words=(k<=7?[`wf${k}Am`,`wf${k}Pm`]:[`wf${k}`]).map(key=>String(land?.[key]??'').trim()).filter(Boolean);
  const date=shiftDate(issuedDate,k);
  days.set(date,{date,min,max,exactMin:true,exactMax:true,rain:rains.length?Math.max(...rains):null,condition:words.find(word=>/비|눈|소나기/.test(word))??words.at(-1)??'확인 중',hours:0});
 }
 return days;
}
// 서비스키 정리: 이미 URL 인코딩된 키(%2B 같은 것)로 붙여 넣은 경우 한 번 풀어서, URLSearchParams가 다시 인코딩할 때 이중 인코딩되지 않게 합니다. 풀 수 없으면 원문 그대로.
export function normalizeKey(key){
 const text=String(key||'').trim();
 try{return /%[0-9a-f]{2}/i.test(text)?decodeURIComponent(text):text;}catch{return text;}
}
// db: WeatherDb. fetcher/now/log는 테스트에서 가짜 값을 넣기 위한 주입 자리이며, base·keyParam은 공공데이터포털 주소·키 파라미터 이름(프록시나 다른 게이트웨이용으로 바꿀 수 있음)입니다.
// key가 없으면 RSS(동네예보)만 쓰고 단기예보·실황·중기예보는 동작하지 않습니다.
// memo/inflight: 메모리 캐시와 진행 중 요청, midRetryAt/rssPausedUntil/obsRetryAt: 실패 뒤 재요청을 쉬는 시각, health: 운영 점검 화면용 상태.
export class KmaWeather{
 constructor({db,fetcher=fetch,now=Date.now,key='',base='https://apis.data.go.kr/1360000',keyParam='serviceKey',log=()=>{}}){
  Object.assign(this,{db,fetcher,now,base:String(base).replace(/\/$/,''),keyParam,key:normalizeKey(key)});
  this.memo=new Map();this.inflight=new Map();this.midRetryAt=new Map();this.rssPausedUntil=new Map();this.obsRetryAt=new Map();this.log=log;
  this.health={hourly:{failed:new Set(),viaApi:new Set(),lastOk:0,lastError:'',lastLogged:0},mid:{failed:new Set(),lastOk:0,lastError:'',lastLogged:0}};
 }
 // 실패를 조용히 묻지 않고 로그로 남깁니다: 처음 실패했을 때 한 번, 계속 실패하면 6시간마다 한 번, 모두 회복되면 한 번.
 note(kind,id,error,extra=''){
  const h=this.health[kind],label=kind==='mid'?'중기예보':'동네예보';
  if(error){
   const first=!h.failed.size;h.failed.add(id);h.lastError=String(error?.message||error).slice(0,120);
   if(first||this.now()-h.lastLogged>=6*3600000){h.lastLogged=this.now();const names=[...h.failed];this.log(`기상청 ${label} 요청 실패(${names.slice(0,3).join('·')}${names.length>3?` 외 ${names.length-3}곳`:''}): ${h.lastError}${extra?` · ${extra}`:''}`);}
  }else{
   h.lastOk=this.now();
   if(h.failed.delete(id)&&!h.failed.size){h.lastLogged=0;this.log(`기상청 ${label} 요청이 다시 정상입니다.`);}
  }
 }
 // 운영 점검용 요약(비밀 값 없음). ok=false면 최근 요청이 실패한 지역(failing)이 있다는 뜻입니다. viaApi는 RSS 대신 단기예보 API로 받는 지역입니다.
 status(){const view=h=>({ok:!h.failed.size,lastOk:h.lastOk||null,failing:[...h.failed],lastError:h.failed.size?h.lastError:null});return {hourly:{...view(this.health.hourly),viaApi:[...this.health.hourly.viaApi]},mid:{...view(this.health.mid),enabled:!!this.key}};}
 // 메모리 캐시 + 중복 요청 합치기. ttl은 숫자 또는 결과값을 받아 ms를 돌려주는 함수(예: 낡은 스냅샷이면 1분만 보관). 300개를 넘으면 오래된 것부터 지웁니다.
 once(key,ttl,task){
  // 순서: ① 캐시(memo)에 만료 전 값이 있으면 즉시 반환 ② 같은 key로 이미 진행 중인 요청(inflight Promise)이 있으면 그 결과를 같이 기다림(요청 합치기) ③ 없으면 task 실행.
  // Promise(비동기 작업의 "나중에 올 결과" 약속 객체)를 Map에 보관하므로, 동시에 여러 사용자가 같은 지역을 물어도 기상청 요청은 한 번만 나갑니다. 실패하면 캐시하지 않고 finally에서 inflight만 정리합니다.
  // memo는 Map(삽입 순서 유지)이라 keys().next()가 가장 오래 들어온 항목이며, 300개 상한으로 메모리가 무한히 늘지 않게 합니다.
  const hit=this.memo.get(key);if(hit&&hit.until>this.now())return Promise.resolve(hit.value);
  if(this.inflight.has(key))return this.inflight.get(key);
  const run=task().then(value=>{if(this.memo.size>=300)this.memo.delete(this.memo.keys().next().value);this.memo.set(key,{value,until:this.now()+(typeof ttl==='function'?ttl(value):ttl)});return value;}).finally(()=>this.inflight.delete(key));
  this.inflight.set(key,run);return run;
 }
 // list의 각 항목에 fn을 최대 limit개(기본 6)씩 동시에 실행합니다(기상청 서버에 한꺼번에 몰리지 않도록).
 // 동작 원리: limit개의 "일꾼" 비동기 함수를 만들고, 공유 카운터 next를 하나씩 올리며 다음 항목을 가져가 처리합니다(JS는 한 줄 실행 중 끼어들지 않아 next++가 안전). 모두 끝날 때까지 Promise.all로 기다립니다.
 async each(list,fn,limit=6){let next=0;await Promise.all(Array.from({length:Math.min(limit,list.length)},async()=>{while(next<list.length)await fn(list[next++]);}));}
 // 동네예보(오늘~글피). 30분 캐시 → DB 스냅샷 → 기상청 요청 순으로 시도하고, 요청이 실패하면 12시간 이내 스냅샷을 대신 사용합니다.
 hourly(loc){
  return this.once('hourly:'+loc.id,value=>value.stale?60000:HOURLY_TTL,async()=>{
   // DB 스냅샷 검증: JSON이 깨졌거나, 저장된 지역 표기가 현재 지역(kmaName)과 다르거나(코드 개편 후), 행이 없으면 saved=null로 무시합니다.
   // 반환 객체에 stale:true가 붙으면 "기상청 장애로 낡은 자료를 대신 보여 주는 중"이라는 뜻이며, 위 once()의 ttl 함수가 이때 캐시를 1분(60000ms)만 둡니다.
   const snap=this.db.snapshot('kma-hourly',loc.id);let saved=null;
   try{const data=snap&&JSON.parse(snap.payload);if(data?.name===loc.kmaName&&Array.isArray(data.rows)&&data.rows.length)saved=data;}catch{}
   if(saved&&this.now()-snap.fetched<HOURLY_TTL){await this.fillToday(loc,saved);return saved;} // 재시작 직후의 저장본에도 오늘 최저·최고를 보충
   // 서비스키가 있으면 RSS가 실패했을 때 단기예보 API로 대신 받고(RSS는 30분 동안 쉼), 없으면 예전처럼 RSS만 사용합니다.
   const paused=!!this.key&&this.rssPausedUntil.get(loc.id)>this.now();
   let data=null,failure=null,viaApi=false;
   if(!paused){
    try{data=await this.hourlyRss(loc);this.rssPausedUntil.delete(loc.id);}
    catch(error){failure=error;if(this.key)this.rssPausedUntil.set(loc.id,this.now()+RSS_RETRY);}
   }
   if(!data&&this.key){
    try{data=await this.hourlyApi(loc);viaApi=true;}
    catch(apiError){failure=Error(`${failure?.message??'기상청 RSS 일시 중단'} / API: ${apiError.message}`);}
   }
   if(data){
    this.db.saveSnapshot('kma-hourly',loc.id,data.issued,JSON.stringify(data),this.now());
    this.db.saveDaily(loc.id,dailyFromRows(data.rows),this.now());
    if(viaApi){this.health.hourly.viaApi.add(loc.id);this.health.hourly.lastOk=this.now();if(failure)this.note('hourly',loc.id,failure,'단기예보 API로 대체합니다');}
    else{this.health.hourly.viaApi.delete(loc.id);this.note('hourly',loc.id);}
    return data;
   }
   this.health.hourly.viaApi.delete(loc.id);this.note('hourly',loc.id,failure);
   if(saved&&this.now()-snap.fetched<STALE_MAX)return {...saved,stale:true};
   throw failure;
  });
 }
 // RSS 한 지역 호출. 응답 표기가 loc.kmaName과 다르면(잘못된 지역 코드) 예외입니다. 받은 뒤 오늘 최저·최고를 보충(fillToday)합니다.
 async hourlyRss(loc){
  const url=new URL(KMA_HOURLY_URL);url.search=new URLSearchParams({zone:loc.zone});
  // AbortSignal.timeout(6000): 6초(6000ms) 안에 응답이 없으면 요청을 강제로 중단(예외)합니다. 서버가 멈춰도 우리 요청이 영원히 대기하지 않게 하는 장치입니다.
  const response=await this.fetcher(url,{signal:AbortSignal.timeout(6000)});
  if(!response.ok)throw Error('기상청 서버가 응답하지 않습니다(HTTP '+response.status+').');
  const data=parseHourlyRss(await response.text(),loc.kmaName);
  await this.fillToday(loc,data);
  return data;
 }
 // 단기예보 API로 RSS와 같은 모양의 자료를 만듭니다. 가장 최근 발표분이 아직 없으면(자료 없음) 이전 발표분을 씁니다.
 async hourlyApi(loc){
  if(!loc.nx||!loc.ny)throw Error('기상청 격자 좌표가 없습니다: '+loc.id);
  for(const base of vilageBases(this.now(),3)){
   const data=await this.vilageForecast(loc,base.date,base.time);
   if(data){await this.fillToday(loc,data);return data;}
  }
  throw Error('기상청 단기예보 자료를 받지 못했습니다.');
 }
 // RSS와 최근 발표분에는 오늘 최저(06시)·최고(15시)가 빠져 있을 수 있어, 02시 발표분(최저)과 15시 전 가장 최근 발표분(최고)으로 채웁니다(서비스키가 있을 때만, 실패해도 무시).
 // 이 함수는 data.rows의 오늘 행에 tmn/tmx를 직접 채웁니다(객체를 제자리에서 수정). 서비스키가 없거나 이미 값이 있으면 아무것도 하지 않고, 어떤 실패도 무시합니다.
 async fillToday(loc,data){
  if(!this.key||!loc.nx||!loc.ny)return;
  const today=new Date(this.now()+9*3600000).toISOString().slice(0,10),compact=today.replaceAll('-',''),rows=data.rows.filter(row=>row.date===today);
  const needMin=rows.length>0&&!rows.some(row=>known(row.tmn)),needMax=rows.length>0&&!rows.some(row=>known(row.tmx));
  if(!needMin&&!needMax||data.issued===compact+'0200')return;
  try{
   // 오늘 최저(06시)는 02시 발표분에만 있고, 최고(15시)는 15시 전 발표분 중 가장 최근 것(14시 이후 발표분에는 없음)이 가장 정확합니다.
   const early=needMin?await this.vilageForecast(loc,compact,'0200'):null,tmn=early?.rows.find(row=>row.date===today&&known(row.tmn))?.tmn;let tmx;
   if(needMax)for(const base of vilageBases(this.now(),8).filter(item=>item.date===compact)){
    const forecast=await this.vilageForecast(loc,base.date,base.time);tmx=forecast?.rows.find(row=>row.date===today&&known(row.tmx))?.tmx;if(tmx!==undefined)break;
   }
   for(const row of rows){if(needMin&&tmn!==undefined)row.tmn=tmn;if(needMax&&tmx!==undefined)row.tmx=tmx;}
  }catch{}
 }
 // 특정 발표분(date,time)의 단기예보를 가져옵니다. 성공값은 6시간, 자료 없음(null)은 1분만 캐시합니다.
 vilageForecast(loc,date,time){
  return this.once(`vilage:${loc.id}:${date}${time}`,value=>value?VILAGE_TTL:60000,async()=>{
   const items=await this.vilageCall('getVilageFcst',{base_date:date,base_time:time,nx:String(loc.nx),ny:String(loc.ny)});
   return items?.length?parseVilage(items,{name:loc.kmaName,x:loc.nx,y:loc.ny}):null;
  });
 }
 // 단기예보 서비스 호출. 자료 없음(03)·조회할 수 없는 시각(10)은 null, 그 밖의 오류는 예외로 알립니다.
 // 단기예보 서비스 호출(페이지 최대 4번, 한 페이지 1500행). resultCode: '00' 정상, '03' 자료 없음, '10' 조회 불가 시각(둘은 null), 그 밖은 예외.
 // totalCount만큼 받으면 중단합니다. 서비스키는 keyParam 이름의 쿼리로만 보냅니다.
 async vilageCall(service,params,rows=1500){
  const items=[];
  for(let page=1;page<=4;page++){
   // 한 번에 최대 rows(기본 1500)행씩 pageNo로 나눠 받습니다. 단기예보는 지점당 수백~천여 행이라 보통 1페이지면 끝나고, 4페이지(최대 6000행)가 안전 상한입니다.
   // 실황(getUltraSrtNcst)은 항목이 10여 개뿐이라 호출 쪽에서 rows=100을 넘깁니다. dataType:'JSON'은 응답을 XML 대신 JSON으로 요청하는 파라미터입니다.
   const url=new URL(`${this.base}${VILAGE_PATH}/${service}`);
   url.search=new URLSearchParams({[this.keyParam]:this.key,pageNo:String(page),numOfRows:String(rows),dataType:'JSON',...params});
   const json=await this.apiJSON(url,'단기예보'),header=json?.response?.header||{};
   if(header.resultCode==='03'||header.resultCode==='10')return null;
   if(header.resultCode!=='00')throw Error('단기예보 요청이 거절되었습니다('+(header.resultCode||'?')+' '+String(header.resultMsg||'').slice(0,60)+').');
   const body=json.response.body||{},part=body.items?.item;if(Array.isArray(part))items.push(...part);
   if(items.length>=Number(body.totalCount||0))break;
  }
  return items;
 }
 // 공공데이터포털 응답을 JSON으로 읽습니다. HTTP 오류에는 포털이 알려 준 사유(예: SERVICE_KEY_IS_NOT_REGISTERED_ERROR)를 붙이며 서비스키는 메시지에 넣지 않습니다.
 async apiJSON(url,label){
  // 공공데이터포털(API 게이트웨이)은 RSS보다 느릴 수 있어 8초(8000ms) 타임아웃을 줍니다.
  const response=await this.fetcher(url,{signal:AbortSignal.timeout(8000)});
  if(!response.ok){let reason='';try{reason=String((await response.json())?.OpenAPI_ServiceResponse?.cmmMsgHeader?.errMsg||'').slice(0,60);}catch{}throw Error(`${label} 서버가 응답하지 않습니다(HTTP ${response.status}${reason?' '+reason:''}).`);}
  try{return await response.json();}catch{throw Error(label+' 응답 형식을 확인하지 못했습니다.');}
 }
 // 초단기실황(관측값): 현재 기온 등을 가장 최근 정시 자료로 받습니다. 키가 없거나 실패하면 null(동네예보값을 그대로 씀)이며 실패 뒤 10분은 다시 요청하지 않습니다.
 observe(loc){
  if(!this.key||!loc.nx||!loc.ny||this.obsRetryAt.get(loc.id)>this.now())return Promise.resolve(null);
  return this.once('obs:'+loc.id,value=>value?OBS_TTL:60000,async()=>{
   try{
    for(const base of ncstBases(this.now())){
     const items=await this.vilageCall('getUltraSrtNcst',{base_date:base.date,base_time:base.time,nx:String(loc.nx),ny:String(loc.ny)},100);
     if(!items?.length)continue;
     // 실황 항목 코드: T1H=현재 기온(℃), REH=상대습도(%), WSD=풍속(m/s), PTY=강수형태(OBS_PTY_WORD 표). 값은 obsrValue에 문자열로 오므로 number()로 변환합니다.
     // 최신 정시 자료가 아직 없거나 기온이 -999(없음)이면 한 시간 전 정시(ncstBases의 두 번째 값)로 다시 시도합니다.
     const values=new Map(items.map(item=>[item.category,number(item.obsrValue)])),temperature=values.get('T1H')??null;
     if(!known(temperature))continue;
     return {temperature,rain:OBS_PTY_WORD[values.get('PTY')]||'',humidity:values.get('REH')??null,wind:values.get('WSD')??null,time:`${dashed(base.date)}T${base.time.slice(0,2)}:00`};
    }
    return null;
   }catch{this.obsRetryAt.set(loc.id,this.now()+OBS_RETRY);return null;}
  });
 }
 // 중기예보 한 항목 호출(1시간 캐시). service는 'getMidLandFcst'(육상, regId=midLand) 또는 'getMidTa'(기온, regId=midTemp), tmFc는 발표 시각입니다.
 midItem(service,reg,tmFc){
  return this.once(`mid:${service}:${reg}:${tmFc}`,MID_TTL,async()=>{
   const url=new URL(`${this.base}/MidFcstInfoService/${service}`);
   url.search=new URLSearchParams({[this.keyParam]:this.key,pageNo:'1',numOfRows:'10',dataType:'JSON',regId:reg,tmFc});
   const json=await this.apiJSON(url,'중기예보');
   if(json?.response?.header?.resultCode!=='00'){const header=json?.response?.header||{};throw Error('중기예보 요청이 거절되었습니다('+(header.resultCode||'?')+' '+String(header.resultMsg||'').slice(0,60)+').');}
   const item=json.response.body?.items?.item;return Array.isArray(item)?item[0]:item;
  });
 }
 // 중기예보는 서비스키가 있을 때만 사용합니다. 실패하면 10분 동안 다시 요청하지 않습니다.
 // {날짜 → 일 요약} 또는 null. 육상·기온 두 응답이 모두 있어야 성공이며, 실패하면 10분(MID_RETRY) 동안 다시 요청하지 않아 장애 때 요청이 쌓이지 않습니다.
 async mid(loc){
  if(!this.key||!loc.midLand||!loc.midTemp||this.midRetryAt.get(loc.id)>this.now())return null;
  const tmFc=latestTmFc(this.now());
  try{
   const [land,temp]=await Promise.all([this.midItem('getMidLandFcst',loc.midLand,tmFc),this.midItem('getMidTa',loc.midTemp,tmFc)]);
   if(!land||!temp)throw Error('중기예보 응답이 비어 있습니다.');
   const days=parseMid(land,temp,`${tmFc.slice(0,4)}-${tmFc.slice(4,6)}-${tmFc.slice(6,8)}`);
   this.midRetryAt.delete(loc.id);this.note('mid',loc.id);
   return days;
  }catch(error){this.note('mid',loc.id,error);this.midRetryAt.set(loc.id,this.now()+MID_RETRY);return null;}
 }
 // 지역 목록의 현재 날씨. 반환 {items, failed}: items는 {region,temperature,condition,time,observed?,humidity?,wind?,feels?},
 // failed는 자료를 얻지 못한 지역 id(호출한 쪽이 Open-Meteo로 보충). 관측값(observed)이 있으면 실황으로 덮어씁니다.
 async current(locations){
  const items=[],failed=[];
  await this.each(locations,async loc=>{
   try{
    const hourly=await this.hourly(loc),item={region:loc.id,...currentFromRows(hourly.rows,this.now())},obs=await this.observe(loc);
    // 서비스키가 있으면 현재 기온은 초단기실황(관측값)으로 바꾸고, 날씨 상태는 실황의 강수 형태 → 동네예보의 하늘 상태 순으로 씁니다.
    if(obs)Object.assign(item,{temperature:obs.temperature,time:obs.time,condition:obs.rain||skyOnly(item.condition),observed:true,humidity:obs.humidity,wind:obs.wind,feels:feelsLike(obs.temperature,obs.wind)});
    items.push(item);
   }catch{failed.push(loc.id);}
  });
  return {items,failed};
 }
 // 지역별 {날짜 → 일 요약}. 우선순위: 동네예보 → 중기예보 → (지난 날짜) DB에 저장해 둔 기상청 예보값. 없는 날짜는 비워 둡니다.
 async days(range,locations){
  const out=new Map();
  await this.each(locations,async loc=>{
   const days=new Map();
   try{
    // stored: 오늘 날짜의 DB 기록(이전에 받아 둔 예보)입니다. 오늘 예보는 이미 지난 시간이 빠져 최저/최고가 부분값일 수 있어, 아래에서 저장값과 합쳐 보정합니다.
    const hourly=await this.hourly(loc),stored=new Map(this.db.storedDays(loc.id,[range.today]).map(day=>[day.date,day]));
    for(const [date,day] of dailyFromRows(hourly.rows)){
     // 오늘은 이미 지난 시간이 빠져 최저(06시)·최고(15시)가 부분값일 수 있습니다. 저장된 기록의 수집 시간 수가 19 이상이면 06시를, 10 이상이면 15시를 포함한 발표분이라 확정값으로 봅니다.
     const old=stored.get(date),minOk=day.exactMin||(!!old&&old.hours>=19),maxOk=day.exactMax||(!!old&&old.hours>=10);
     days.set(date,{...day,min:!day.exactMin&&old?Math.min(day.min,old.min):day.min,max:!day.exactMax&&old?Math.max(day.max,old.max):day.max,partial:!(minOk&&maxOk),source:KMA_LABEL,stale:!!hourly.stale});
    }
   }catch{}
   if(range.dates.some(date=>date>=range.today&&!days.has(date))){const mid=await this.mid(loc);if(mid)for(const [date,day] of mid)if(!days.has(date))days.set(date,{...day,source:KMA_LABEL});}
   const past=range.dates.filter(date=>date<range.today&&!days.has(date));
   for(const row of this.db.storedDays(loc.id,past))days.set(row.date,{...row,source:KMA_LABEL});
   out.set(loc.id,days);
  });
  return out;
 }
}
