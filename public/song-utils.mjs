// public/song-utils.mjs — 신청곡·킵 관련 순수 함수(링크 해석, 영상 id, 킵 묶기)
// 서버와 브라우저 양쪽에서 씁니다. 서버 API 호출 없음. 연결: playback.mjs, app.js
// YouTube 주소(https 만, 계정·포트가 붙은 주소 제외)에서 11자리 영상 id 를 꺼냅니다. 형식이 다르면 null.
export function youtubeId(value){
  try{
    const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.port)return null;
    const host=u.hostname.toLowerCase(),parts=u.pathname.split('/').filter(Boolean);
    let id;
    if(host==='youtu.be')id=parts.length===1?parts[0]:null;
    else if(['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com','www.youtube-nocookie.com'].includes(host))
      id=u.pathname==='/watch'?u.searchParams.get('v'):['shorts','live','embed'].includes(parts[0])&&parts.length===2?parts[1]:null;
    return /^[A-Za-z0-9_-]{11}$/.test(id||'')?id:null;
  }catch{return null;}
}
// 곡 정보를 읽어 YouTube에서 같은 곡을 찾아 재생하는 음원 서비스입니다(서버의 music-links.mjs).
// 다른 음악 서비스(멜론·스포티파이 등) 이름. 링크만으로는 재생할 수 없어 '곡 정보를 읽지 못했다'는 안내에 씁니다.
export const MUSIC_PLATFORMS={melon:'멜론',spotify:'스포티파이',apple:'애플뮤직',genie:'지니',bugs:'벅스'};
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
const LINK_HELP='YouTube·멜론·스포티파이·애플뮤직·지니·벅스';
// 신청곡 입력(제목 또는 링크+제목)을 {title,videoId}로 해석합니다. 링크는 한 개만, 제목은 150자 이내.
export function parseSongRequest(text){
  const urls=text.match(/https?:\/\/\S+/g)||[];
  if(!urls.length)return {title:text,videoId:null};
  if(urls.length!==1)throw Error('음악 링크는 한 곡에 하나만 입력하세요.');
  const videoId=youtubeId(urls[0]);
  if(!videoId){
    const platform=musicPlatform(urls[0]);
    if(platform)throw Error(`${MUSIC_PLATFORMS[platform]} 링크에서 곡 정보를 읽지 못했습니다. "!신청곡 가수 - 제목"으로 신청해 주세요.`);
    throw Error(`지원하는 HTTPS ${LINK_HELP} 곡 링크를 입력하세요.`);
  }
  const title=text.replace(urls[0],'').trim()||`YouTube · ${videoId}`;
  if(title.length>150)throw Error('곡 제목은 150자 이내로 입력하세요.');
  return {title,videoId};
}
// 곡에서 재생할 YouTube 영상 id 를 구합니다(저장된 videoId, 없으면 제목 속 링크).
export function songVideoId(song){return song?.videoId||youtubeId(song?.title);}
// 킵(보관) 곡 이름을 앞뒤 공백 제거·NFC 정규화해 같은 곡을 같게 비교합니다.
export const keepName=value=>String(value).trim().normalize('NFC');
// 킵 만료 문구: 이번 달 마지막 날 23:59:59(한국 시간).
export function keepExpiryLabel(ms=Date.now()){
  const date=new Date(ms+9*3600000),year=date.getUTCFullYear(),month=date.getUTCMonth()+1;
  const day=new Date(Date.UTC(year,month,0)).getUTCDate();
  return `${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')} 23:59:59 (한국 시간)`;
}
// 킵 목록을 곡 이름별 {name,count} 로 묶습니다.
export function groupKeeps(keeps=[]){const counts=new Map();for(const raw of keeps){const name=keepName(raw);counts.set(name,(counts.get(name)||0)+1);}return [...counts].map(([name,count])=>({name,count}));}
