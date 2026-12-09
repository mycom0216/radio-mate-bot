// ==============================================================================
// song-deletion.mjs : 채팅으로 신청곡 삭제 (!삭제 [번호|곡명], !삭제 취소)
// ==============================================================================
// 사용 흐름
//   1) DJ가 "!삭제" -> 번호 매긴 목록을 보여 주고 2분(120000ms) 동안 "선택 대기" 상태(room.songDeletePrompt)
//   2) "!삭제 2" 또는 "!삭제 곡명 일부" -> 한 곡으로 확정되면 삭제 실행, 여러 곡이면 다시 안내, "!삭제 취소"로 중단
//   scope: 'queue'(신청 대기 목록, 기본) / 'previous'(이전곡·완료 목록)
// 안전장치: 목록이 안내 시점과 달라졌으면(순서가 바뀜 등) 번호가 엉뚱한 곡을 가리킬 수 있어 삭제하지 않고 새 번호를 다시 안내.
// 방 상태: room.songDeletePrompt {actor,scope,ids,expires}, room.songSelection, room.songs/previous/songHistory
// 호출 위치: core.mjs 의 !삭제 처리. 실제 삭제는 song-queue.mjs 의 purge 동작에 위임.
import {applySongAction} from './song-queue.mjs';
// 곡명 비교 키(NFKC, 소문자, 공백 제거).
const key=value=>String(value||'').normalize('NFKC').toLocaleLowerCase('ko-KR').replace(/\s+/gu,'');
// 삭제 후보 곡 목록. scope 가 previous 면 직전곡+완료 이력, 아니면 대기열. 같은 id 는 한 번만(Map 으로 중복 제거).
export function deletionCandidates(room,scope){
 const songs=scope==='previous'?[room.previous,...(room.songHistory||[])].filter(Boolean):room.songs;
 return [...new Map(songs.map(song=>[song.id,song])).values()];
}
// 번호 목록 안내문을 만들고 선택 대기 상태를 저장. 후보가 없으면 상태를 지우고 "비어 있습니다" 안내. 목록에는 앞 4곡만 보여 줌(제목 24자 제한, 채팅 길이 제한 대응).
function prompt(room,actor,scope,now,intro='삭제할 곡 번호 또는 가수·곡명을 입력하세요.'){
 const songs=deletionCandidates(room,scope);
 if(!songs.length){delete room.songDeletePrompt;delete room.songSelection;return `${scope==='previous'?'이전곡·완료':'신청 대기'} 목록이 비어 있습니다.`;}
 room.songDeletePrompt={actor,scope,ids:songs.map(song=>song.id),expires:now+120000};
 return `${intro}\n${scope==='previous'?'이전곡·완료':'신청 대기'} ${songs.length}곡: ${songs.slice(0,4).map((song,i)=>`${i+1}. ${[...song.title].slice(0,24).join('')}`).join(' / ')}\n1부터 선택 · !삭제 취소`;
}
// 반환 {text, stopped?}. stopped 는 "재생 중이던 곡이 삭제되어 재생이 멈췄는지"(호출 쪽이 후속 처리를 하도록).
// 입력 해석: 숫자 -> 목록 번호(1부터) / 그 외 -> 곡명(정확히 같은 곡 우선, 없으면 포함 검색). 일치가 정확히 1곡일 때만 삭제.
// 같은 사람(actor)의 2분 안 선택 대기 상태일 때만 이전 scope 를 이어받음.
export function deleteSongCommand(room,actor,input,scope,now){
 const arg=String(input||'').trim();
 if(arg==='취소'){delete room.songDeletePrompt;return {text:'신청곡 삭제 선택을 취소했습니다.'};}
 const pending=room.songDeletePrompt;
 const active=pending?.actor===actor&&pending.expires>now;
 scope=scope||(active?pending.scope:room.songSelection?.kind==='previous'?'previous':'queue');
 if(!arg)return {text:prompt(room,actor,scope,now)};
 const songs=deletionCandidates(room,scope);
 if(active&&pending.scope===scope&&JSON.stringify(pending.ids)!==JSON.stringify(songs.map(song=>song.id)))return {text:prompt(room,actor,scope,now,'목록이 변경되어 삭제하지 않았습니다. 새 번호를 확인하세요.')};
 let matches;
 if(/^\d+$/u.test(arg)){
   const index=Number(arg)-1;matches=Number.isSafeInteger(index)&&index>=0&&index<songs.length?[songs[index]]:[];
 }else{
   const query=key(arg),exact=songs.filter(song=>key(song.title)===query);matches=exact.length?exact:songs.filter(song=>query&&key(song.title).includes(query));
 }
 if(matches.length!==1)return {text:prompt(room,actor,scope,now,matches.length?'여러 곡이 일치합니다. 번호나 더 긴 곡명을 입력하세요.':'일치하는 곡이 없습니다. 목록의 번호나 곡명을 확인하세요.')};
 const song=matches[0],currentId=room.current?.id;
 applySongAction(room,{action:'purge',id:song.id,expectedQueueRevision:room.queueRevision||0},now);
 return {text:`신청곡 삭제: ${song.title} · 대기·이전곡·완료 기록에서 제거했습니다. 남은 대기 ${room.songs.length}곡 (1번부터).`,stopped:!!currentId&&!room.current};
}
