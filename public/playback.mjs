// public/playback.mjs — 신청곡 대기열 자동재생 흐름 관리(Playback 클래스)
// 서버 API: /api/song(start·ended 등 곡 진행), /api/song-resolve(제목으로 YouTube 영상 찾기).
// 연결: app.js 가 만들고, 실제 영상 재생은 youtube-player.mjs, 영상 id 해석은 song-utils.mjs 를 씁니다.
import {songVideoId} from './song-utils.mjs';
// The server compares song IDs before advancing, so stale/duplicate ended events
// from another browser cannot consume another entry in the queue.
// 신청곡 자동재생 상태 기계. 인자: api(서버 호출), load(영상 불러오기), pause, onRoom(서버가 새 room 을 주면 화면 반영), onStatus(상태 문구), mayPlay(재생해도 되는 화면인지).
// running=재생 중, auto=자동 다음 곡, receivePaused=새 곡 자동 시작 잠시 멈춤, generation=오래된 비동기 결과를 무시하기 위한 세대 번호.
export class Playback {
  constructor({api,load,pause,onRoom,onStatus,mayPlay=()=>true}){Object.assign(this,{api,load,pause,onRoom,onStatus,mayPlay});this.running=false;this.auto=true;this.receivePaused=false;this.song=null;this.pending=false;this.generation=0;}
  // 재생을 멈추고 상태 문구를 보여 줍니다. generation 을 올려 진행 중이던 비동기 작업의 결과를 무효로 만듭니다.
  stop(message='일시정지했습니다. 재생 시작을 누르면 이어서 재생합니다.'){
    this.running=false;this.receivePaused=true;this.generation++;this.pause();this.onStatus(message);
  }
  // 새 신청곡이 들어왔을 때 자동으로 재생을 시작할지 판단합니다(이미 재생 중·대기 중·정지 중이면 무시).
  async receive(room){
    if(!this.mayPlay()||this.running||this.pending||this.receivePaused||room.current||room.songSelection||room.playbackState==='paused'||!room.songs?.length)return;
    await this.start(room);
  }
  // DJ 가 채팅으로 보낸 !멈춤/재생 명령(room.playbackControl)을 한 번만 반영합니다. 60초 넘은 명령은 무시합니다.
  async syncControl(room){
    const control=room.playbackControl;
    if(!control||control.id===this.controlId)return false;
    this.controlId=control.id;
    const age=Date.now()-control.time;if(!Number.isFinite(age)||age< -5000||age>60000)return false;
    if(control.action==='pause'){this.stop('DJ의 !멈춤 명령으로 일시정지했습니다.');return true;}
    if(control.action==='play'){await this.start(room);return true;}return false;
  }
  // 재생 시작: 현재곡이 없으면 /api/song(action:start)으로 대기열 첫 곡을 현재곡으로 올립니다(expected* 값으로 다른 기기와의 충돌 방지).
  async start(room){
    if(!this.mayPlay()){this.onStatus('재생 기기의 라디오메이트 화면을 연 뒤 재생 버튼을 눌러 주세요.');return;}
    this.receivePaused=false;
    if(this.pending)return;this.pending=true;const generation=this.generation;
    if(!room.current&&!room.songSelection&&Array.isArray(room.songs)&&!room.songs.length){this.running=true;this.pending=false;this.onStatus('신청곡을 기다리는 중입니다. 새 신청곡이 들어오면 재생합니다.');return;}
    try{if(!room.current||room.songSelection){const result=await this.api('/api/song',{action:'start',expectedQueueRevision:room.queueRevision||0,expectedCurrentId:room.current?.id||null});room=result.room;this.onRoom(room);}if(this.generation!==generation)return;this.running=true;await this.sync(room,true);}
    catch(e){this.stop(e.message);}finally{this.pending=false;}
  }
  // 서버의 현재곡과 맞춥니다: 곡이 바뀌었으면 영상 id 를 찾고(없으면 /api/song-resolve 로 제목 검색) YouTube 에 load 합니다.
  async sync(room,force=false){
    if(!this.mayPlay()){if(this.running)this.stop('다시 화면을 열고 재생 버튼을 누르면 이어서 재생합니다.');return;}
    if(room.playbackControl&&room.playbackControl.id!==this.controlId&&await this.syncControl(room))return;
    if(!this.running)return;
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
    if(!force&&song.id===this.song?.id&&songVideoId(song)===songVideoId(this.song))return;
    this.song=song;const id=songVideoId(song);
    if(!id){
      const generation=++this.generation;this.onStatus('곡 제목으로 YouTube 영상을 검색하는 중입니다…');
      try{const result=await this.api('/api/song-resolve',{id:song.id});if(!this.running||generation!==this.generation)return;this.onRoom(result.room);await this.sync(result.room,true);}
      catch(e){if(generation===this.generation)this.stop(e.message);}return;
    }
    const generation=++this.generation;
    this.onStatus('YouTube 영상을 불러오는 중입니다…');
    try{await this.load(id,()=>this.running&&this.generation===generation,song.id);}
    catch(e){if(this.generation===generation)this.stop(e.message);}
  }
  // 곡이 끝났을 때 /api/song(action:ended)로 알리고 다음 곡으로 넘어갑니다. 서버가 곡 id 를 비교하므로 중복 이벤트가 와도 대기열이 두 칸 줄지 않습니다.
  async ended(songId){
    if(!this.running||this.pending||!this.song||songId!==this.song.id)return;
    this.pending=true;const generation=this.generation;
    try{
      const result=await this.api('/api/song',{action:'ended',expectedCurrentId:songId,advance:this.auto});
      this.onRoom(result.room);
      if(this.generation!==generation||!this.running)return;
      if(!this.auto){this.stop('현재곡 재생이 끝났습니다. 자동재생은 꺼져 있습니다.');return;}
      await this.sync(result.room);
    }catch(e){this.stop(`자동 전환을 멈췄습니다. ${e.message}`);}finally{this.pending=false;}
  }
}
