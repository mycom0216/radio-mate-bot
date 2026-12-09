// [youtube-search.mjs] 곡 제목(예: "가수 - 제목")으로 YouTube Data API v3를 검색해 "재생 가능한 영상 ID(11자)"를 찾아 줍니다.
//  주요 export: YouTubeSearch (find(query) → videoId 문자열)
//  외부 API: https://www.googleapis.com/youtube/v3/search (키는 헤더 X-Goog-Api-Key로 보내며 URL에 넣지 않습니다. 환경변수 YOUTUBE_API_KEY)
//  호출 방식: 1건만(maxResults=1), 외부 사이트에서 퍼 가기 가능(videoEmbeddable·videoSyndicated)한 영상만, 10초 타임아웃.
//  캐시: 같은 검색어는 1시간 동안 메모리에 보관(최대 500개)하고, 같은 검색어가 동시에 들어오면 요청을 하나로 합칩니다(pending).
//  실패 시: 키가 없거나 403(권한·일일 한도)·결과 없음이면 사용자가 YouTube 링크를 직접 연결하도록 안내하는 예외를 던집니다.
//    (검색 1번이 할당량을 크게 쓰므로 캐시가 중요합니다.)
//  연결: 신청곡 등록 흐름이 이 클래스를 호출하며, 음원 링크 해석은 music-links.mjs가 맡아 "가수 - 제목"을 만들어 넘깁니다.
export class YouTubeSearch {
  //  key: API 키, fetcher/now: 테스트에서 가짜 fetch·시간을 주입하기 위한 자리입니다.
  //  cache: 검색어 → {id,expires}, pending: 진행 중인 검색 Promise(중복 호출 방지).
  constructor({key='',fetcher=fetch,now=Date.now}={}){Object.assign(this,{key,fetcher,now});this.cache=new Map();this.pending=new Map();}
  //  입력 검증 → 캐시 확인 → 진행 중 요청 합치기 → 새 검색 순서입니다. 150자 제한은 비정상적으로 긴 검색어로 할당량을 쓰는 것을 막습니다.
  async find(query){
    query=String(query).trim();if(!query||query.length>150)throw Error('곡 제목은 1~150자로 입력하세요.');
    if(!this.key)throw Error('제목 자동 검색에는 서버의 YOUTUBE_API_KEY 설정이 필요합니다. YouTube에서 곡을 검색한 뒤 영상 링크를 연결해 주세요.');
    const cached=this.cache.get(query);if(cached&&cached.expires>this.now())return cached.id;
    if(this.pending.has(query))return this.pending.get(query);
    const task=(async()=>{
      const params=new URLSearchParams({part:'snippet',type:'video',q:query,maxResults:'1',videoEmbeddable:'true',videoSyndicated:'true'});
      const res=await this.fetcher(`https://www.googleapis.com/youtube/v3/search?${params}`,{headers:{'X-Goog-Api-Key':this.key},signal:AbortSignal.timeout(10000)});
      if(!res.ok)throw Error(res.status===403?'YouTube 검색 권한 또는 일일 한도를 확인하세요. 영상 링크로도 연결할 수 있습니다.':'YouTube 검색에 실패했습니다. 잠시 후 다시 시도하거나 영상 링크를 연결하세요.');
      //  영상 ID는 항상 11자(영문·숫자·_-)이므로 형식이 맞지 않으면 엉뚱한 값을 재생하지 않도록 거절합니다.
      const id=(await res.json()).items?.[0]?.id?.videoId;
      if(!/^[\w-]{11}$/.test(id||''))throw Error('재생 가능한 검색 결과가 없습니다. 영상 링크를 직접 연결하세요.');
      //  캐시가 500개를 넘으면 가장 먼저 들어온 항목부터 지웁니다(Map은 삽입 순서를 기억).
      if(this.cache.size>=500)this.cache.delete(this.cache.keys().next().value);
      this.cache.set(query,{id,expires:this.now()+3600000});return id;
    })();this.pending.set(query,task);try{return await task;}finally{this.pending.delete(query);}
  }
}
