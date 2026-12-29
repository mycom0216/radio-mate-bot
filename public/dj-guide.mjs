// 첫 화면과 초대 페이지가 같은 안내와 플레이어를 사용합니다.
// 단계 미리보기는 서버의 동의·방송 상태를 바꾸지 않습니다.
import {stepStates} from './connect-ui.mjs';

const steps=[
  ['consent','계정 동의','스푼 계정으로 시작해요','방송하는 계정으로 로그인하고 권한에 동의해 주세요. 아이디 입력은 건너뛰어도 돼요.'],
  ['live','방송 켜기','스푼에서 방송을 켜세요','이 창을 그대로 두고 스푼 앱에서 방송을 시작하세요. 이미 방송 중이면 다음 연결 상태를 확인해 주세요.'],
  ['connected','연결 확인','봇이 들어왔는지 확인해요','이 화면에서 연결 상태를 자동으로 확인해요. 방송 중인데 대기가 길어지면 로그인한 계정을 확인해 주세요.'],
  ['command','첫 명령어','채팅으로 봇을 불러 보세요','스푼 방송 채팅에 !도움말을 보내 보세요. 봇의 답변이 보이면 이 화면에서 응답을 확인해 주세요.'],
  ['manager','매니저','입장 인사가 필요할 때만 설정해요','방송을 마친 뒤 스푼의 내 방송 설정에서 봇을 고정 매니저로 지정하세요. 채팅과 신청곡은 이 단계를 건너뛰어도 돼요.']
];

export function guideContent(state={},preview=null){
  const progress=stepStates(state);
  const current=steps.findIndex(([id])=>progress[id]==='current');
  const position=preview??(current===-1?steps.length-1:current);
  const [,label,heading,detail]=steps[position];
  const complete=current===-1&&preview===null;
  let title=complete?'방송 준비를 마쳤어요':heading;
  let text=complete?'방송 관리 화면에서 신청곡과 채팅 명령어를 관리하세요.':detail;
  if(preview===null){
    if(state.phase==='unconfigured'){
      title='스푼 연결 설정을 기다리고 있어요';
      text='운영자에게 스푼 연결 설정을 요청해 주세요. 지금은 단계별 안내와 음악을 이용할 수 있어요.';
    }else if(state.phase==='reconsent'){
      title='스푼 동의를 갱신해 주세요';
      text='방송하는 계정으로 다시 로그인하고 권한에 동의해 주세요.';
    }else if(['blocked','retrying','replaced'].includes(state.phase)){
      title='연결 상태를 확인해 주세요';
      text=state.state||detail;
    }
  }
  return {progress,position,current,complete,title,text,label};
}

const paths={
  voice:'M11 4 5.5 9H2v6h3.5l5.5 5z M15 8a6 6 0 0 1 0 8 M18 5a10 10 0 0 1 0 14',
  play:'M7 4 20 12 7 20Z',pause:'M6 5h4v14H6z M14 5h4v14h-4z',stop:'M5 5h14v14H5z',
  next:'m9 5 7 7-7 7',back:'M20 12H4m7-7-7 7 7 7'
};
const icon=name=>`<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="${['play','pause','stop'].includes(name)?'currentColor':'none'}" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="${paths[name]}"/></svg>`;
const clock=seconds=>`0:${String(Math.floor(seconds||0)).padStart(2,'0')}`;

