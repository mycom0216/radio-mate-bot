// 에어코리아(한국환경공단) 대기오염정보: 시도별 실시간 측정값(미세먼지 PM10·초미세먼지 PM2.5)과 예보통보(내일·모레).
// 공공데이터포털 서비스키(기상청과 같은 키)로 호출하며, "한국환경공단_에어코리아_대기오염정보" 활용신청이 승인돼야 응답합니다.
// 서비스키는 메시지·로그에 남기지 않고, 측정값은 시도 안 대표 측정소의 원본값입니다(시·군은 소속 시도 기준).
import {normalizeKey} from './weather-kma.mjs';
// 에어코리아 대기오염정보 서비스 기본 주소(공공데이터포털 경유). 실제 호출은 BASE 뒤에 오퍼레이션 이름을 붙인 주소입니다.
const BASE='https://apis.data.go.kr/B552584/ArpltnInforInqireSvc';
// 에어코리아가 쓰는 17개 시·도 이름(sidoName 파라미터 값과 같은 표기).
const SIDO=new Set(['서울','부산','대구','인천','광주','대전','울산','세종','경기','강원','충북','충남','전북','전남','경북','경남','제주']);
// 전국 목록에 없는 추가 지역(주요 시·군)을 소속 시·도로 연결하는 표입니다. 에어코리아는 시·도 단위로만 조회되므로 "성남"이면 "경기"로 조회합니다.
// 날씨 지역 목록(weather-db.mjs의 EXTRA)과 같은 도시 목록을 유지해야 합니다.
const CITY_SIDO={성남:'경기',고양:'경기',용인:'경기',부천:'경기',안산:'경기',안양:'경기',남양주:'경기',평택:'경기',시흥:'경기',파주:'경기',김포:'경기',원주:'강원',강릉:'강원',속초:'강원',충주:'충북',천안:'충남',아산:'충남',군산:'전북',익산:'전북',포항:'경북',구미:'경북',경주:'경북',김해:'경남',진주:'경남',거제:'경남',양산:'경남',서귀포:'제주',목포:'전남',여수:'전남',순천:'전남'};
// 예보통보의 권역 이름(경기남부·경기북부, 강원영서·강원영동)에 맞춰 찾을 후보를 우선순위대로 돌려줍니다.
const FORECAST_KEYS={경기:['경기남부','경기'],강원:['영서','강원영서','강원']};
const NORTH_GYEONGGI=new Set(['고양','파주','남양주','김포']),EAST_GANGWON=new Set(['강릉','속초']);
// 지역 이름 → 시·도 이름. 시·도 이름이면 그대로, 추가 도시면 CITY_SIDO로, 모르면 null(미세먼지 안내 불가).
// 예: sidoOf('성남') → '경기', sidoOf('서울') → '서울', sidoOf('독도') → null
export const sidoOf=id=>SIDO.has(id)?id:CITY_SIDO[id]||null;
// 예보통보 권역 후보를 우선순위대로 돌려줍니다. 예: forecastKeys('고양') → ['경기북부','경기'], forecastKeys('강릉') → ['영동','강원영동','강원'],
// forecastKeys('부산') → ['부산']. 첫 번째로 발표 표에 있는 이름을 씁니다(forecast()에서 find).
export function forecastKeys(id){const sido=sidoOf(id);if(sido==='경기')return NORTH_GYEONGGI.has(id)?['경기북부','경기']:FORECAST_KEYS.경기;if(sido==='강원')return EAST_GANGWON.has(id)?['영동','강원영동','강원']:FORECAST_KEYS.강원;return sido?[sido]:[];}
// 등급 이름(인덱스 0~3). dustGrade가 돌려주는 번호와 짝입니다.
export const GRADES=['좋음','보통','나쁨','매우나쁨'];
// 환경부 4단계 기준(㎍/㎥): 미세먼지(PM10) 30·80·150, 초미세먼지(PM2.5) 15·35·75
// 미세먼지 등급 번호(0 좋음 ~ 3 매우나쁨). limits의 각 값 "이하"이면 해당 등급, 모두 넘으면 3입니다. 값이 숫자가 아니면 null.
// 예: dustGrade('pm10',25) → 0(좋음), dustGrade('pm10',80) → 1(보통, 80 이하), dustGrade('pm25',40) → 2(나쁨), dustGrade('pm25',100) → 3
export function dustGrade(kind,value){const limits=kind==='pm25'?[15,35,75]:[30,80,150];return Number.isFinite(value)?limits.findIndex(limit=>value<=limit)<0?3:limits.findIndex(limit=>value<=limit):null;}
// 측정값 문자열 → 숫자. 빈 값·"-"(점검 중·미측정)·음수는 null로 처리해 0㎍/㎥으로 잘못 읽는 일이 없게 합니다.
const reading=text=>{const value=Number(String(text??'').trim());return String(text??'').trim()===''||!Number.isFinite(value)||value<0?null:value;}; // 점검·미측정은 "-"로 옵니다
// 에어코리아 API 클라이언트. fetcher/now는 테스트용 주입, key는 공공데이터포털 서비스키(기상청과 같은 키; normalizeKey로 인코딩 여부를 정리).
// memo: 이름 → {value(Promise),until} 캐시. 실패한 요청은 캐시에서 지워 다음에 다시 시도합니다.
export class AirKorea{
 constructor({fetcher=fetch,now=Date.now,key='',base=BASE,keyParam='serviceKey'}){Object.assign(this,{fetcher,now,key:normalizeKey(key),base:String(base).replace(/\/$/,''),keyParam});this.memo=new Map();}
 // once(): ttl(밀리초) 동안 같은 이름의 요청 결과(Promise)를 재사용합니다. 요청이 실패하면 캐시를 비워 오류가 오래 남지 않게 하고, 100개를 넘으면 오래된 것부터 지웁니다.
 once(name,ttl,task){const hit=this.memo.get(name);if(hit&&hit.until>this.now())return hit.value;const value=task().catch(error=>{this.memo.delete(name);throw error;});if(this.memo.size>=100)this.memo.delete(this.memo.keys().next().value);this.memo.set(name,{value,until:this.now()+ttl});return value;}
 // 공통 호출. 서비스키는 쿼리 파라미터 이름(keyParam, 기본 serviceKey)으로 보내고, 응답은 JSON으로 요청합니다.
 // HTTP 오류에는 포털이 알려 준 사유(errMsg)를 짧게 붙이되 서비스키는 메시지에 넣지 않습니다. resultCode가 '00'이 아니면 거절로 보고 예외를 던집니다.
 // 승인 전에는 HTTP 401/403이나 NOT_REGISTERED 류 응답이 오며, lifestyle.mjs가 이를 "활용신청 필요" 문구로 바꿔 안내합니다.
 async call(operation,params){
  const url=new URL(`${this.base}/${operation}`);url.search=new URLSearchParams({[this.keyParam]:this.key,returnType:'json',pageNo:'1',numOfRows:'300',...params});
  const response=await this.fetcher(url,{signal:AbortSignal.timeout(8000)});
  if(!response.ok){let reason='';try{reason=String((await response.json())?.OpenAPI_ServiceResponse?.cmmMsgHeader?.errMsg||'').slice(0,60);}catch{}throw Error(`에어코리아 서버가 응답하지 않습니다(HTTP ${response.status}${reason?' '+reason:''}).`);}
  let json;try{json=await response.json();}catch{throw Error('에어코리아 응답 형식을 확인하지 못했습니다.');}
  const header=json?.response?.header||{};if(header.resultCode!=='00')throw Error('에어코리아 요청이 거절되었습니다('+(header.resultCode||'?')+' '+String(header.resultMsg||'').slice(0,60)+').');
  // body.items가 배열이거나 {item:[...]} 형태 둘 다 오므로 모두 배열로 맞춥니다.
  const body=json.response.body||{};return Array.isArray(body.items)?body.items:Array.isArray(body.items?.item)?body.items.item:[];
 }
 // 시도 안 대표 측정소 원본값. {sido,time,pm10,pm25,station}. 값이 하나도 없으면 예외.
 realtime(sido){
  return this.once('now:'+sido,20*60000,async()=>{ // 측정값은 매시 갱신되고 개발계정 한도가 기능당 하루 500건이라 20분 캐시
   const items=await this.call('getCtprvnRltmMesureDnsty',{sidoName:sido,ver:'1.3'});
   // 원본값을 바꾸지 않도록 평균 대신 대표 측정소 한 곳의 값을 그대로 씁니다(두 값이 모두 있는 첫 측정소, 없으면 값이 있는 첫 측정소).
   const rows=items.map(item=>({station:String(item.stationName||'').trim(),time:String(item.dataTime||''),pm10:reading(item.pm10Value),pm25:reading(item.pm25Value)})).filter(row=>row.pm10!==null||row.pm25!==null);
   const pick=rows.find(row=>row.pm10!==null&&row.pm25!==null)||rows[0];
   if(!pick)throw Error(`${sido} 미세먼지 측정값이 아직 없어요. 잠시 뒤 다시 시도해주세요.`);
   return {sido,time:pick.time,pm10:pick.pm10,pm25:pick.pm25,station:pick.station};
  });
 }
 // 예보통보(PM10·PM2.5)의 date(YYYY-MM-DD) 등급. {pm10,pm25}는 등급 이름 또는 null. 발표 전이면 둘 다 null.
 forecast(id,date,searchDate){
  return this.once(`forecast:${id}:${date}:${searchDate}`,30*60000,async()=>{
   const keys=forecastKeys(id),grade={};
   for(const [kind,code] of [['pm10','PM10'],['pm25','PM25']]){
    const items=await this.call('getMinuDustFrcstDspth',{searchDate:searchDate,informCode:code,numOfRows:'20'});
    const entry=items.filter(item=>String(item.informData||'')===date).sort((a,b)=>String(b.dataTime||'').localeCompare(String(a.dataTime||'')))[0];
    const table=new Map(String(entry?.informGrade||'').split(',').map(part=>part.split(':').map(piece=>piece.trim())).filter(pair=>pair.length===2&&pair[0]));
    grade[kind]=keys.map(key=>table.get(key)).find(Boolean)||null;
   }
   return grade;
  });
 }
}
// 단위 표기(마이크로그램/세제곱미터). 아래 문구 생성 함수들이 함께 씁니다.
const unit='㎍/㎥';
// "좋음(PM10 25㎍/㎥)"처럼 등급+수치 문구. 측정값이 없으면 '측정값 없음'.
const label=(kind,value)=>{const level=dustGrade(kind,value);return level===null?'측정값 없음':`${GRADES[level]}(${kind==='pm25'?'PM2.5':'PM10'} ${value}${unit})`;};
// 마스크 안내: 나쁨 이상이면 KF94 권장
export const maskAdvice=data=>Math.max(dustGrade('pm10',data.pm10)??0,dustGrade('pm25',data.pm25)??0)>=2?'외출 시 마스크(KF94)를 권장해요':'야외 활동에 큰 문제 없어요';
// !미세먼지 답변(스푼 채팅 200자 이내). 예: 첫 줄 "서울 미세먼지 · 14:00 기준 (중구 측정소)", 둘째 줄 "미세먼지 보통(PM10 45㎍/㎥) · 초미세먼지 좋음(PM2.5 12㎍/㎥)",
// 이어서 마스크 안내와 출처(에어코리아 · 한국환경공단)가 한 줄씩 붙습니다.
export function dustReply(name,data){
 const at=data.time?` · ${data.time.slice(11,16)||data.time} 기준`:'';
 return `${name} 미세먼지${at}${data.station?` (${data.station} 측정소)`:''}\n미세먼지 ${label('pm10',data.pm10)} · 초미세먼지 ${label('pm25',data.pm25)}\n${maskAdvice(data)}\n에어코리아 · 한국환경공단`;
}
// 브리핑 한 줄용 짧은 요약: "미세먼지 보통 · 초미세먼지 좋음".
export const dustShort=data=>`미세먼지 ${GRADES[dustGrade('pm10',data.pm10)]??'-'} · 초미세먼지 ${GRADES[dustGrade('pm25',data.pm25)]??'-'}`;
// 내일·모레 예보통보 답변. grade는 forecast()의 결과 {pm10,pm25}(등급 이름 또는 null). 둘 다 null이면 아직 발표 전입니다.
export function dustForecastReply(name,when,grade){
 if(!grade.pm10&&!grade.pm25)return `${name} ${when} 미세먼지 예보는 아직 발표되지 않았어요(보통 17시·23시 발표).`;
 return `${name} ${when} 미세먼지 예보\n미세먼지 ${grade.pm10||'-'} · 초미세먼지 ${grade.pm25||'-'}\n에어코리아 예보통보`;
}
