// 읍·면·동 단위 지역 찾기와 근처 지점 계산.
// weather-dongs.json은 기상청 날씨누리 행정구역(3,566개 읍·면·동, 동네예보 격자 nx·ny, 대표 좌표)이며 tools/build-dong-catalog.mjs로 만듭니다.
import dongData from './weather-dongs.json' with {type:'json'};
import {districtCatalog} from './weather-districts.mjs';

const PROVINCE_SHORT={'서울특별시':'서울','부산광역시':'부산','대구광역시':'대구','인천광역시':'인천','대전광역시':'대전','울산광역시':'울산','세종특별자치시':'세종','경기도':'경기','강원특별자치도':'강원','충청북도':'충북','충청남도':'충남','전북특별자치도':'전북','경상북도':'경북','경상남도':'경남','제주특별자치도':'제주','전남광주통합특별시':'전남광주'};
const PROVINCE_ALIASES={'강원도':'강원특별자치도','전라북도':'전북특별자치도','전북':'전북특별자치도','제주도':'제주특별자치도','광주':'전남광주통합특별시','광주광역시':'전남광주통합특별시','전남':'전남광주통합특별시','전라남도':'전남광주통합특별시','충북':'충청북도','충남':'충청남도','경북':'경상북도','경남':'경상남도','서울':'서울특별시','부산':'부산광역시','대구':'대구광역시','인천':'인천광역시','대전':'대전광역시','울산':'울산광역시','세종':'세종특별자치시','경기':'경기도','강원':'강원특별자치도'};

export const dongPlaces=dongData.rows.map(([province,sigungu,name,zone,nx,ny,lat,lon])=>({
  id:`${province} ${sigungu} ${name}`,province,sigungu,name,zone,kmaName:`${province} ${sigungu} ${name}`,nx,ny,lat,lon,level:'dong'
}));
const GWANGJU_GU=new Set(['동구','서구','남구','북구','광산구']);
const norm=value=>String(value||'').normalize('NFKC').replace(/\s+/gu,'');
const baseOf=name=>norm(name).replace(/[0-9·.]+/gu,'').replace(/제(?=동$)/u,'');
const sigunguKey=value=>norm(value).replace(/[시군구]/gu,'');
// 같은 시·군·구 이름을 쓰는 "수원시영통구" 같은 이름을 "수원영통"처럼 비교합니다.
const indexed=dongPlaces.map(place=>({place,nameKey:norm(place.name),baseKey:baseOf(place.name),sigunguKey:sigunguKey(place.sigungu),sigunguFull:norm(place.sigungu)}));

export function placeLabel(place){
  const province=PROVINCE_SHORT[place.province]||place.province;
  return place.level==='dong'?`${province} ${place.sigungu.replace(/시(?=\S)/u,'시 ')} ${place.name}`:place.id;
}
const provinceOf=token=>{
  const key=norm(token);if(!key)return null;
  const direct=Object.keys(PROVINCE_SHORT).find(name=>name===key||PROVINCE_SHORT[name]===key);
  return direct||PROVINCE_ALIASES[key]||null;
};
const looksLikeDong=token=>/[동읍면리가]$/u.test(norm(token))&&norm(token).length>=2;

// "서울 강남구 역삼동"·"역삼동"·"수원 영통구 광교1동"처럼 읍·면·동을 포함한 입력을 찾습니다.
// 시·도, 시·군·구 낱말은 좁히는 용도로만 쓰며, 읍·면·동 낱말이 어디에도 맞지 않으면 빈 배열(동 질의가 아님)입니다.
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
export function collapseDongs(rows){
  if(rows.length<2)return {place:rows[0]||null,others:[]};
  const first=rows[0];
  if(rows.every(row=>row.province===first.province&&row.sigungu===first.sigungu&&baseOf(row.name)===baseOf(first.name)))return {place:first,others:rows.slice(1).map(row=>row.name)};
  return {place:null,others:[],ambiguous:rows};
}

const rad=value=>value*Math.PI/180;
export function distanceKm(a,b){
  if(![a?.lat,a?.lon,b?.lat,b?.lon].every(Number.isFinite))return null;
  const dLat=rad(b.lat-a.lat),dLon=rad(b.lon-a.lon),h=Math.sin(dLat/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dLon/2)**2;
  return 6371*2*Math.asin(Math.min(1,Math.sqrt(h)));
}
export const distanceText=km=>km===null||km===undefined?'':km<1?`${Math.max(1,Math.round(km*100)*10)}m`:`${km<10?km.toFixed(1):Math.round(km)}km`;

// 기준 지점과 "동네예보 격자가 다른" 가까운 지점들. 같은 5km 격자는 예보값이 같아서 근처로 보여 줘도 새 정보가 없습니다.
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
export function nearbyDistricts(center,{limit=3,maxKm=25}={}){
  if(!Number.isFinite(center?.lat)||!Number.isFinite(center?.lon))return [];
  return districtCatalog.locations.filter(loc=>loc.id!==center.id).map(loc=>({place:loc,km:distanceKm(center,loc)})).filter(x=>x.km!==null&&x.km<=maxKm).sort((a,b)=>a.km-b.km).slice(0,limit);
}
export function installDongs(db){
  const insert=db.prepare('INSERT OR IGNORE INTO weather_location(id,zone,kma_name,nx,ny,lat,lon,sort,national) VALUES(?,?,?,?,?,?,?,?,0)');
  for(const [index,place] of dongPlaces.entries())insert.run(place.id,place.zone,place.kmaName,place.nx,place.ny,place.lat,place.lon,5000+index);
}
