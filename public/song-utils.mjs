// public/song-utils.mjs — 신청곡·킵 관련 순수 함수(링크 해석, 영상 id, 킵 묶기)
// 서버와 브라우저 양쪽에서 씁니다. 서버 API 호출 없음. 연결: playback.mjs, app.js
// YouTube 주소(https 만, 계정·포트가 붙은 주소 제외)에서 11자리 영상 id 를 꺼냅니다. 형식이 다르면 null.
// 보안 규칙: https 만 허용, 사용자명·비밀번호·포트가 있는 주소는 거부(위장 주소 방지). 허용 형태: youtu.be/<id>, youtube.com/watch?v=<id>, /shorts|/live|/embed/<id>. id 는 영문·숫자·_- 11자만 통과합니다.
export function youtubeId(value){
  try{
    // new URL(문자열) 은 주소를 protocol/hostname/pathname 등으로 나눠 줍니다. 주소 형식이 아니면 예외를 던지므로 try/catch 로 감싸 null 을 돌려줍니다.
    const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.port)return null;
    // parts: 경로를 '/' 로 쪼개고 빈 조각(filter(Boolean))을 뺀 배열. 예) '/shorts/abc' -> ['shorts','abc']
    const host=u.hostname.toLowerCase(),parts=u.pathname.split('/').filter(Boolean);
    let id;
    // 짧은 주소 youtu.be/<id>: 경로 조각이 정확히 1개일 때만 id 로 인정합니다.
    if(host==='youtu.be')id=parts.length===1?parts[0]:null;
    else if(['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com','www.youtube-nocookie.com'].includes(host))
      // /watch?v=<id> 는 쿼리의 v 값을, /shorts|/live|/embed/<id> 는 경로의 두 번째 조각을 id 후보로 씁니다(삼항 연산자 중첩).
      id=u.pathname==='/watch'?u.searchParams.get('v'):['shorts','live','embed'].includes(parts[0])&&parts.length===2?parts[1]:null;
    // 정규식: 영문 대소문자·숫자·_·- 가 정확히 11자(^~$)여야 통과. id 가 null 이면 ''(빈 문자열)로 검사해 실패시킵니다.
    return /^[A-Za-z0-9_-]{11}$/.test(id||'')?id:null;
  }catch{return null;}
}
// 곡 정보를 읽어 YouTube에서 같은 곡을 찾아 재생하는 음원 서비스입니다(서버의 music-links.mjs).
// 다른 음악 서비스(멜론·스포티파이 등) 이름. 링크만으로는 재생할 수 없어 '곡 정보를 읽지 못했다'는 안내에 씁니다.
export const MUSIC_PLATFORMS={melon:'멜론',spotify:'스포티파이',apple:'애플뮤직',genie:'지니',bugs:'벅스'};
// 지원하는 음악 서비스별 허용 호스트(정확히 일치해야 함, 하위 도메인 자동 허용 아님). 새 도메인은 여기에 추가합니다.
const MUSIC_HOSTS={
  melon:['melon.com','www.melon.com','m.melon.com','m2.melon.com','m.app.melon.com','kko.to','kko.kakao.com'],
  spotify:['open.spotify.com','spotify.link'],
  apple:['music.apple.com','geo.music.apple.com','itunes.apple.com'],
  genie:['genie.co.kr','www.genie.co.kr','m.genie.co.kr'],
  bugs:['bugs.co.kr','music.bugs.co.kr','m.bugs.co.kr'],
};
// 주소가 지원 음악 서비스 도메인이면 서비스 키를, 아니면 null.
export function musicPlatform(value){
  try{
    const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.port)return null;
    const host=u.hostname.toLowerCase();return Object.keys(MUSIC_HOSTS).find(key=>MUSIC_HOSTS[key].includes(host))||null;
  }catch{return null;}
}
// 링크 형식 오류 안내 문구에 쓰는 지원 서비스 목록(MUSIC_PLATFORMS 와 함께 맞추세요).
const LINK_HELP='YouTube·멜론·스포티파이·애플뮤직·지니·벅스';
// 신청곡 입력(제목 또는 링크+제목)을 {title,videoId}로 해석합니다. 링크는 한 개만, 제목은 150자 이내.
// 반환: 링크가 없으면 {title:입력 전체, videoId:null}(제목으로 나중에 YouTube 검색). 링크가 YouTube 면 링크를 뺀 나머지가 제목(없으면 'YouTube · id').
// 멜론 등 다른 서비스 링크는 재생용 id 를 알 수 없어 '제목으로 신청하라'는 오류를 던집니다. 오류 문구는 그대로 채팅/화면에 표시됩니다.
export function parseSongRequest(text){
  // 정규식 /https?:\/\/\S+/g : 'http' 또는 'https' + '://' + 공백이 아닌 글자 연속(\S+) 을 전부(g) 찾습니다. 하나도 없으면 match 가 null 이라 ||[] 로 빈 배열로 바꿉니다.
  const urls=text.match(/https?:\/\/\S+/g)||[];
  if(!urls.length)return {title:text,videoId:null};
  if(urls.length!==1)throw Error('음악 링크는 한 곡에 하나만 입력하세요.');
  const videoId=youtubeId(urls[0]);
  if(!videoId){
    const platform=musicPlatform(urls[0]);
    if(platform)throw Error(`${MUSIC_PLATFORMS[platform]} 링크에서 곡 정보를 읽지 못했습니다. "!신청곡 가수 - 제목"으로 신청해 주세요.`);
    throw Error(`지원하는 HTTPS ${LINK_HELP} 곡 링크를 입력하세요.`);
  }
  // 링크만 입력했다면 제목이 비므로 기본 제목을 만들고, 제목 길이 제한(150자)은 링크가 있는 경우에만 여기서 검사합니다.
  const title=text.replace(urls[0],'').trim()||`YouTube · ${videoId}`;
  if(title.length>150)throw Error('곡 제목은 150자 이내로 입력하세요.');
  return {title,videoId};
}
// 곡에서 재생할 YouTube 영상 id 를 구합니다(저장된 videoId, 없으면 제목 속 링크).
// song 이 없어도(null/undefined) 오류 없이 계산됩니다.
export function songVideoId(song){return song?.videoId||youtubeId(song?.title);}
// 킵(보관) 곡 이름을 앞뒤 공백 제거·NFC 정규화해 같은 곡을 같게 비교합니다.
// 숫자 등이 와도 문자열로 바꿉니다. NFC 정규화는 한글 자모 조합 방식이 달라 같은 글자가 다르게 비교되는 문제를 막습니다.
export const keepName=value=>String(value).trim().normalize('NFC');
// 킵 만료 문구: 이번 달 마지막 날 23:59:59(한국 시간).
// ms 는 UTC 기준 밀리초(기본 현재). 한국 시간은 UTC+9 이므로 9시간을 더한 뒤 UTC getter 로 연/월을 읽고, Date.UTC(year,month,0) 로 그 달의 마지막 날짜를 구합니다.
export function keepExpiryLabel(ms=Date.now()){
  // 9*3600000 = 9시간(ms). 3600000ms = 1시간. Date.UTC(year,month,0) 에서 day 0 은 '전달의 마지막 날'을 뜻하므로, month 가 1~12 이면 그 달의 마지막 날이 됩니다.
  // padStart(2,'0') 는 한 자리 숫자 앞에 0 을 채웁니다(3 -> '03').
  const date=new Date(ms+9*3600000),year=date.getUTCFullYear(),month=date.getUTCMonth()+1;
  const day=new Date(Date.UTC(year,month,0)).getUTCDate();
  return `${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')} 23:59:59 (한국 시간)`;
}
// 킵 목록을 곡 이름별 {name,count} 로 묶습니다.
// 같은 이름(정규화 후)의 킵을 합쳐 개수를 셉니다. 입력 순서(처음 등장한 순)를 유지합니다.
// (Map 은 '이름 -> 개수' 사전입니다. [...counts] 는 [이름,개수] 쌍의 배열로 펼치고, map 으로 {name,count} 객체로 바꿉니다.)
export function groupKeeps(keeps=[]){const counts=new Map();for(const raw of keeps){const name=keepName(raw);counts.set(name,(counts.get(name)||0)+1);}return [...counts].map(([name,count])=>({name,count}));}
