// public/youtube-player.mjs — YouTube IFrame 플레이어 래퍼(신청곡 재생용)
// https://www.youtube.com/iframe_api 를 불러와 영상을 재생합니다. 서버 API 호출 없음. 연결: playback.mjs(진행 관리), playback-position.mjs(이어 듣기), app.js
// YouTube IFrame API 스크립트를 한 번만 불러오기 위한 Promise 보관.
let apiPromise;
// YouTube IFrame API 를 동적으로 불러옵니다(15초 안에 못 불러오면 오류). 이미 있으면 바로 완료.
function loadApi(){
  if(globalThis.YT?.Player)return Promise.resolve();
  if(apiPromise)return apiPromise;
  apiPromise=new Promise((resolve,reject)=>{
    const script=document.createElement('script');script.src='https://www.youtube.com/iframe_api';
    const timer=setTimeout(()=>{script.remove();reject(Error('YouTube에 연결하지 못했습니다. 네트워크를 확인한 후 다시 시도하세요.'));},15000);
    globalThis.onYouTubeIframeAPIReady=()=>{clearTimeout(timer);resolve();};
    script.onerror=()=>{clearTimeout(timer);script.remove();reject(Error('YouTube 플레이어를 불러오지 못했습니다.'));};
    document.head.append(script);
  }).catch(error=>{apiPromise=null;throw error;});return apiPromise;
}
// YouTube 영상 재생기 래퍼. 인자: onEnd(곡 끝), onError, onStatus(문구), checkpoint(PlaybackPosition).
export class YouTubePlayer {
  constructor({onEnd,onError,onStatus,checkpoint,readyTimeoutMs=15000}){Object.assign(this,{onEnd,onError,onStatus,checkpoint,readyTimeoutMs});this.player=null;this.ready=null;this.guard=()=>false;this.playing=false;this.playerVersion=0;}
  // #youtube-player 자리에 YT.Player 를 만들고 준비될 때까지 기다립니다(readyTimeoutMs 초과 시 오류). 재생·종료·일시정지·오류 이벤트를 연결하며, 준비에 실패하면 자리를 원래대로 되돌려 다시 시도할 수 있게 합니다.
  prepare(){
    if(this.ready)return this.ready;
    const host=document.getElementById('youtube-player');if(!host)throw Error('플레이어 영역을 찾을 수 없습니다. 화면을 새로고침해 주세요.');
    const parent=host.parentNode,next=host.nextSibling,version=++this.playerVersion;let candidate=null,timer,prepared=false;
    const active=()=>this.playerVersion===version;
    const ready=new Promise((resolve,reject)=>{
      timer=setTimeout(()=>reject(Error('영상 플레이어 준비 시간이 초과되었습니다. 다시 시작해 주세요.')),this.readyTimeoutMs);
      const errorMessage=code=>({2:'잘못된 영상 링크입니다.',5:'영상을 재생할 수 없습니다.',100:'삭제되었거나 비공개인 영상입니다.',101:'외부 재생이 허용되지 않은 영상입니다.',150:'외부 재생이 허용되지 않은 영상입니다.',153:'YouTube에서 재생 출처를 확인하지 못했습니다.'})[code]||'영상 재생 오류가 발생했습니다. 다른 곡으로 넘기거나 링크를 확인하세요.';
      try{candidate=new YT.Player('youtube-player',{width:'100%',height:'270',host:'https://www.youtube-nocookie.com',playerVars:{playsinline:1,origin:location.origin},events:{
        onReady:()=>{if(!active())return;prepared=true;clearTimeout(timer);resolve();},
        onStateChange:event=>{
          if(!active()||!this.guard()||this.player?.getVideoData()?.video_id!==this.videoId)return;
          if(event.data===YT.PlayerState.PLAYING){this.playing=true;this.onStatus('재생 중 · 영상이 끝나면 자동재생 설정에 따라 다음 곡으로 넘어갑니다.');}
          if(event.data===YT.PlayerState.ENDED&&this.playing){this.playing=false;this.completed=true;this.checkpoint?.clear();this.onEnd();}
          if(event.data===YT.PlayerState.PAUSED){this.savePosition();this.playing=false;this.onStatus('영상이 일시정지되었습니다. 플레이어 또는 재생 시작 버튼으로 이어서 재생하세요.');}
        },
        onAutoplayBlocked:()=>{if(active()&&this.guard())this.onStatus('브라우저가 자동재생을 막았습니다. 영상의 재생 버튼을 눌러 주세요.');},
        onError:event=>{if(!active())return;const message=errorMessage(event.data);if(!prepared)reject(Error(message));else if(this.guard())this.onError(message);}
      }});this.player=candidate;}catch(error){reject(error);}
    });
    this.ready=ready.catch(error=>{
      if(active()){
        this.playerVersion++;clearTimeout(timer);try{candidate?.destroy();}catch{}
        this.player=null;this.ready=null;const current=document.getElementById('youtube-player');if(current?.tagName==='IFRAME')current.remove();
        if(!document.getElementById('youtube-player')&&parent){const placeholder=document.createElement('div');placeholder.id='youtube-player';if(next?.parentNode===parent)parent.insertBefore(placeholder,next);else parent.append(placeholder);}
      }
      throw error;
    });return this.ready;
  }
  // 영상을 불러와 재생합니다. guard()가 false 면(그사이 멈췄거나 곡이 바뀜) 재생하지 않습니다. 저장된 위치가 있으면 이어서 재생합니다.
  async load(id,guard,songId){
    this.guard=guard;this.playing=false;await loadApi();if(!guard())return;
    await this.prepare();if(!guard())return;this.videoId=id;
    if(this.songId===songId&&this.player.getVideoData()?.video_id===id)this.player.playVideo();else{this.songId=songId;this.completed=false;const seconds=this.checkpoint?.read(songId,id)||0;this.player.loadVideoById(seconds?{videoId:id,startSeconds:seconds}:id);}
  }
  // 현재 재생 위치를 checkpoint 에 저장합니다(5초마다·일시정지 때 호출).
  savePosition(){
    const player=this.player;
    if(this.completed||!player||!this.videoId||!this.songId)return;
    // Checkpoints are best effort: a missing or destroyed iframe must not block logout.
    try{if(player.getVideoData?.()?.video_id===this.videoId)this.checkpoint?.write(this.songId,this.videoId,player.getCurrentTime?.());}catch{}
  }
  pause(){this.savePosition();this.playing=false;this.player?.pauseVideo?.();}
}
