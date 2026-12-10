// public/youtube-player.mjs — YouTube IFrame 플레이어 래퍼(신청곡 재생용)
// https://www.youtube.com/iframe_api 를 불러와 영상을 재생합니다. 서버 API 호출 없음. 연결: playback.mjs(진행 관리), playback-position.mjs(이어 듣기), app.js
// 브라우저 전용(document/YT 전역 사용). 영상 재생 자체는 YouTube 가 만든 iframe 이 하고, 이 파일은 '준비 대기 / 불러오기 / 위치 저장 / 이벤트 연결'만 맡습니다.
// 개인정보 보호를 위해 youtube-nocookie.com 도메인을 쓰고, 모바일 인라인 재생(playsinline)을 켭니다.
// 외부 스크립트라 네트워크가 막히면 15초 뒤 오류로 끝나며, 실패한 Promise 는 보관하지 않고 지워서 다음 시도에 다시 불러옵니다.
// YouTube IFrame API 스크립트를 한 번만 불러오기 위한 Promise 보관.
let apiPromise;
// YouTube IFrame API 를 동적으로 불러옵니다(15초 안에 못 불러오면 오류). 이미 있으면 바로 완료.
function loadApi(){
  if(globalThis.YT?.Player)return Promise.resolve();
  if(apiPromise)return apiPromise;
  apiPromise=new Promise((resolve,reject)=>{
    // YouTube 가 스크립트 로드를 마치면 전역 콜백 onYouTubeIframeAPIReady 를 부릅니다(이름 고정). 타임아웃/로드 실패 시 script 태그를 제거해 재시도가 깨끗하게 되도록 합니다.
    const script=document.createElement('script');script.src='https://www.youtube.com/iframe_api';
    const timer=setTimeout(()=>{script.remove();reject(Error('YouTube에 연결하지 못했습니다. 네트워크를 확인한 후 다시 시도하세요.'));},15000);
    globalThis.onYouTubeIframeAPIReady=()=>{clearTimeout(timer);resolve();};
    script.onerror=()=>{clearTimeout(timer);script.remove();reject(Error('YouTube 플레이어를 불러오지 못했습니다.'));};
    document.head.append(script);
  // 실패하면 캐시한 Promise 를 비워 다음 호출에서 처음부터 다시 시도합니다.
  }).catch(error=>{apiPromise=null;throw error;});return apiPromise;
}
// YouTube 영상 재생기 래퍼. 인자: onEnd(곡 끝), onError, onStatus(문구), checkpoint(PlaybackPosition).
export class YouTubePlayer {
  // 필드: player=YT.Player 인스턴스, ready=준비 Promise(중복 생성 방지), guard=지금 이 재생 요청이 유효한지 확인하는 함수(load 때 교체),
  //       playing=실제 재생 중, completed=현재 곡을 끝까지 들음(위치 저장 중단), playerVersion=prepare 시도 번호(오래된 시도의 이벤트 무시),
  //       videoId/songId=현재 로드한 영상·곡 id, readyTimeoutMs=플레이어 준비 제한 시간(ms, 기본 15000).
  constructor({onEnd,onError,onStatus,checkpoint,readyTimeoutMs=15000}){Object.assign(this,{onEnd,onError,onStatus,checkpoint,readyTimeoutMs});this.player=null;this.ready=null;this.guard=()=>false;this.playing=false;this.playerVersion=0;}
  // #youtube-player 자리에 YT.Player 를 만들고 준비될 때까지 기다립니다(readyTimeoutMs 초과 시 오류). 재생·종료·일시정지·오류 이벤트를 연결하며, 준비에 실패하면 자리를 원래대로 되돌려 다시 시도할 수 있게 합니다.
  prepare(){
    if(this.ready)return this.ready;
    const host=document.getElementById('youtube-player');if(!host)throw Error('플레이어 영역을 찾을 수 없습니다. 화면을 새로고침해 주세요.');
    // 실패 복구용으로 자리 표시 요소의 부모/다음 형제를 기억해 둡니다(YT.Player 가 div 를 iframe 으로 바꿔 버리기 때문). version 은 이 시도의 번호로, 이후 이벤트가 최신 시도의 것인지 active() 로 확인합니다.
    const parent=host.parentNode,next=host.nextSibling,version=++this.playerVersion;let candidate=null,timer,prepared=false;
    const active=()=>this.playerVersion===version;
    const ready=new Promise((resolve,reject)=>{
      // 준비 제한 시간(readyTimeoutMs ms) 안에 onReady 가 오지 않으면 오류 처리합니다.
      timer=setTimeout(()=>reject(Error('영상 플레이어 준비 시간이 초과되었습니다. 다시 시작해 주세요.')),this.readyTimeoutMs);
      // YouTube 오류 코드 -> 사용자 안내 문구. 2=잘못된 id, 5=HTML5 재생 불가, 100=삭제/비공개, 101·150=퍼가기 금지, 153=출처(origin) 확인 실패. 그 밖의 코드는 일반 문구.
      const errorMessage=code=>({2:'잘못된 영상 링크입니다.',5:'영상을 재생할 수 없습니다.',100:'삭제되었거나 비공개인 영상입니다.',101:'외부 재생이 허용되지 않은 영상입니다.',150:'외부 재생이 허용되지 않은 영상입니다.',153:'YouTube에서 재생 출처를 확인하지 못했습니다.'})[code]||'영상 재생 오류가 발생했습니다. 다른 곡으로 넘기거나 링크를 확인하세요.';
      // YT.Player 는 #youtube-player 요소를 iframe 으로 교체합니다. origin 은 현재 주소로 지정해 postMessage 보안 검사를 통과시킵니다. 생성 자체가 던지는 예외도 reject 로 연결합니다.
      try{candidate=new YT.Player('youtube-player',{width:'100%',height:'270',host:'https://www.youtube-nocookie.com',playerVars:{playsinline:1,origin:location.origin},events:{
        // 준비 완료: 최신 시도일 때만 성공 처리(prepared=true).
        onReady:()=>{if(!active())return;prepared=true;clearTimeout(timer);resolve();},
        // 재생 상태 변화. 오래된 시도, guard()가 false(그사이 곡/재생이 바뀜), 다른 영상이 로드된 경우는 모두 무시합니다.
        onStateChange:event=>{
          if(!active()||!this.guard()||this.player?.getVideoData()?.video_id!==this.videoId)return;
          if(event.data===YT.PlayerState.PLAYING){this.playing=true;this.onStatus('재생 중 · 영상이 끝나면 자동재생 설정에 따라 다음 곡으로 넘어갑니다.');}
          // 끝났을 때: 실제로 재생 중이었던 경우에만 완료 처리합니다(playing 확인으로 로드 직후 잘못된 ENDED 이벤트 방지). 저장해 둔 이어 듣기 위치는 지우고 onEnd 를 부릅니다.
          if(event.data===YT.PlayerState.ENDED&&this.playing){this.playing=false;this.completed=true;this.checkpoint?.clear();this.onEnd();}
          if(event.data===YT.PlayerState.PAUSED){this.savePosition();this.playing=false;this.onStatus('영상이 일시정지되었습니다. 플레이어 또는 재생 시작 버튼으로 이어서 재생하세요.');}
        },
        // 브라우저가 자동재생을 막은 경우: 오류가 아니라 안내만 하고, 사용자가 직접 재생 버튼을 누르게 합니다.
        onAutoplayBlocked:()=>{if(active()&&this.guard())this.onStatus('브라우저가 자동재생을 막았습니다. 영상의 재생 버튼을 눌러 주세요.');},
        // 준비 전 오류는 prepare 실패(reject)로, 준비 후 오류는 재생 중 오류(onError)로 알립니다.
        onError:event=>{if(!active())return;const message=errorMessage(event.data);if(!prepared)reject(Error(message));else if(this.guard())this.onError(message);}
      }});this.player=candidate;}catch(error){reject(error);}
    });
    // 준비 실패 시 정리: 시도 번호를 올려 늦게 오는 이벤트를 무효화하고, 만들다 만 플레이어를 destroy 한 뒤, iframe 이 남아 있으면 제거하고 원래 위치에 빈 #youtube-player 를 다시 만들어 다음 prepare() 가 가능하게 합니다. 오류는 그대로 다시 던집니다.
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
    // 동일 곡을 이미 불러온 상태(일시정지 후 재개)면 playVideo 만 하고, 새 곡이면 저장된 위치(초)부터 loadVideoById 로 시작합니다. 위치가 0이면 처음부터.
    this.guard=guard;this.playing=false;await loadApi();if(!guard())return;
    await this.prepare();if(!guard())return;this.videoId=id;
    if(this.songId===songId&&this.player.getVideoData()?.video_id===id)this.player.playVideo();else{this.songId=songId;this.completed=false;const seconds=this.checkpoint?.read(songId,id)||0;this.player.loadVideoById(seconds?{videoId:id,startSeconds:seconds}:id);}
  }
  // 현재 재생 위치를 checkpoint 에 저장합니다(5초마다·일시정지 때 호출).
  savePosition(){
    const player=this.player;
    // 끝까지 들었거나 아직 곡/영상이 정해지지 않았으면 저장하지 않습니다.
    if(this.completed||!player||!this.videoId||!this.songId)return;
    // Checkpoints are best effort: a missing or destroyed iframe must not block logout.
    try{if(player.getVideoData?.()?.video_id===this.videoId)this.checkpoint?.write(this.songId,this.videoId,player.getCurrentTime?.());}catch{}
  }
  // 일시정지: 위치 저장 후 playing=false 로 두고 iframe 에 pauseVideo 를 보냅니다(플레이어가 없어도 오류 없음).
  pause(){this.savePosition();this.playing=false;this.player?.pauseVideo?.();}
}
