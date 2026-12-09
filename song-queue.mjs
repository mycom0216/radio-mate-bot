// ==============================================================================
// song-queue.mjs : 신청곡 대기열 상태 변경 로직 (대시보드/채팅/API 공용)
// ==============================================================================
// 방 상태 room(=r) 필드
//   room.songs          대기열(배열, 앞이 다음 곡)
//   room.current        지금 재생 중인 곡(없으면 null)
//   room.previous       직전 곡 (다시 재생 선택용)
//   room.songHistory    재생 완료 이력(최신순, 최대 100곡, completedAt 포함) -> 인기곡/최근 재생 경고에 사용
//   room.songSelection  DJ가 목록에서 "선택만 해 둔" 곡 {kind:'queue'|'previous', id}
//   room.songUndo       직전 삭제를 되돌리기 위한 정보 {song,index,expires,revision,currentId}
//   room.queueRevision  대기열 버전 번호. 바뀔 때마다 +1.
// 핵심 설계 - 낙관적 동시성 제어
//   여러 화면(대시보드 탭, 채팅 명령)이 같은 대기열을 동시에 조작할 수 있습니다. 그래서 요청에
//   expectedQueueRevision / expectedCurrentId 를 실어 보내고, 서버 상태와 다르면 409(충돌)로 거절해
//   "오래된 화면이 최신 목록을 덮어쓰는" 사고를 막습니다. 오류는 fail()이 status 가 붙은 Error 로 던집니다
//   (기본 400 = 잘못된 요청, 409 = 상태 충돌).
// 호출 위치: core.mjs 와 서버 API 가 applySongAction 을 호출, 곡이 변경되는 다른 코드는 touchQueue 로 버전을 올립니다.
// 상태 코드(status)가 붙은 오류를 던지는 도우미. 기본 400. 충돌은 409.
const fail=(message,status=400)=>{throw Object.assign(Error(message),{status});};
// 현재 곡을 "끝난 곡"으로 처리: previous 로 옮기고 songHistory 맨 앞에 completedAt 과 함께 추가(최대 100곡). 현재 곡이 없으면 아무것도 안 함.
// 주의: room.current 자체는 지우지 않으므로 호출한 뒤 쪽에서 새 값으로 바꿔야 합니다.
function complete(room,now){if(!room.current)return;room.previous=room.current;room.songHistory=[{...room.current,completedAt:now},...(room.songHistory||[])].slice(0,100);}
// 대기열 변경 시 버전 번호를 올리고 "삭제 되돌리기" 정보를 폐기. 되돌리기는 삭제 직후의 목록에서만 의미가 있기 때문입니다.
// 한도(안전한 정수 범위)를 넘으면 Error.
// 대기열의 어떤 변경이든 새 버전 번호를 만든다. 삭제 취소는 그 직후의 목록에만 의미가 있으므로 이후 변경에서 먼저 무효화한다.
export function touchQueue(room){
  const next=(room.queueRevision||0)+1;if(!Number.isSafeInteger(next))fail('대기열 변경 한도에 도달했습니다.');
  room.queueRevision=next;delete room.songUndo;
}
// (원문) 재생 중 곡/대기열/이력은 같은 곡의 서로 다른 시점입니다. 건너뛰기·종료는 대기열과 이력까지 함께 확인하세요.
// 재생 중 곡, 대기열, 재생 이력은 같은 곡을 서로 다른 시점에서 표현합니다.
// 건너뛰기나 종료를 읽을 때는 현재 곡이 비워지는지뿐 아니라 대기열과 이력의 다음 상태까지 같이 확인하세요.
// request.action 에 따라 대기열을 변경(반환값 없음, 실패 시 Error).
//   start    : 선택해 둔 곡이 있으면 그 곡 재생(큐 곡이면 select 로 위임, 이전곡이면 이전곡 재생). 없으면 현재 곡이 없을 때 대기열 첫 곡 재생.
//   select   : 대기열의 특정 곡(id)을 바로 재생(현재 곡은 완료 처리). revision 필수.
//   ended    : 재생이 끝남 알림. advance=true 면 다음 곡 자동 재생, false 면 멈춤. expectedCurrentId 필수.
//   next     : 현재 곡을 완료 처리하고 다음 곡으로.
//   finish   : 현재 곡만 완료 처리하고 멈춤.
//   purge    : 곡을 대기열/현재/이전/이력/라이브러리에서 모두 제거(같은 id·영상·정규화한 제목이면 같은 곡으로 봄).
//   remove   : 대기열에서 한 곡 삭제(5분 동안 undo 가능).
//   move     : 대기열에서 한 칸 위(-1)/아래(1)로 이동. revision 필수.
//   undo     : 마지막 삭제 복원. 5분 이내 + 그 뒤 대기열/현재곡 변경이 없을 때만(그렇지 않으면 409).
export function applySongAction(room,request,now=Date.now()){
  // (원문) 여러 화면이 동시에 조작하므로 버전과 현재곡을 먼저 비교하고, 오래된 요청은 거절.
  // 여러 화면이 동시에 조작할 수 있으므로 버전과 현재곡이 화면에서 본 상태와 맞는지 먼저 비교한다. 오래된 요청으로 최신 목록을 덮지 않는다.
  const {action}=request;
  if(request.expectedQueueRevision!==undefined&&(!Number.isSafeInteger(request.expectedQueueRevision)||request.expectedQueueRevision!==(room.queueRevision||0)))fail('다른 탭이나 채팅에서 대기열이 변경되었습니다. 새로고침 후 다시 확인하세요.',409);
  if(Object.hasOwn(request,'expectedCurrentId')&&request.expectedCurrentId!==(room.current?.id||null))fail('현재곡이 이미 변경되었습니다. 새로고침 후 확인하세요.',409);
  // (원문) move/undo 는 보던 순서에 의존하므로 revision 이 반드시 필요.
  // 이동과 되돌리기는 보던 대기열의 순서에 의존한다. 개정 번호를 요구해 이미 바뀐 순서에 오래된 작업을 적용하지 않는다.
  if(action==='move'||action==='undo')if(!Number.isSafeInteger(request.expectedQueueRevision))fail('최신 대기열 정보를 확인한 뒤 다시 시도하세요.',409);
  if(action==='start'&&room.songSelection){
    const selected=room.songSelection;
    if(selected.kind==='queue')return applySongAction(room,{...request,action:'select',id:selected.id,expectedQueueRevision:request.expectedQueueRevision??room.queueRevision??0},now);
    if(selected.kind!=='previous'||room.previous?.id!==selected.id)fail('선택한 이전곡이 변경되었습니다. 다시 선택하세요.',409);
    const song=room.previous;touchQueue(room);complete(room,now);room.current=song;delete room.songSelection;return;
  }
  if(action==='select'){
    if(!Number.isSafeInteger(request.expectedQueueRevision))fail('최신 대기열을 확인한 뒤 다시 시도하세요.',409);
    const index=room.songs.findIndex(s=>s.id===request.id);if(index<0)fail('신청곡이 이미 변경되었습니다.',409);
    touchQueue(room);complete(room,now);
    room.current=room.songs.splice(index,1)[0];delete room.songSelection;
  }else if(action==='start'){
    if(room.current)return;
    if(!room.songs.length)fail('대기 중인 신청곡이 없습니다.');
    touchQueue(room);room.current=room.songs.shift();
  }else if(action==='ended'){
    if(!room.current||typeof request.expectedCurrentId!=='string')fail('현재곡이 이미 변경되었습니다. 새로고침 후 확인하세요.',409);
    if(typeof request.advance!=='boolean')fail('자동 전환 여부를 확인하세요.');
    touchQueue(room);complete(room,now);room.current=request.advance?(room.songs.shift()||null):null;delete room.songSelection;
  }else if(action==='next'){
    if(!room.songs.length)fail('대기 중인 신청곡이 없습니다.');
    touchQueue(room);complete(room,now);room.current=room.songs.shift();delete room.songSelection;
  }else if(action==='finish'){
    if(!room.current)fail('현재 재생 중인 곡이 없습니다.');
    touchQueue(room);complete(room,now);room.current=null;delete room.songSelection;
  }else if(action==='purge'){
    const all=[...room.songs,room.current,room.previous,...(room.songHistory||[])].filter(Boolean),target=all.find(song=>song.id===request.id);
    if(!target)fail('삭제할 신청곡이 이미 변경되었습니다.',409);
    const key=title=>String(title||'').normalize('NFKC').replace(/\s+/gu,'').toLocaleLowerCase('ko-KR');
    const same=song=>song&&(song.id===target.id||target.videoId&&song.videoId===target.videoId||key(song.title)===key(target.title));
    touchQueue(room);room.songs=room.songs.filter(song=>!same(song));room.songHistory=(room.songHistory||[]).filter(song=>!same(song));
    if(same(room.current))room.current=null;
    if(same(room.previous))room.previous=room.songHistory.find(song=>song.id!==room.current?.id)||null;
    room.songLibrary=(room.songLibrary||[]).filter(song=>!same(song));
    delete room.songSelection;delete room.songDeletePrompt;
    if(!room.songs.length){room.lastRequester=null;room.streak=0;}
  }else if(action==='remove'){
    const index=room.songs.findIndex(x=>x.id===request.id);if(index<0)fail('신청곡을 찾을 수 없습니다.');
    const song=room.songs[index];touchQueue(room);room.songs.splice(index,1);
    if(room.songSelection?.id===song.id)delete room.songSelection;
    // (원문) 삭제된 곡, 원래 위치, 목록 버전, 재생 곡을 함께 저장. 시간이 남았다고 무조건 복원 가능한 것은 아님(만료 300000ms = 5분).
    // 삭제된 곡과 원래 순서, 현재 목록 버전과 재생곡을 함께 잡아 둔다. 단순히 시간이 남았다고 무조건 복원할 수 있는 것은 아니다.
    room.songUndo={song,index,expires:now+300000,revision:room.queueRevision,currentId:room.current?.id||null};
  }else if(action==='move'){
    if(![-1,1].includes(request.direction))fail('위 또는 아래 방향을 선택하세요.');
    const index=room.songs.findIndex(x=>x.id===request.id),target=index+request.direction;
    if(index<0)fail('신청곡을 찾을 수 없습니다.');if(target<0||target>=room.songs.length)fail('이 방향으로 더 이동할 수 없습니다.');
    touchQueue(room);[room.songs[index],room.songs[target]]=[room.songs[target],room.songs[index]];
  }else if(action==='undo'){
    const undo=room.songUndo;
    if(!undo||undo.expires<=now||undo.revision!==(room.queueRevision||0)||undo.currentId!==(room.current?.id||null))fail('삭제를 되돌릴 수 없습니다. 5분이 지났거나 대기열이 변경되었습니다.',409);
    if(room.songs.some(x=>x.id===undo.song.id))fail('이미 대기열에 있는 곡입니다.',409);
    touchQueue(room);room.songs.splice(Math.min(undo.index,room.songs.length),0,undo.song);
  }else fail('잘못된 동작입니다.');
}
