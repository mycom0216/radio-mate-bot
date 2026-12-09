// [weather-places.mjs] 읍·면·동 단위 지역 찾기와 "근처 지점" 계산을 맡는 모듈입니다.
// 데이터: weather-dongs.json — 기상청 날씨누리 행정구역 3,566개 읍·면·동(동네예보 격자 nx·ny, 대표 좌표). tools/build-dong-catalog.mjs로 만듭니다.
// 주요 export: dongPlaces, selectDongs(입력 → 동 후보), collapseDongs(번호만 다른 동 묶기), placeLabel, distanceKm/distanceText(거리),
// nearbyCells(격자가 다른 가까운 동), nearbyDistricts(가까운 시·군·구), installDongs(DB 등록)
// 연결: lifestyle.mjs의 districtExtra(동 단위 날씨 답변)·withNearby(근처 기온)·placeCenter/rankByDistance(맛집·카페를 가까운 순으로 정렬)에서 씁니다.
// 외부 요청·캐시는 없는 순수 계산이며, 날씨 값은 기상청 호출을 맡는 weather-kma.mjs가 가져옵니다.
// 읍·면·동 단위 지역 찾기와 근처 지점 계산.
// weather-dongs.json은 기상청 날씨누리 행정구역(3,566개 읍·면·동, 동네예보 격자 nx·ny, 대표 좌표)이며 tools/build-dong-catalog.mjs로 만듭니다.
import dongData from './weather-dongs.json' with {type:'json'};
import {districtCatalog} from './weather-districts.mjs';

// 시·도 정식 이름 → 짧은 이름(채팅 표시용).
const PROVINCE_SHORT={'서울특별시':'서울','부산광역시':'부산','대구광역시':'대구','인천광역시':'인천','대전광역시':'대전','울산광역시':'울산','세종특별자치시':'세종','경기도':'경기','강원특별자치도':'강원','충청북도':'충북','충청남도':'충남','전북특별자치도':'전북','경상북도':'경북','경상남도':'경남','제주특별자치도':'제주','전남광주통합특별시':'전남광주'};
// 사용자가 줄여 쓰는 시·도 이름(경기·충북·전남·광주 등)을 정식 이름으로 바꾸는 표. 광주·전남은 통합 시·도 '전남광주통합특별시'로 모읍니다.
const PROVINCE_ALIASES={'강원도':'강원특별자치도','전라북도':'전북특별자치도','전북':'전북특별자치도','제주도':'제주특별자치도','광주':'전남광주통합특별시','광주광역시':'전남광주통합특별시','전남':'전남광주통합특별시','전라남도':'전남광주통합특별시','충북':'충청북도','충남':'충청남도','경북':'경상북도','경남':'경상남도','서울':'서울특별시','부산':'부산광역시','대구':'대구광역시','인천':'인천광역시','대전':'대전광역시','울산':'울산광역시','세종':'세종특별자치시','경기':'경기도','강원':'강원특별자치도'};

// JSON의 각 행([시·도, 시·군·구, 동, zone, nx, ny, lat, lon])을 객체로 바꿉니다. id는 "시·도 시·군·구 동" 전체 이름이며 DB의 지역 id로도 씁니다.
export const dongPlaces=dongData.rows.map(([province,sigungu,name,zone,nx,ny,lat,lon])=>({
  id:`${province} ${sigungu} ${name}`,province,sigungu,name,zone,kmaName:`${province} ${sigungu} ${name}`,nx,ny,lat,lon,level:'dong'
}));
// 통합 시·도 안에서 광주광역시에 속하는 구.
const GWANGJU_GU=new Set(['동구','서구','남구','북구','광산구']);
// 비교용 정규화: NFKC로 바꾸고 모든 공백 제거.
const norm=value=>String(value||'').normalize('NFKC').replace(/\s+/gu,'');
// 동 이름에서 숫자·점·가운뎃점과 '제'를 빼 같은 동을 한 묶음으로 봅니다. 예: '역삼1동' → '역삼동', '제2동' 류 표기 정리.
const baseOf=name=>norm(name).replace(/[0-9·.]+/gu,'').replace(/제(?=동$)/u,'');
// 시·군·구 이름에서 '시·군·구' 글자를 지워 "수원시영통구"·"수원영통구"를 같은 키로 비교합니다.
const sigunguKey=value=>norm(value).replace(/[시군구]/gu,'');
// 같은 시·군·구 이름을 쓰는 "수원시영통구" 같은 이름을 "수원영통"처럼 비교합니다.
const indexed=dongPlaces.map(place=>({place,nameKey:norm(place.name),baseKey:baseOf(place.name),sigunguKey:sigunguKey(place.sigungu),sigunguFull:norm(place.sigungu)}));

