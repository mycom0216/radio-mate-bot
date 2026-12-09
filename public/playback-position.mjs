// public/playback-position.mjs — 신청곡 재생 위치 임시 저장(이어 듣기용 체크포인트)
// 브라우저 localStorage 에만 저장하며 서버로 보내지 않습니다. 연결: app.js(checkpoint 생성), youtube-player.mjs(저장·복원 호출)
// Local resume checkpoint only. Never schedules playback outside a visible page.
// 곡 재생 위치를 localStorage 에 저장/복원합니다. 방 id 별 키(radiomate-position:방id)를 쓰고, 12시간이 지났거나 시계가 거꾸로 간 값은 버립니다.
export class PlaybackPosition {
  constructor({storage,room,now=Date.now}){Object.assign(this,{storage,room,now});}
  key(){const id=this.room();return id?'radiomate-position:'+id:null;}
  // 저장된 위치(초)를 읽습니다. 같은 곡·같은 영상일 때만 돌려주고, 아니면 0.
  read(song,video){try{
    const key=this.key(),data=key&&JSON.parse(this.storage().getItem(key));
    if(!data)return 0;
    if(!Number.isFinite(data.time)||this.now()-data.time>12*3600000||this.now()<data.time){this.storage().removeItem(key);return 0;}
    // 같은 방의 브라우저 저장값이라도 곡 또는 영상이 바뀌면 이전 재생 위치를 무시한다. 낡은 기록을 잘못 재사용해 다음 영상 중간에서 시작하는 것을 막는다.
    // 방송 방이 같아도 곡 또는 영상이 바뀌면 이어 듣지 않는다. 다른 콘텐츠가 지난 재생 위치부터 열리지 않게 한다.
    if(data.song!==song||data.video!==video)return 0;
    return Number.isFinite(data.seconds)&&data.seconds>=0&&data.seconds<=86400?data.seconds:0;
  }catch{return 0;}}
  // 현재 재생 위치를 저장합니다(저장소가 막혀도 오류를 삼킴).
  write(song,video,seconds){try{
    const key=this.key();if(!key||!song||!video||!Number.isFinite(seconds)||seconds<0||seconds>86400)return;
    this.storage().setItem(key,JSON.stringify({song,video,seconds:Math.floor(seconds),time:this.now()}));
  }catch{}}
  // 저장된 위치를 지웁니다(로그아웃 등).
  clear(){try{const key=this.key();if(key)this.storage().removeItem(key);}catch{}}
}
