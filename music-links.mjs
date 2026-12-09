// [music-links.mjs] 멜론·스포티파이·애플뮤직·지니·벅스의 "곡 링크"에서 "가수 - 제목" 문자열을 읽어 주는 모듈입니다.
//  주요 export: MusicLinkResolver(resolve(url) → {platform,title}), decodeHtml, metaContent, songTitle
//  외부 요청: 각 음원 서비스의 곡 페이지(HTML의 og:title 메타 태그), 스포티파이 oEmbed·임베드 페이지, 애플 iTunes lookup API.
//    키·로그인이 필요 없는 공개 정보만 읽으며, 요청마다 8초 타임아웃·본문 최대 1.5MB(MAX_BYTES)로 제한합니다.
//  보안: public/song-utils.mjs의 musicPlatform()이 "허용된 음원 서비스 주소"로 판별한 URL만 요청하고, 리디렉션도 매번 같은 서비스인지
//    다시 확인하며 최대 4번까지만 따라갑니다(임의 주소로 서버가 요청을 보내는 SSRF 방지).
//  캐시: 같은 링크는 6시간 메모리 캐시(최대 500개). 실패하면 예외 메시지로 사용자에게 안내합니다.
//  연결: 여기서 얻은 "가수 - 제목"으로 youtube-search.mjs가 실제 재생할 YouTube 영상을 찾습니다
//    (전곡 재생은 청취자 본인 로그인이 필요해 방송 플레이어에서 쓸 수 없기 때문입니다).
import {musicPlatform,MUSIC_PLATFORMS} from './public/song-utils.mjs';
// 멜론·스포티파이·애플뮤직·지니·벅스 곡 링크에서 "가수 - 제목"을 읽습니다. 재생은 기존처럼 YouTube에서 같은 곡을 찾아 합니다
// (각 서비스의 전곡 재생은 청취자 본인 계정 로그인이 필요해 방송 플레이어에서 쓸 수 없습니다).
// 정해진 음원 서비스 주소만 요청하며, 리디렉션도 같은 서비스 주소로 이어질 때만 따라갑니다.
//  일부 서비스는 봇처럼 보이는 요청(기본 User-Agent)을 막으므로 일반 브라우저 UA로 요청합니다.
const UA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36';
//  응답 본문 최대 크기(약 1.5MB). 곡 정보는 HTML 앞부분 메타 태그에 있어 이 정도면 충분하고, 거대한 응답으로 메모리를 쓰지 않게 합니다.
const MAX_BYTES=1500000;
//  HTML 엔티티를 문자로 되돌립니다. 예: "Tom &amp; Jerry" → "Tom & Jerry", "&#39;" / "&#x27;" → "'", 범위 밖 코드는 원문 그대로 둡니다.
//  마지막 replace는 JS 문자열 안에 남은 \' 를 ' 로 바꿉니다.
export function decodeHtml(text){
  return String(text).replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|#39);/gi,(m,e)=>{
    const k=e.toLowerCase();if(k==='amp')return '&';if(k==='lt')return '<';if(k==='gt')return '>';if(k==='quot')return '"';if(k==='apos'||k==='#39')return "'";
    const code=k.startsWith('#x')?parseInt(k.slice(2),16):parseInt(k.slice(1),10);return Number.isInteger(code)&&code>0&&code<0x110000?String.fromCodePoint(code):m;
  }).replace(/\\'/g,"'");
}
//  <meta property="og:title" content="..."> 처럼 property 또는 name이 일치하는 meta 태그의 content 값을 읽습니다(없으면 빈 문자열).
//  content의 따옴표 종류(' 또는 ")를 백레퍼런스(\1)로 맞춰 읽고, 엔티티를 풀어 줍니다.
export function metaContent(html,name){
  const re=new RegExp(`<meta[^>]+(?:property|name)=["']${name}["'][^>]*>`,'i'),tag=re.exec(html)?.[0];
  const content=tag&&/content=(["'])([\s\S]*?)\1/i.exec(tag)?.[2];return content?decodeHtml(content).trim():'';
}
//  연속 공백·줄바꿈을 한 칸으로 줄이고 앞뒤를 다듬습니다.
const clean=value=>String(value||'').replace(/\s+/gu,' ').trim();
//  "가수 - 제목" 문자열 생성. 가수가 없으면 제목만, 제목이 없으면 빈 문자열(=읽기 실패), 150자(YouTube 검색어 한도와 같음)까지만 사용합니다.
export function songTitle(artist,title){artist=clean(artist);title=clean(title);if(!title)return '';const text=artist?`${artist} - ${title}`:title;return text.length>150?text.slice(0,150).trim():text;}
//  platform 이름(melon·spotify·apple·genie·bugs)과 같은 이름의 메서드가 있어 resolve()가 this[platform](url)로 부릅니다.
export class MusicLinkResolver {
  constructor({fetcher=fetch,now=Date.now}={}){Object.assign(this,{fetcher,now});this.cache=new Map();}
  //  허용된 서비스 주소만 요청하고, 리디렉션은 같은 서비스 안에서 최대 4번까지 따라갑니다. (redirect:'manual'로 직접 따라가며 매번 검사)
  //  json=true면 Accept 헤더를 JSON으로 보냅니다. 반환: {url:최종 주소, body:본문 텍스트}
  // 허용된 서비스 주소만 요청하고, 리디렉션은 같은 서비스 안에서 최대 4번까지 따라갑니다.
  async get(url,platform,{json=false}={}){
    let current=String(url);
    for(let hop=0;hop<5;hop++){
      if(musicPlatform(current)!==platform)throw Error('음원 서비스 밖의 주소로 연결되는 링크입니다.');
      const res=await this.fetcher(current,{redirect:'manual',headers:{'User-Agent':UA,'Accept-Language':'ko-KR,ko;q=0.9,en;q=0.5',Accept:json?'application/json':'text/html,application/xhtml+xml'},signal:AbortSignal.timeout(8000)});
      if(res.status>=300&&res.status<400){const next=res.headers.get('location');if(!next)break;const target=new URL(next,current);
        // 멜론 모바일 주소는 http://www.melon.com으로 보내므로, 같은 서비스 주소일 때만 https로 바꿔 따라갑니다.
        if(target.protocol==='http:'&&!target.port){target.protocol='https:';}current=target.href;continue;}
      if(!res.ok)throw Error('음원 서비스에서 곡 정보를 받지 못했습니다.');
      const body=(await res.text()).slice(0,MAX_BYTES);return {url:current,body};
    }
    throw Error('음원 링크의 이동 경로를 확인하지 못했습니다.');
  }
  //  링크 하나를 해석하는 진입점. 지원하지 않는 서비스·곡 정보를 못 읽은 경우는 사용자에게 보일 한국어 예외를 던집니다.
  async resolve(url){
    const platform=musicPlatform(url);if(!platform)throw Error('지원하지 않는 음원 링크입니다.');
    const cached=this.cache.get(url);if(cached&&cached.expires>this.now())return cached.value;
    const title=await this[platform](url);
    if(!title)throw Error(`${MUSIC_PLATFORMS[platform]} 링크에서 곡 정보를 읽지 못했습니다.`);
    const value={platform,title};
    if(this.cache.size>=500)this.cache.delete(this.cache.keys().next().value);
    this.cache.set(url,{value,expires:this.now()+6*3600000});return value;
  }
  // 멜론 곡 페이지의 og:title은 "제목 - 가수" 형식입니다.
  async melon(url){
    const page=await this.get(url,'melon'),og=metaContent(page.body,'og:title');
    if(!og||!/songId=\d+/.test(page.url+metaContent(page.body,'og:url')))return '';
    const at=og.lastIndexOf(' - ');return at>0?songTitle(og.slice(at+3),og.slice(0,at)):songTitle('',og);
  }
  // 스포티파이: oEmbed로 곡명을, 임베드 페이지로 가수를 읽습니다. 단축 링크(spotify.link)는 먼저 원래 주소를 찾습니다.
  async spotify(url){
    let id=/\/track\/([A-Za-z0-9]{22})/.exec(new URL(url).pathname)?.[1];
    if(!id){const page=await this.get(url,'spotify');id=/\/track\/([A-Za-z0-9]{22})/.exec(page.url)?.[1]||/open\.spotify\.com\/(?:intl-[a-z-]+\/)?track\/([A-Za-z0-9]{22})/.exec(page.body)?.[1];}
    if(!id)throw Error('스포티파이 곡(트랙) 링크를 입력하세요. 앨범·플레이리스트 링크는 신청할 수 없습니다.');
    const track=`https://open.spotify.com/track/${id}`;
    const oembed=await this.get('https://open.spotify.com/oembed?url='+encodeURIComponent(track),'spotify',{json:true});
    let name='';try{name=JSON.parse(oembed.body).title||'';}catch{}
    let artist='';try{const embed=await this.get(`https://open.spotify.com/embed/track/${id}`,'spotify');const list=/"artists":(\[[^\]]*\])/.exec(embed.body)?.[1];if(list)artist=JSON.parse(list).map(a=>a.name).filter(Boolean).join(', ');}catch{}
    return songTitle(artist,name);
  }
  // 애플뮤직: 곡 번호(?i= 또는 /song/…/번호)로 iTunes 조회 API를 씁니다.
  async apple(url){
    const u=new URL(url),parts=u.pathname.split('/').filter(Boolean);
    const id=u.searchParams.get('i')||(parts.includes('song')?parts.at(-1):null);
    if(!/^\d{1,15}$/.test(id||''))throw Error('애플뮤직 곡 링크를 입력하세요. 앨범 전체·플레이리스트 링크는 신청할 수 없습니다.');
    const country=/^[a-z]{2}$/.test(parts[0]||'')?parts[0]:'kr';
    const res=await this.get(`https://itunes.apple.com/lookup?id=${id}&country=${country}`,'apple',{json:true});
    const song=JSON.parse(res.body).results?.find(x=>x.kind==='song'||x.wrapperType==='track');
    return song?songTitle(song.artistName,song.trackName):'';
  }
  // 지니·벅스 곡 페이지의 og:title은 "제목 / 가수" 형식입니다.
  async slashTitle(url,platform){
    const og=metaContent((await this.get(url,platform)).body,'og:title'),at=og.lastIndexOf(' / ');
    return at>0?songTitle(og.slice(at+3),og.slice(0,at)):'';
  }
  genie(url){return this.slashTitle(url,'genie');}
  bugs(url){return this.slashTitle(url,'bugs');}
}