// 표시 이름. 예: 경기 수원시 영통구 이의동 → '경기 수원시 영통구 이의동' (시 뒤에 붙은 구 앞에 공백을 넣어 읽기 쉽게).
export function placeLabel(place){
  const province=PROVINCE_SHORT[place.province]||place.province;
  return place.level==='dong'?`${province} ${place.sigungu.replace(/시(?=\S)/u,'시 ')} ${place.name}`:place.id;
}
// 입력 낱말이 시·도를 가리키면 정식 이름, 아니면 null. 정식 이름·짧은 이름·별칭을 모두 받아 줍니다.
const provinceOf=token=>{
  const key=norm(token);if(!key)return null;
  const direct=Object.keys(PROVINCE_SHORT).find(name=>name===key||PROVINCE_SHORT[name]===key);
  return direct||PROVINCE_ALIASES[key]||null;
};
// '동·읍·면·리·가'로 끝나고 2글자 이상이면 읍·면·동 이름일 가능성이 있는 낱말로 봅니다(예: '역삼동', '광교1동').
const looksLikeDong=token=>/[동읍면리가]$/u.test(norm(token))&&norm(token).length>=2;

// "서울 강남구 역삼동"·"역삼동"·"수원 영통구 광교1동"처럼 읍·면·동을 포함한 입력을 찾습니다.
// 시·도, 시·군·구 낱말은 좁히는 용도로만 쓰며, 읍·면·동 낱말이 어디에도 맞지 않으면 빈 배열(동 질의가 아님)입니다.
// 낱말이 6개를 넘으면 문장으로 보고 빈 배열을 돌려줍니다. 숫자가 들어간 동 이름(광교1동)은 번호까지 정확히 일치하는 것만 찾습니다.
export function selectDongs(query=''){
  const tokens=String(query).normalize('NFKC').trim().split(/\s+/u).filter(Boolean);
  if(!tokens.length||tokens.length>6)return [];
  const dongTokens=tokens.filter(looksLikeDong);
  if(!dongTokens.length)return [];
  // 동 낱말: 마지막으로 나온 동·읍·면·리·가 낱말을 이름으로 보고, 나머지는 시·도/시·군·구 조건으로 씁니다.
  const nameToken=dongTokens.at(-1),nameKey=norm(nameToken),nameBase=baseOf(nameToken),others=tokens.filter(token=>token!==nameToken);
  let rows=indexed.filter(row=>row.nameKey===nameKey||row.baseKey===nameBase&&!/[0-9]/u.test(nameToken));
  if(!rows.length)return [];
  for(const token of others){
    const province=provinceOf(token),key=norm(token),short=sigunguKey(token);
    let filtered=rows.filter(row=>(province&&row.place.province===province)||row.sigunguFull===key||short&&(row.sigunguKey===short||row.sigunguKey.includes(short)&&short.length>=2));
    // '광주'는 광주광역시(동·서·남·북·광산구), '전남'은 그 밖의 시·군으로 좁힙니다. (같은 통합 시·도 코드 안에 있음)
    if(province==='전남광주통합특별시'&&(key==='광주'||key==='광주광역시'||key==='전남'||key==='전라남도')){const metro=filtered.filter(row=>GWANGJU_GU.has(row.place.sigungu)===(key.startsWith('광주')));if(metro.length)filtered=metro;}
    if(!filtered.length)return [];
    rows=filtered;
  }
  return rows.map(row=>row.place);
}
// 같은 시·군·구의 "역삼1동·역삼2동"처럼 번호만 다른 동이면 한 곳으로 보고 첫 동을 쓰되, 나머지 동 이름을 알려 줍니다.
// 반환 {place, others}(한 곳으로 정해진 경우) 또는 {place:null, others:[], ambiguous:rows}(서로 다른 곳이 섞인 경우 → 호출한 쪽이 후보를 보여 줌).
export function collapseDongs(rows){
  if(rows.length<2)return {place:rows[0]||null,others:[]};
  const first=rows[0];
  if(rows.every(row=>row.province===first.province&&row.sigungu===first.sigungu&&baseOf(row.name)===baseOf(first.name)))return {place:first,others:rows.slice(1).map(row=>row.name)};
  return {place:null,others:[],ambiguous:rows};
}

