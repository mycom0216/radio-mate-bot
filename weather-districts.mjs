// [weather-districts.mjs] 전국 시·군·구(약 257곳) 날씨 지역 목록을 찾는 모듈입니다.
// 데이터: weather-districts.json — 기상청 지역 목록의 시·군·구와 특수지점의 동네예보 격자(nx,ny)·대표 좌표·중기예보 코드 등.
// (locations 배열, sourcePage·retrievedAt 메타데이터 포함)
// 주요 export: districtCatalog, districtLabel(표시 이름), selectDistricts(입력 → 후보 목록), districtPage(페이지 나누기), installDistricts(DB에 등록)
// 연결: lifestyle.mjs가 "!날씨 서울 강남구"처럼 시·도 대표 지점이 아닌 지역을 찾을 때와 전국 지역별 예보 페이지에 사용하며,
// 읍·면·동 단위는 weather-places.mjs가 맡습니다. 외부 요청·캐시는 없는 순수 조회입니다.
import catalog from './weather-districts.json' with {type:'json'};
export const districtCatalog=catalog;
// 시·도 정식 이름 → 채팅에서 쓰는 짧은 이름. 광주·전남은 2026년 통합으로 '전남광주통합특별시' 한 코드 아래에 있어 '전남광주'로 줄입니다.
const shortNames={'서울특별시':'서울','부산광역시':'부산','대구광역시':'대구','인천광역시':'인천','대전광역시':'대전','울산광역시':'울산','세종특별자치시':'세종','경기도':'경기','강원특별자치도':'강원','충청북도':'충북','충청남도':'충남','전북특별자치도':'전북','전남광주통합특별시':'전남광주','경상북도':'경북','경상남도':'경남','제주특별자치도':'제주'};
// 화면·채팅에 보여 줄 이름. 예: '서울특별시 강남구' → '서울 강남구', '경기도 수원시영통구' → '경기 수원시 영통구'(시 뒤에 붙은 구 앞에 공백).
export const districtLabel=loc=>loc.id.replace(loc.province,shortNames[loc.province]||loc.province).replace(/시(?=\S)/gu,'시 ');
// 비교용 정규화 키. 정식 이름을 짧은 이름으로 줄이고 공백을 없애고, 이름 중간의 '시'를 지워 "수원시영통구"와 "수원영통구"를 같은 키로 만듭니다.
// 예: key('경기도 수원시 영통구') → '경기수원영통구'
const key=value=>{let text=String(value||'').normalize('NFKC').replace(/광주광역시/g,'전남광주').replace(/전라남도/g,'전남광주');for(const [long,short] of Object.entries(shortNames))text=text.replaceAll(long,short);return text.replace(/강원도/g,'강원').replace(/전라북도/g,'전북').replace(/\s/gu,'').replace(/시(?=.)/gu,'');};
// 통합 시·도 안에서 광주광역시에 해당하는 구(동·서·남·북·광산). 나머지는 전남의 시·군입니다.
const gwangjuDistricts=new Set(['동구','서구','남구','북구','광산구']);
// 입력 문자열로 시·군·구 후보 목록을 찾습니다. 비어 있거나 '전국'이면 전체 목록입니다.
// 찾는 순서(앞 단계에서 찾으면 멈춤): ① 전체 이름/표시 이름이 정확히 일치 → ② 시·도 이름이거나 앞부분이 일치하거나 구 이름만 일치
// → ③ '광주'·'전남' 특수 처리 → ④ 끝의 시·군·구를 빼거나 구 이름만 쓴 입력("통영", "분당구")으로 느슨하게 일치.
// 여러 곳이 나올 수 있으며(예: '중구'), 호출한 쪽이 후보를 보여 주고 시·도를 함께 입력하게 안내합니다.
export function selectDistricts(region=''){
 const raw=String(region||'').trim(),query=key(raw);if(!query||/^(전국|전체|대한민국)$/u.test(query))return catalog.locations;
 const aliases=raw.replace(/^광주(?=\s|[동서남북광])/u,'전남광주').replace(/^전남(?=\s)/u,'전남광주'),target=key(aliases);
 let rows=catalog.locations.filter(loc=>key(loc.id)===target||key(districtLabel(loc))===target);
 if(!rows.length)rows=catalog.locations.filter(loc=>key(loc.province)===target||key(loc.id).startsWith(target)||key(loc.name)===target);
 if(raw==='광주')rows=catalog.locations.filter(loc=>loc.province==='전남광주통합특별시'&&gwangjuDistricts.has(loc.name));
 if(raw==='전남')rows=catalog.locations.filter(loc=>loc.province==='전남광주통합특별시'&&!gwangjuDistricts.has(loc.name));
 // '통영'·'울릉'·'경기 수원시'처럼 끝의 시·군·구를 빼거나 덧붙여 쓴 입력, '분당구'처럼 구 이름만 쓴 입력도 찾습니다.
 // 위에서 이미 찾은 경우에는 건드리지 않아서 기존 결과가 달라지지 않습니다.
 if(!rows.length&&target.length>=2){
  const bare=target.replace(/[시군구]$/u,'');
  if(bare.length>=2){
   rows=catalog.locations.filter(loc=>key(loc.name).replace(/[시군구]$/u,'')===bare);
   if(!rows.length)rows=catalog.locations.filter(loc=>key(loc.id).startsWith(bare));
  }
  if(!rows.length&&target.length>=3)rows=catalog.locations.filter(loc=>key(loc.name).endsWith(target));
 }
 return rows;
}
// 후보 목록을 pageSize개씩 나눈 한 페이지. 페이지·크기가 올바르지 않거나(최대 24) 지역을 못 찾으면 한국어 예외를 던집니다.
export function districtPage(region='',page=1,pageSize=12){
 if(!Number.isSafeInteger(page)||page<1||!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>24)throw Error('지역 페이지·조회 개수를 확인해주세요.');
 const all=selectDistricts(region);if(!all.length)throw Error('지역을 찾지 못했어요. 시·도와 시·군·구를 함께 입력해주세요. 예: 서울 강남구');
 const pages=Math.ceil(all.length/pageSize);if(page>pages)throw Error(`지역 목록은 1~${pages}페이지입니다.`);
 return {locations:all.slice((page-1)*pageSize,page*pageSize),total:all.length,page,pages,pageSize};
}
// 지역 목록을 날씨 DB(weather_location 표)에 등록합니다. INSERT OR IGNORE라 이미 있으면 건드리지 않으며,
// sort는 1000부터 시작해 시·도 대표 지점(0~)·동 단위(5000~)와 겹치지 않게 합니다. national=0이라 "전국" 목록(17곳)에는 포함되지 않습니다.
export function installDistricts(db){
 const insert=db.prepare('INSERT OR IGNORE INTO weather_location(id,zone,kma_name,nx,ny,lat,lon,sort,national) VALUES(?,?,?,?,?,?,?,?,0)');
 for(const [index,loc] of catalog.locations.entries())insert.run(loc.id,loc.zone,loc.kmaName,loc.nx,loc.ny,loc.lat,loc.lon,1000+index);
}