// 음성을 시작하면 음악은 일시정지합니다. 재생 버튼을 다시 눌러야 음악이 이어집니다.
// 이전 안내의 늦은 종료 이벤트가 새 안내의 버튼 상태를 바꾸지 않게 발화 객체를 비교합니다.
export function setupAudio({audio,synth,Utterance,display}){
  let speech=null,timeout,attempt=0;
  function clearVoice(){
    clearTimeout(timeout);
    speech=null;
    display('voice',false);
  }
  function cancelVoice(){
    if(!speech)return;
    clearVoice();
    synth.cancel();
  }
  function pause(){
    attempt++;
    audio.pause();
    display('playing',false);
  }
  function stop(){
    pause();
    audio.currentTime=0;
    display('time',0);
  }
  function reportVoiceError(){
    display('message','한국어 음성을 재생할 수 없어요. 기기 음성 설정을 확인하거나 화면의 안내를 읽어 주세요.');
  }
  function speak(text){
    if(speech){cancelVoice();return;}
    display('message','');
    if(!synth||!Utterance){reportVoiceError();return;}
    pause();
    try{
      const line=new Utterance(text.replace('!도움말','느낌표 도움말'));
      line.lang='ko-KR';
      const voices=synth.getVoices();
      const korean=voices.filter(v=>/^ko([-_]|$)/i.test(v.lang));
      if(voices.length&&!korean.length){reportVoiceError();return;}
      if(korean.length)line.voice=korean.find(v=>v.localService)||korean[0];
      speech=line;
      line.onend=()=>{if(speech===line)clearVoice();};
      line.onerror=()=>{if(speech===line){clearVoice();reportVoiceError();}};
      display('voice',true);
      timeout=setTimeout(()=>{if(speech===line){cancelVoice();reportVoiceError();}},45000);
      synth.speak(line);
    }catch{clearVoice();reportVoiceError();}
  }
  const musicError=()=>display('message','음악을 불러오지 못했어요. 연결을 확인한 뒤 재생을 다시 눌러 주세요.');
  async function toggleMusic(){
    if(!audio.paused){pause();return;}
    cancelVoice();
    display('message','');
    const id=++attempt;
    try{
      if(audio.error)audio.load();
      await audio.play();
      if(id===attempt)display('playing',true);
    }catch{
      if(id===attempt){pause();musicError();}
    }
  }
  audio.addEventListener('play',()=>display('playing',true));
  audio.addEventListener('pause',()=>display('playing',false));
  audio.addEventListener('timeupdate',()=>display('time',audio.currentTime));
  audio.addEventListener('ended',stop);
  audio.addEventListener('error',()=>{pause();musicError();});
  return {speak,cancelVoice,toggleMusic,stop,stopAll(){cancelVoice();stop();}};
}

