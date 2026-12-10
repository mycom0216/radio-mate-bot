// public/playback.mjs — 신청곡 대기열 자동재생 흐름 관리(Playback 클래스)
// 서버 API: /api/song(start·ended 등 곡 진행), /api/song-resolve(제목으로 YouTube 영상 찾기).
// 연결: app.js 가 만들고, 실제 영상 재생은 youtube-player.mjs, 영상 id 해석은 song-utils.mjs 를 씁니다.
import {songVideoId} from './song-utils.mjs';
// 흐름 요약: receive(새 신청곡 감지) -> start(서버에서 현재곡 확정) -> sync(영상 id 확인/검색 후 load) -> ended(곡 종료 보고, 다음 곡).
// 주의: 모든 비동기 단계는 시작 시 generation 을 기억하고, 끝난 뒤 값이 달라졌으면(그사이 stop/다른 곡) 결과를 버립니다. 이 규칙이 '멈춘 뒤 갑자기 재생' 버그를 막습니다.
// 브라우저 전용 흐름이지만 DOM 을 직접 쓰지 않아(콜백 주입) 가짜 콜백으로 테스트할 수 있습니다.
// The server compares song IDs before advancing, so stale/duplicate ended events
// from another browser cannot consume another entry in the queue.
// 신청곡 자동재생 상태 기계. 인자: api(서버 호출), load(영상 불러오기), pause, onRoom(서버가 새 room 을 주면 화면 반영), onStatus(상태 문구), mayPlay(재생해도 되는 화면인지).
// running=재생 중, auto=자동 다음 곡, receivePaused=새 곡 자동 시작 잠시 멈춤, generation=오래된 비동기 결과를 무시하기 위한 세대 번호.
export class Playback {
  // room 은 서버 방 상태: current(현재곡), songs(대기열), songSelection(곡 선택 대기), queueRevision, playbackState, playbackControl 등. song 은 마지막으로 sync 한 현재곡, pending 은 서버 호출 중 잠금, controlId 는 이미 처리한 DJ 명령 id.
  constructor({api,load,pause,onRoom,onStatus,mayPlay=()=>true}){Object.assign(this,{api,load,pause,onRoom,onStatus,mayPlay});this.running=false;this.auto=true;this.receivePaused=false;this.song=null;this.pending=false;this.generation=0;}
  // 재생을 멈추고 상태 문구를 보여 줍니다. generation 을 올려 진행 중이던 비동기 작업의 결과를 무효로 만듭니다.
  stop(message='일시정지했습니다. 재생 시작을 누르면 이어서 재생합니다.'){
    this.running=false;this.receivePaused=true;this.generation++;this.pause();this.onStatus(message);
  }
  // 새 신청곡이 들어왔을 때 자동으로 재생을 시작할지 판단합니다(이미 재생 중·대기 중·정지 중이면 무시).
  // 조건 하나라도 걸리면(재생 불가 화면/이미 재생·처리 중/일시정지/현재곡 있음/곡 선택 중/대기곡 없음) 아무 것도 하지 않습니다.
  async receive(room){
    if(!this.mayPlay()||this.running||this.pending||this.receivePaused||room.current||room.songSelection||room.playbackState==='paused'||!room.songs?.length)return;
    await this.start(room);
  }
  // DJ 가 채팅으로 보낸 !멈춤/재생 명령(room.playbackControl)을 한 번만 반영합니다. 60초 넘은 명령은 무시합니다.
  async syncControl(room){
    const control=room.playbackControl;
    if(!control||control.id===this.controlId)return false;
    this.controlId=control.id;
    // 명령 시각이 현재보다 5초 넘게 미래이거나 60초보다 오래됐거나 숫자가 아니면(시계 오차·오래된 명령) 무시합니다. controlId 는 위에서 이미 기록해 같은 명령을 두 번 처리하지 않습니다.
    const age=Date.now()-control.time;if(!Number.isFinite(age)||age< -5000||age>60000)return false;
    if(control.action==='pause'){this.stop('DJ의 !멈춤 명령으로 일시정지했습니다.');return true;}
    if(control.action==='play'){await this.start(room);return true;}return false;
  }
  // 재생 시작: 현재곡이 없으면 /api/song(action:start)으로 대기열 첫 곡을 현재곡으로 올립니다(expected* 값으로 다른 기기와의 충돌 방지).
  async start(room){
    // 재생 기기가 아닌 화면(예: 다른 탭/기기)이면 소리를 내지 않고 안내만 합니다.
    if(!this.mayPlay()){this.onStatus('재생 기기의 라디오메이트 화면을 연 뒤 재생 버튼을 눌러 주세요.');return;}
    this.receivePaused=false;
    // 동시에 두 번 시작하지 않도록 pending 잠금. 끝나면 finally 에서 해제합니다.
    if(this.pending)return;this.pending=true;const generation=this.generation;
    // 대기열이 비어 있으면 서버에 요청하지 않고 '대기 모드(running)'로만 들어갑니다. 새 신청곡은 receive 가 감지합니다.
    if(!room.current&&!room.songSelection&&Array.isArray(room.songs)&&!room.songs.length){this.running=true;this.pending=false;this.onStatus('신청곡을 기다리는 중입니다. 새 신청곡이 들어오면 재생합니다.');return;}
    // 현재곡이 없거나 곡 선택 중이면 서버에 'start' 를 보내 대기열 맨 앞 곡을 현재곡으로 올립니다. 다른 기기와 동시에 눌러도 대기열이 두 칸 줄지 않도록 기대 revision/현재곡 id 를 같이 보냅니다(서버가 불일치 시 거부). 응답을 기다리는 사이 stop 되었다면(generation 변경) 이어서 재생하지 않습니다.
    try{if(!room.current||room.songSelection){const result=await this.api('/api/song',{action:'start',expectedQueueRevision:room.queueRevision||0,expectedCurrentId:room.current?.id||null});room=result.room;this.onRoom(room);}if(this.generation!==generation)return;this.running=true;await this.sync(room,true);}
    catch(e){this.stop(e.message);}finally{this.pending=false;}
  }
  // 서버의 현재곡과 맞춥니다: 곡이 바뀌었으면 영상 id 를 찾고(없으면 /api/song-resolve 로 제목 검색) YouTube 에 load 합니다.
  async sync(room,force=false){
    // 재생 불가 화면으로 바뀌면 재생 중이던 것도 멈춥니다.
    if(!this.mayPlay()){if(this.running)this.stop('다시 화면을 열고 재생 버튼을 누르면 이어서 재생합니다.');return;}
    // 아직 처리하지 않은 DJ 명령이 있으면 먼저 반영하고, 명령을 처리했으면(true) 이번 sync 는 끝냅니다.
    if(room.playbackControl&&room.playbackControl.id!==this.controlId&&await this.syncControl(room))return;
    if(!this.running)return;
    // 현재곡이 없는 경우: 재생 중이던 곡이 있으면 멈추고 세대를 올립니다. 자동재생(auto)이고 대기곡이 있으면 서버에 start 를 요청해 이어서 재생, 대기곡이 없으면 신청곡 대기 상태, 자동재생이 꺼져 있으면 재생 종료로 처리합니다.
    const song=room.current;if(!song){
      if(this.song){this.pause();this.generation++;}this.song=null;
      if(this.auto&&room.songs?.length){
        const generation=++this.generation;
        try{const result=await this.api('/api/song',{action:'start'});if(!this.running||generation!==this.generation)return;this.onRoom(result.room);await this.sync(result.room,true);}
        catch(e){if(generation===this.generation)this.stop(e.message);}return;
      }
      if(this.auto){this.onStatus('신청곡을 기다리는 중입니다. 새 신청곡이 들어오면 재생합니다.');return;}
      this.stop('대기열 재생이 끝났습니다.');return;
    }
    // 같은 곡·같은 영상이면 다시 load 하지 않습니다(4초 새로고침마다 영상이 처음부터 재시작되는 것 방지). force 가 true 면 무조건 다시 불러옵니다.
    if(!force&&song.id===this.song?.id&&songVideoId(song)===songVideoId(this.song))return;
    this.song=song;const id=songVideoId(song);
    // 영상 id 가 아직 없는 곡(제목만 신청): 서버가 YouTube 에서 검색해 id 를 채워 주면 그 방 정보로 다시 sync 합니다. 검색 중 재생이 멈췄거나 곡이 바뀌면(generation) 결과를 버립니다.
    if(!id){
      const generation=++this.generation;this.onStatus('곡 제목으로 YouTube 영상을 검색하는 중입니다…');
      try{const result=await this.api('/api/song-resolve',{id:song.id});if(!this.running||generation!==this.generation)return;this.onRoom(result.room);await this.sync(result.room,true);}
      catch(e){if(generation===this.generation)this.stop(e.message);}return;
    }
    const generation=++this.generation;
    this.onStatus('YouTube 영상을 불러오는 중입니다…');
    // load 에 넘기는 guard 함수: 이 요청 이후 멈췄거나 다른 곡이 시작되면 false 가 되어 YouTube 쪽이 재생을 포기합니다.
    try{await this.load(id,()=>this.running&&this.generation===generation,song.id);}
    catch(e){if(this.generation===generation)this.stop(e.message);}
  }
  // 곡이 끝났을 때 /api/song(action:ended)로 알리고 다음 곡으로 넘어갑니다. 서버가 곡 id 를 비교하므로 중복 이벤트가 와도 대기열이 두 칸 줄지 않습니다.
  async ended(songId){
    if(!this.running||this.pending||!this.song||songId!==this.song.id)return;
    this.pending=true;const generation=this.generation;
    try{
      // advance=this.auto: 자동재생이면 서버가 다음 곡으로 넘기고, 아니면 현재곡만 끝낸 것으로 기록합니다. expectedCurrentId 로 중복/오래된 종료 이벤트를 서버가 걸러냅니다.
      const result=await this.api('/api/song',{action:'ended',expectedCurrentId:songId,advance:this.auto});
      this.onRoom(result.room);
      // 서버 응답을 기다리는 동안 사용자가 멈췄다면 다음 곡을 시작하지 않습니다(화면에는 최신 방 정보만 반영).
      if(this.generation!==generation||!this.running)return;
      if(!this.auto){this.stop('현재곡 재생이 끝났습니다. 자동재생은 꺼져 있습니다.');return;}
      await this.sync(result.room);
    }catch(e){this.stop(`자동 전환을 멈췄습니다. ${e.message}`);}finally{this.pending=false;}
  }
}
