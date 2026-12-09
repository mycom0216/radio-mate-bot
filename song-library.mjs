// ==============================================================================
// song-library.mjs : "제목 -> 유튜브 영상 ID" 방별 기억
// ==============================================================================
// DJ가 한 번 고른 영상을 같은 제목의 다음 신청곡에도 재사용하기 위한 작은 저장소.
//   room.songLibrary = [{title, videoId}] (최신순, 최대 300개)  - 방마다 별도라 다른 방송의 선택과 섞이지 않음
// 호출 위치: core.mjs (savedSongVideo: 신청 시 영상 자동 연결, rememberSongVideo: DJ가 영상을 고를 때 저장)
import {songVideoId} from './public/song-utils.mjs';
// 비교용 키: 호환 문자 통일(NFKC) + 소문자 + 공백/하이픈/대시 제거. 표시용 제목은 바꾸지 않습니다.
// 예: "Love - Dive" 와 "lovedive" 는 같은 키.
// 제목 비교용 키만 정규화하고 표시용 제목은 보존한다. 호환 문자, 대소문자, 공백·대시 때문에 동일 제목 조회가 어긋나는 것을 줄인다.
const key=title=>String(title||'').normalize('NFKC').toLocaleLowerCase('ko').replace(/[\s\-–—]+/g,'');
// 같은 제목의 저장된 영상 ID(11자 유튜브 ID)를 찾아 반환, 없으면 null.
// 탐색 순서: 현재곡 -> 대기열 -> 직전곡 -> 라이브러리. ID 형식이 올바른 항목만 대상.
export function savedSongVideo(room,title){
  const query=key(title);if(!query)return null;
  const saved=[room.current,...(room.songs||[]),room.previous,...(room.songLibrary||[])].find(song=>song&&key(song.title)===query&&/^[\w-]{11}$/.test(songVideoId(song)||''));
  return saved?songVideoId(saved):null;
}
// 제목-영상 연결 저장. videoId 가 11자 영문/숫자/_/- 형식이 아니면 Error. 같은 제목의 기존 항목은 교체하고 앞에 추가, 300개 초과분은 버림.
export function rememberSongVideo(room,song,videoId){
  if(!/^[\w-]{11}$/.test(videoId||''))throw Error('올바른 영상 ID가 필요합니다.');
  // 이 방의 제목별 최신 연결만 보관하며 앞에 추가한 뒤 길이를 제한한다. 방마다 별도 목록이라 다른 방송에서 선택한 영상이 섞이지 않는다.
  room.songLibrary=[{title:song.title,videoId},...(room.songLibrary||[]).filter(x=>key(x.title)!==key(song.title))].slice(0,300);
}
