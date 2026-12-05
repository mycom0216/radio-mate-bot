import {songVideoId} from './public/song-utils.mjs';
// 제목 비교용 키만 정규화하고 표시용 제목은 보존한다. 호환 문자, 대소문자, 공백·대시 때문에 동일 제목 조회가 어긋나는 것을 줄인다.
const key=title=>String(title||'').normalize('NFKC').toLocaleLowerCase('ko').replace(/[\s\-–—]+/g,'');
export function savedSongVideo(room,title){
  const query=key(title);if(!query)return null;
  const saved=[room.current,...(room.songs||[]),room.previous,...(room.songLibrary||[])].find(song=>song&&key(song.title)===query&&/^[\w-]{11}$/.test(songVideoId(song)||''));
  return saved?songVideoId(saved):null;
}
export function rememberSongVideo(room,song,videoId){
  if(!/^[\w-]{11}$/.test(videoId||''))throw Error('올바른 영상 ID가 필요합니다.');
  // 이 방의 제목별 최신 연결만 보관하며 앞에 추가한 뒤 길이를 제한한다. 방마다 별도 목록이라 다른 방송에서 선택한 영상이 섞이지 않는다.
  room.songLibrary=[{title:song.title,videoId},...(room.songLibrary||[]).filter(x=>key(x.title)!==key(song.title))].slice(0,300);
}
