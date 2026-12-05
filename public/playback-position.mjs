// Local resume checkpoint only. Never schedules playback outside a visible page.
export class PlaybackPosition {
  constructor({storage,room,now=Date.now}){Object.assign(this,{storage,room,now});}
  key(){const id=this.room();return id?'radiomate-position:'+id:null;}
  read(song,video){try{
    const key=this.key(),data=key&&JSON.parse(this.storage().getItem(key));
    if(!data)return 0;
    if(!Number.isFinite(data.time)||this.now()-data.time>12*3600000||this.now()<data.time){this.storage().removeItem(key);return 0;}
    // 같은 방의 브라우저 저장값이라도 곡 또는 영상이 바뀌면 이전 재생 위치를 무시한다. 낡은 기록을 잘못 재사용해 다음 영상 중간에서 시작하는 것을 막는다.
    // 방송 방이 같아도 곡 또는 영상이 바뀌면 이어 듣지 않는다. 다른 콘텐츠가 지난 재생 위치부터 열리지 않게 한다.
    if(data.song!==song||data.video!==video)return 0;
    return Number.isFinite(data.seconds)&&data.seconds>=0&&data.seconds<=86400?data.seconds:0;
  }catch{return 0;}}
  write(song,video,seconds){try{
    const key=this.key();if(!key||!song||!video||!Number.isFinite(seconds)||seconds<0||seconds>86400)return;
    this.storage().setItem(key,JSON.stringify({song,video,seconds:Math.floor(seconds),time:this.now()}));
  }catch{}}
  clear(){try{const key=this.key();if(key)this.storage().removeItem(key);}catch{}}
}