// 도(degree) → 라디안.
const rad=value=>value*Math.PI/180;
// 두 좌표 사이의 직선거리(km, 하버사인 공식, 지구 반지름 6371km). 좌표가 숫자가 아니면 null. 도로 거리·이동 시간이 아닙니다.
export function distanceKm(a,b){
  if(![a?.lat,a?.lon,b?.lat,b?.lon].every(Number.isFinite))return null;
  const dLat=rad(b.lat-a.lat),dLon=rad(b.lon-a.lon),h=Math.sin(dLat/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dLon/2)**2;
  return 6371*2*Math.asin(Math.min(1,Math.sqrt(h)));
}
// 거리 문구: 1km 미만은 10m 단위 반올림("350m"), 10km 미만은 소수 한 자리("3.4km"), 그 이상은 정수("15km"). 값이 없으면 빈 문자열.
export const distanceText=km=>km===null||km===undefined?'':km<1?`${Math.max(1,Math.round(km*100)*10)}m`:`${km<10?km.toFixed(1):Math.round(km)}km`;

// 기준 지점과 "동네예보 격자가 다른" 가까운 지점들. 같은 5km 격자는 예보값이 같아서 근처로 보여 줘도 새 정보가 없습니다.
// 격자(nx,ny)마다 가장 가까운 동 하나만 남기고(best), maxKm(기본 12km) 안에서 가까운 순으로 limit개를 돌려줍니다. 반환: [{place,km}]
export function nearbyCells(center,{limit=3,maxKm=12}={}){
  if(!Number.isFinite(center?.lat)||!Number.isFinite(center?.lon))return [];
  const best=new Map();
  for(const place of dongPlaces){
    if(place.id===center.id||place.nx===center.nx&&place.ny===center.ny)continue;
    const km=distanceKm(center,place);if(km===null||km>maxKm)continue;
    const cell=`${place.nx},${place.ny}`,hit=best.get(cell);if(!hit||km<hit.km)best.set(cell,{place,km});
  }
  return [...best.values()].sort((a,b)=>a.km-b.km).slice(0,limit);
}
// 시·군·구 단위 기준점에서는 가까운 다른 시·군·구를 보여 줍니다.
// 기본 25km 이내 3곳까지, 반환: [{place,km}]
export function nearbyDistricts(center,{limit=3,maxKm=25}={}){
  if(!Number.isFinite(center?.lat)||!Number.isFinite(center?.lon))return [];
  return districtCatalog.locations.filter(loc=>loc.id!==center.id).map(loc=>({place:loc,km:distanceKm(center,loc)})).filter(x=>x.km!==null&&x.km<=maxKm).sort((a,b)=>a.km-b.km).slice(0,limit);
}
// 읍·면·동을 날씨 DB(weather_location 표)에 등록합니다. 이미 있으면 건드리지 않고(INSERT OR IGNORE), sort는 5000부터라 다른 목록과 겹치지 않으며 national=0입니다.
export function installDongs(db){
  const insert=db.prepare('INSERT OR IGNORE INTO weather_location(id,zone,kma_name,nx,ny,lat,lon,sort,national) VALUES(?,?,?,?,?,?,?,?,0)');
  for(const [index,place] of dongPlaces.entries())insert.run(place.id,place.zone,place.kmaName,place.nx,place.ny,place.lat,place.lon,5000+index);
}