export function mountGuide(root){
  const guide=root.querySelector('[data-guide]'),player=root.querySelector('[data-player]');
  // 아래 마크업에는 고정된 안내 문구만 들어갑니다. 사용자 정보와 서버 응답은 textContent로만 씁니다.
  guide.innerHTML=`
    <ol class="dj-steps" aria-label="봇 연결 5단계">
      ${steps.map(([id,label],i)=>`<li><button type="button" data-step="${id}"><b>${i+1}</b>${label}${i===4?'<small>선택</small>':''}</button></li>`).join('')}
    </ol>
    <div class="dj-instruction">
      <div class="dj-row"><span class="dj-kicker" data-caption></span>
      <button type="button" class="dj-speak"></button></div>
      <div aria-live="polite" aria-atomic="true"><h2 data-title></h2><p data-text></p></div>
      <div class="dj-row dj-browse"><button type="button" data-return>${icon('back')}현재 단계</button>
      <button type="button" data-next>다음 단계 보기 ${icon('next')}</button></div>
      <p class="dj-error" data-speech-message role="status"></p>
    </div>`;
  player.innerHTML=`
    <div class="dj-cover" aria-hidden="true">
      <div class="dj-orbit"></div><div class="dj-orbit"></div>
      <img src="/radio-bloom.webp" alt=""><span>✦</span><span>✧</span><span>✦</span>
    </div>
    <div class="dj-mixer">
      <div class="dj-row"><div><span class="dj-kicker">AI MUSIC</span><h2>자정의 주파수</h2></div>
      <div class="dj-transport">
        <button type="button" class="dj-play"></button>
        <button type="button" class="dj-stop" aria-label="음악 정지">${icon('stop')}정지</button>
      </div></div>
      <div class="dj-track"><span data-elapsed>0:00</span>
      <input type="range" min="0" max="30" step="0.1" value="0" aria-label="음악 재생 위치" disabled>
      <span>0:30</span></div>
      <div class="dj-row dj-volume"><span>이 기기에서만 재생돼요</span><label>${icon('voice')}
      <input type="range" min="0" max="100" value="55" aria-label="음악 음량"></label></div>
      <p class="dj-error" role="status" data-music-message></p>
      <audio preload="none" src="/midnight-signal.mp3"></audio>
    </div>`;
  const find=s=>root.querySelector(s);
  const speak=find('.dj-speak'),play=find('.dj-play'),audio=find('audio');
  const seek=find('.dj-track input'),volume=find('.dj-volume input');
  const buttons=[...guide.querySelectorAll('[data-step]')];
  const next=find('[data-next]'),back=find('[data-return]');
  const voiceMessage=find('[data-speech-message]'),musicMessage=find('[data-music-message]');
  function display(type,value){
    if(type==='voice'){
      speak.innerHTML=value?icon('stop')+'안내 정지':icon('voice')+'음성 안내 듣기';
      speak.setAttribute('aria-pressed',String(value));
    }else if(type==='playing'){
      play.innerHTML=value?icon('pause')+'일시정지':icon('play')+'재생';
      play.setAttribute('aria-label',value?'음악 일시정지':'음악 재생');
      player.classList.toggle('is-playing',value);
    }else if(type==='time'){
      seek.value=value;
      seek.setAttribute('aria-valuetext',clock(value));
      find('[data-elapsed]').textContent=clock(value);
    }else{
      voiceMessage.textContent=value.includes('음성')?value:'';
      musicMessage.textContent=value.includes('음악')?value:'';
    }
  }
  const controls=setupAudio({audio,synth:window.speechSynthesis,Utterance:window.SpeechSynthesisUtterance,display});
  display('voice',false);
  display('playing',false);
  play.onclick=controls.toggleMusic;
  find('.dj-stop').onclick=controls.stop;
  audio.addEventListener('loadedmetadata',()=>{seek.disabled=false;});
  seek.oninput=()=>{audio.currentTime=Number(seek.value);display('time',audio.currentTime);};
  // 일부 모바일 브라우저는 기기 볼륨 키로만 음량을 바꿀 수 있습니다.
  volume.oninput=()=>{audio.volume=Number(volume.value)/100;};
  volume.oninput();
  if(Math.abs(audio.volume-.55)>.01)volume.parentElement.textContent='기기 볼륨으로 조절';
  let state={},preview=null,view;
  function draw(){
    controls.cancelVoice();
    voiceMessage.textContent='';
    view=guideContent(state,preview);
    buttons.forEach((button,i)=>{
      const status=view.progress[button.dataset.step];
      button.classList.toggle('done',status==='done');
      button.firstElementChild.textContent=status==='done'?'✓':i+1;
      button.setAttribute('aria-label',`${i+1}단계 ${steps[i][1]}${i===4?' 선택 사항':''}${status==='done'?' 완료':''}`);
      button.setAttribute('aria-pressed',String(view.position===i));
      if(i===view.current)button.setAttribute('aria-current','step');
      else button.removeAttribute('aria-current');
    });
    find('[data-caption]').textContent=view.complete?'준비 완료':`${preview!==null?'미리보기':'현재 단계'}  ${view.position+1} / 5`;
    find('[data-title]').textContent=view.title;
    find('[data-text]').textContent=view.text;
    back.hidden=preview===null;
    next.hidden=view.position===steps.length-1;
  }
  speak.onclick=()=>controls.speak(`${view.title}. ${view.text}`);
  buttons.forEach((button,i)=>{button.onclick=()=>{preview=i===view.current?null:i;draw();};});
  next.onclick=()=>{preview=view.position+1;draw();if(next.hidden)back.focus();};
  back.onclick=()=>{preview=null;draw();buttons[view.position].focus();};
  window.addEventListener('pagehide',controls.stopAll);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)controls.stopAll();});
  draw();
  return {
    stop:controls.stopAll,
    update(nextState){
      // 서버가 같은 상태를 반복해서 보낼 때 미리보기와 낭독이 끊기지 않도록 합니다.
      if(['signedIn','phase','managerReady','commandChecked'].every(k=>state[k]===nextState[k]))return;
      state=nextState;
      preview=null;
      draw();
    }
  };
}
