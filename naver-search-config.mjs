// [naver-search-config.mjs] 네이버 지역 검색(맛집·카페·여행 시설 조회)의 요청 URL과 인증 헤더를 만드는 작은 모듈입니다.
//  주요 export: naverSearchRequest({provider,clientId,clientSecret,query,display}) → {url,headers}
//  외부 API: 네이버 지역 검색. provider에 따라 두 가지 주소를 씁니다.
//    - 'hub'(기본, 신규 신청): NAVER API HUB(naverapihub.apigw.ntruss.com) + X-NCP-APIGW-API-KEY(-ID) 헤더
//    - 'legacy'(예전 개발자센터 키): openapi.naver.com + X-Naver-Client-Id/Secret 헤더
//  여기서는 요청을 "만들기만" 하고 실제 fetch·캐시·재시도·오류 문구는 lifestyle.mjs의 Lifestyle.json()이 맡습니다.
//  키 값은 인자로만 받아 헤더에 넣을 뿐, 로그나 오류 메시지에 남기지 않습니다(호출하는 쪽도 동일).
//  사용처: lifestyle.mjs(placeItems), travel.mjs(travelPlaces). provider 값은 환경변수 NAVER_SEARCH_PROVIDER에서 옵니다.
// New applications use NAVER API HUB; legacy credentials remain opt-in.
//  provider가 hub/legacy가 아니면 설정 실수이므로 바로 예외를 던집니다.
//  display=5: 검색 1번에 가져올 장소 수(지역 검색 API는 최대 5건까지만 줍니다).
export function naverSearchRequest({provider='hub',clientId,clientSecret,query,display=5}){
 if(!['hub','legacy'].includes(provider))throw Error('NAVER_SEARCH_PROVIDER는 hub 또는 legacy여야 합니다.');
 const url=new URL(provider==='hub'?'https://naverapihub.apigw.ntruss.com/search/v1/local':'https://openapi.naver.com/v1/search/local.json');
 //  sort:'random'은 지역 검색 API가 허용하는 정렬(random/comment) 중 기본 정확도 순서이며, start는 항상 1(지역 검색은 페이지 이동 불가).
 //  format:'json'은 hub 쪽에서만 필요한 파라미터입니다.
 url.search=new URLSearchParams({query,display:String(display),start:'1',sort:'random',...(provider==='hub'?{format:'json'}:{})});
 const headers=provider==='hub'?{'X-NCP-APIGW-API-KEY-ID':clientId,'X-NCP-APIGW-API-KEY':clientSecret}:{'X-Naver-Client-Id':clientId,'X-Naver-Client-Secret':clientSecret};
 return {url,headers};
}
