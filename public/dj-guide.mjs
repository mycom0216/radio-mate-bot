// 첫 화면과 초대 페이지가 같은 안내와 플레이어를 사용합니다.
// 단계 미리보기는 서버의 동의·방송 상태를 바꾸지 않습니다.
import {stepStates} from './connect-ui.mjs';
import {mountPortal} from './portal.mjs';
import {builtInTracks,formatTime,fileMetadata,musicDB,saveMusicBatch,MAX_TRACKS,MAX_LOCAL_TRACKS,libraryPage,shuffleIds,fileKey,isAudioFile} from './music-library.mjs';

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
const clock=formatTime;

// 음성을 시작하면 음악은 일시정지합니다. 재생 버튼을 다시 눌러야 음악이 이어집니다.
// 이전 안내의 늦은 종료 이벤트가 새 안내의 버튼 상태를 바꾸지 않게 발화 객체를 비교합니다.
export function setupAudio({audio,synth,Utterance,display,onEnded}){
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
    try{audio.currentTime=0;}catch{}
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
  const musicError=()=>display('message','음악을 재생하지 못했어요. 파일 형식 또는 연결 상태를 확인해 주세요.');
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
  audio.addEventListener('ended',()=>{if(onEnded)onEnded();else stop();});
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
  player.setAttribute('aria-label','음악 플레이어');
  player.innerHTML=`
    <div class="dj-cover" aria-hidden="true">
      <div class="dj-orbit"></div><div class="dj-orbit"></div>
      <img src="/radio-bloom-mini.webp" alt=""><span>✦</span><span>✧</span><span>✦</span>
    </div>
    <div class="dj-mixer">
      <div class="dj-row dj-now-playing"><div><span class="dj-kicker" data-music-kind>음악</span><h2 data-music-title></h2><p class="dj-artist" data-music-artist></p></div></div>
      <div class="dj-track"><span data-elapsed>0:00</span>
      <input type="range" min="0" max="30" step="0.1" value="0" aria-label="음악 재생 위치" disabled>
      <span data-duration>0:30</span></div>
      <div class="dj-transport dj-music-controls">
        <button type="button" data-prev-track aria-label="이전 곡" title="이전 곡">⏮</button>
        <button type="button" class="dj-play"></button>
        <button type="button" class="dj-stop" aria-label="음악 정지">${icon('stop')}정지</button>
        <button type="button" data-next-track aria-label="다음 곡" title="다음 곡">⏭</button>
      </div>
      <div class="dj-row dj-volume"><span>이 기기에서만 재생돼요</span><label>${icon('voice')}
      <input type="range" min="0" max="100" value="55" aria-label="음악 음량"></label></div>
      <p class="dj-error" role="status" data-music-message></p>
      <div class="dj-playlist">
        <div class="dj-row dj-playlist-header"><h3>재생 목록 <span data-track-count></span></h3></div>
        <div class="dj-library-summary"><span data-capacity></span><button type="button" data-storage-info>저장 공간 확인</button></div>
        <div class="dj-bulk-actions">
          <button type="button" data-add-music class="primary">＋ 음악 파일 추가</button>
          <button type="button" data-add-folder hidden>폴더 추가</button>
          <input type="file" data-files accept="audio/*,.mp3,.m4a,.wav,.aac,.ogg,.flac,.opus,.aiff" multiple hidden>
          <input type="file" data-folder webkitdirectory multiple hidden>
        </div>
        <label class="dj-local-option"><input type="checkbox" data-session-only> 이번 접속에서만 재생 (저장하지 않음)</label>
        <div data-import-progress class="dj-import-progress" hidden>
          <div class="dj-row"><span data-progress-label role="status"></span><button type="button" data-import-cancel>중단</button></div>
          <progress data-progress value="0" max="100" aria-label="음악 등록 진행률"></progress>
        </div>
        <div class="dj-row dj-playlist-options"><input type="search" data-music-search placeholder="가수 · 곡명 · 장르 검색" aria-label="가수 · 곡명 · 장르 검색"></div>
        <div class="dj-library-filters">
          <select data-kind aria-label="음악 종류"><option value="all">전체 음악</option><option value="builtin">기본 음악</option><option value="local">내 음악</option></select>
          <select data-sort aria-label="목록 표시 순서"><option value="added">추가 순</option><option value="title">곡명 순</option><option value="artist">가수명 순</option></select>
          <button type="button" data-shuffle aria-pressed="false" title="랜덤 재생">⇄ 랜덤</button>
          <button type="button" data-repeat aria-pressed="false" title="목록 반복">↻ 반복</button>
        </div>
        <div class="dj-tracklist" data-track-list aria-label="재생할 음악"></div>
        <div class="dj-row dj-pagination">
          <button type="button" data-page-prev aria-label="이전 목록 페이지">이전</button>
          <span data-page-label aria-live="polite"></span>
          <button type="button" data-page-next aria-label="다음 목록 페이지">다음</button>
        </div>
        <div class="dj-edit" data-edit hidden>
          <label>노래 제목<input data-edit-title maxlength="180"></label>
          <label>가수명<input data-edit-artist maxlength="180" placeholder="가수 정보 없음"></label>
          <div class="dj-row"><button type="button" data-edit-cancel>취소</button><button type="button" data-edit-save class="primary">저장</button></div>
        </div>
        <p class="dj-note">내 음악 최대 1,000곡을 기본 ${builtInTracks.length}곡과 함께 재생할 수 있어요. 서버 전송 없이 브라우저에 저장하며 저장 공간이 부족하면 이번 접속에서만 재생합니다.</p>
        <p class="dj-note" data-library-status role="status"></p>
        <details class="dj-music-credits"><summary>기본 음악 출처</summary>
          <p>AI 생성 음원: 보컬 없는 오리지널 방송용 짧은 연주곡(${builtInTracks.filter(t=>t.kind==='AI 음악').length}곡). 클래식·민요: 퍼블릭 도메인 악보를 바탕으로 한 디지털 연주이며 기존 가수의 녹음이 아닙니다.</p>
          <p><a href="https://imslp.org/wiki/Prelude_and_Fugue_in_C_major,_BWV_846_(Bach,_Johann_Sebastian)" target="_blank" rel="noopener">바흐: Bach-Gesellschaft 1866년판</a> · <a href="https://imslp.org/wiki/The_Boston_Melodeon_(White,_Edward_Little)" target="_blank" rel="noopener">송년가: Boston Melodeon 1846년판</a></p>
        </details>
      </div>
      <audio preload="metadata"></audio>
    </div>
    <div class="dj-caption-bar" aria-label="하단 음악 안내 자막">
      <div class="dj-caption-inner"><span class="dj-caption-label">음악 안내</span><div><p data-caption-main role="status" aria-live="polite"></p><p data-caption-hint>음악 파일을 추가하거나 곡명을 눌러 재생하세요.</p></div></div>
    </div>`;
  const portal=mountPortal(root,{playSample:()=>selectTrack(0,true)});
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
      updateCaption();
    }else if(type==='time'){
      seek.value=value;
      seek.setAttribute('aria-valuetext',clock(value));
      find('[data-elapsed]').textContent=clock(value);
    }else{
      voiceMessage.textContent=value.includes('음성')?value:'';
      musicMessage.textContent=value.includes('음악')?value:'';
      if(value.includes('음악'))updateCaption(value);
    }
  }
  let tracks=builtInTracks.map(track=>({...track})),current=0,repeat=false,shuffle=false,currentBlobUrl='',editingId=null;
  let page=0,shuffleQueue=[],playedHistory=[],importing=false,cancelImport=false;
  const list=find('[data-track-list]'),libraryStatus=find('[data-library-status]'),search=find('[data-music-search]');
  const status=text=>{libraryStatus.textContent=text;};
  function updateCaption(hint){
    const t=tracks[current];if(!t)return;
    find('[data-caption-main]').textContent=`${audio.paused?'선택된 곡':'지금 재생 중'} · ${titleText(t)} — ${artistText(t)}`;
    if(hint!==undefined)find('[data-caption-hint]').textContent=hint;
  }
  const updateCapacity=()=>{
    find('[data-track-count]').textContent=`${tracks.length.toLocaleString('ko-KR')}곡`;
    portal.updateMusic(tracks.length);
    find('[data-capacity]').textContent=`내 음악 최대 ${MAX_LOCAL_TRACKS.toLocaleString('ko-KR')}곡 · 추가 가능 ${Math.max(0,MAX_TRACKS-tracks.length).toLocaleString('ko-KR')}곡`;
    find('[data-add-music]').disabled=importing||tracks.length>=MAX_TRACKS;
    find('[data-add-folder]').disabled=importing||tracks.length>=MAX_TRACKS;
  };
  const titleText=track=>track.title||'제목 정보 없음';
  const artistText=track=>track.artist||'가수 정보 없음';
  function renderList(){
    list.replaceChildren();
    updateCapacity();
    const result=libraryPage(tracks,{query:search.value,kind:find('[data-kind]').value,sort:find('[data-sort]').value,page});
    page=result.page;
    find('[data-page-label]').textContent=`${result.total.toLocaleString('ko-KR')}곡 · ${page+1} / ${result.pages} 페이지`;
    find('[data-page-prev]').disabled=page===0;
    find('[data-page-next]').disabled=page===result.pages-1;
    result.rows.forEach(({track,index:i})=>{
      const row=document.createElement('div');
      row.className='dj-song'+(current===i?' dj-song-current':'');
      const choose=document.createElement('button');choose.type='button';choose.className='dj-song-select';
      choose.setAttribute('aria-label',`${titleText(track)} / ${artistText(track)} 재생`);
      if(current===i)choose.setAttribute('aria-current','true');
      const indicator=document.createElement('span');indicator.className='dj-song-indicator';indicator.textContent=current===i?'♪':String(i+1);
      const desc=document.createElement('span');desc.className='dj-song-desc';
      const name=document.createElement('strong');name.textContent=titleText(track);
      const artist=document.createElement('small');artist.textContent=`${artistText(track)} · ${track.temporary?'임시 음악':track.kind}${track.genre?' · '+track.genre:''}`;
      desc.append(name,artist);choose.append(indicator,desc);
      choose.onclick=()=>{selectTrack(i,true);if(shuffle)resetShuffle();};row.append(choose);
      if(track.blob){
        const edit=document.createElement('button');edit.type='button';edit.textContent='수정';edit.setAttribute('aria-label',`${titleText(track)} 정보 수정`);
        edit.onclick=()=>{editingId=track.id;find('[data-edit-title]').value=track.title;find('[data-edit-artist]').value=track.artist||'';find('[data-edit]').hidden=false;find('[data-edit-title]').focus();};
        const remove=document.createElement('button');remove.type='button';remove.textContent='삭제';remove.setAttribute('aria-label',`${titleText(track)} 삭제`);
        remove.onclick=async()=>{
          if(!confirm(`재생 목록에서 “${titleText(track)}”을(를) 삭제할까요? 원본 파일은 삭제되지 않습니다.`))return;
          try{if(!track.temporary)await musicDB('delete',track.id);}catch{status('기기 저장소에서 삭제하지 못했어요.');return;}
          const index=tracks.findIndex(t=>t.id===track.id);if(index<0)return;
          const wasCurrent=index===current;
          if(wasCurrent)controls.stop();
          tracks.splice(index,1);
          if(wasCurrent)selectTrack(Math.min(index,tracks.length-1),false);
          else{if(index<current)current--;renderList();}
          if(editingId===track.id){editingId=null;find('[data-edit]').hidden=true;}
          status('음악을 목록에서 삭제했어요.');
        };
        row.append(edit,remove);
      }
      list.append(row);
    });
    if(!list.childElementCount){const empty=document.createElement('p');empty.className='dj-note';empty.textContent='검색 결과가 없어요.';list.append(empty);}
  }
  function updateMetadata(){
    const t=tracks[current];if(!t)return;
    find('[data-music-title]').textContent=titleText(t);
    find('[data-music-artist]').textContent=artistText(t);
    find('[data-music-kind]').textContent=t.kind;
    find('[data-duration]').textContent=t.duration?clock(t.duration):'--:--';
    updateCaption();
    if('mediaSession' in navigator&&typeof MediaMetadata==='function'){
      try{navigator.mediaSession.metadata=new MediaMetadata({title:titleText(t),artist:artistText(t),album:'라디오메이트'});}catch{}
    }
  }
  function selectTrack(index,autoplay=false){
    if(index<0||index>=tracks.length)return;
    controls.stop();current=index;seek.disabled=true;seek.max=String(tracks[index].duration||0);
    if(currentBlobUrl)URL.revokeObjectURL(currentBlobUrl);
    const t=tracks[current];currentBlobUrl=t.blob?URL.createObjectURL(t.blob):'';
    audio.src=currentBlobUrl||t.url;
    musicMessage.textContent='';updateMetadata();renderList();audio.load();
    if(autoplay)void controls.toggleMusic();
  }
  function resetShuffle(){shuffleQueue=shuffleIds(tracks,tracks[current]?.id);playedHistory=[];}
  function nextIndex(manual=false){
    if(!shuffle)return current+1<tracks.length?current+1:(repeat||manual?0:-1);
    while(shuffleQueue.length){
      const id=shuffleQueue.shift(),i=tracks.findIndex(t=>t.id===id);
      if(i>=0&&i!==current){playedHistory.push(tracks[current].id);return i;}
    }
    if(repeat||manual){
      shuffleQueue=shuffleIds(tracks,tracks[current]?.id);
      const id=shuffleQueue.shift(),i=tracks.findIndex(t=>t.id===id);
      if(i>=0){playedHistory.push(tracks[current].id);return i;}
      return tracks.length===1?0:-1;
    }
    return -1;
  }
  function advance(manual=false){
    const index=nextIndex(manual);
    if(index>=0)selectTrack(index,true);
    else{controls.stop();updateCaption('재생 목록의 모든 곡을 재생했습니다.');}
  }
  function previous(){
    if(shuffle){
      while(playedHistory.length){
        const id=playedHistory.pop(),index=tracks.findIndex(t=>t.id===id);
        if(index>=0&&index!==current){shuffleQueue.unshift(tracks[current].id);selectTrack(index,true);return;}
      }
    }
    selectTrack((current+tracks.length-1)%tracks.length,true);
  }
  const controls=setupAudio({audio,synth:window.speechSynthesis,Utterance:window.SpeechSynthesisUtterance,display,onEnded:()=>advance(false)});
  display('voice',false);display('playing',false);
  play.onclick=controls.toggleMusic;
  find('.dj-stop').onclick=controls.stop;
  find('[data-prev-track]').onclick=previous;
  find('[data-next-track]').onclick=()=>advance(true);
  find('[data-repeat]').onclick=e=>{repeat=!repeat;e.currentTarget.setAttribute('aria-pressed',String(repeat));updateCaption(repeat?'목록 반복 재생이 켜졌습니다.':'목록 반복 재생이 꺼졌습니다.');};
  find('[data-shuffle]').onclick=e=>{shuffle=!shuffle;resetShuffle();e.currentTarget.setAttribute('aria-pressed',String(shuffle));updateCaption(shuffle?'랜덤 재생이 켜졌습니다. 한 순환 안에서 중복 재생하지 않습니다.':'추가 순서대로 재생합니다.');};
  const refreshFilter=()=>{page=0;renderList();};
  search.oninput=refreshFilter;
  find('[data-kind]').onchange=refreshFilter;
  find('[data-sort]').onchange=refreshFilter;
  find('[data-page-prev]').onclick=()=>{page--;renderList();list.scrollTop=0;};
  find('[data-page-next]').onclick=()=>{page++;renderList();list.scrollTop=0;};
  audio.addEventListener('loadedmetadata',()=>{
    if(Number.isFinite(audio.duration)&&audio.duration>0){seek.max=String(audio.duration);seek.disabled=false;tracks[current].duration=audio.duration;find('[data-duration]').textContent=clock(audio.duration);}
  });
  seek.oninput=()=>{audio.currentTime=Number(seek.value);display('time',audio.currentTime);};
  volume.oninput=()=>{audio.volume=Number(volume.value)/100;};
  volume.oninput();
  if(Math.abs(audio.volume-.55)>.01)volume.parentElement.textContent='기기 볼륨으로 조절';
  const files=find('[data-files]'),folder=find('[data-folder]');
  const progress=find('[data-import-progress]'),bar=find('[data-progress]');
  const prettyBytes=n=>n>=1024**3?`${(n/1024**3).toFixed(1)} GB`:`${Math.round(n/1024**2)} MB`;
  find('[data-storage-info]').onclick=async()=>{
    if(!navigator.storage?.estimate){status('이 브라우저에서 저장 공간 확인을 지원하지 않아요.');return;}
    try{
      const {usage,quota}=await navigator.storage.estimate();
      if(!Number.isFinite(usage)||!Number.isFinite(quota))throw Error('unknown quota');
      status(`이 사이트의 브라우저 추정 저장 가능 공간: ${prettyBytes(Math.max(0,quota-usage))}. 실제 사용 가능량은 기기 설정에 따라 달라요.`);
    }catch{status('저장 공간을 확인하지 못했어요.');}
  };
  find('[data-add-music]').onclick=()=>files.click();
  if('webkitdirectory' in folder){find('[data-add-folder]').hidden=false;find('[data-add-folder]').onclick=()=>folder.click();}
  find('[data-import-cancel]').onclick=()=>{cancelImport=true;updateCaption('추가 작업을 중단하고 처리한 곡만 유지합니다.');};
  let loadSaved=Promise.resolve();
  async function addFiles(selected){
    if(!selected.length||importing)return;
    importing=true;cancelImport=false;updateCapacity();
    progress.hidden=false;bar.max=selected.length;bar.value=0;
    let count=0,temporary=0,duplicates=0,invalid=0,limited=0,processed=0;
    let sessionOnly=find('[data-session-only]').checked;
    const keys=new Set(),batch=[];
    await loadSaved;
    for(const t of tracks)if(t.blob)keys.add(fileKey(t.fileName,t.blob.size,t.modified));
    function progressText(){
      bar.value=processed;
      const text=`${processed.toLocaleString('ko-KR')} / ${selected.length.toLocaleString('ko-KR')}개 확인 · ${(count+temporary).toLocaleString('ko-KR')}곡 등록`;
      find('[data-progress-label]').textContent=text;
      updateCaption(text);
    }
    async function flush(){
      if(!batch.length)return;
      const records=batch.splice(0);
      if(!sessionOnly){
        try{await saveMusicBatch(records);count+=records.length;tracks.push(...records);return;}
        catch{sessionOnly=true;}
      }
      temporary+=records.length;
      tracks.push(...records.map(t=>({...t,temporary:true})));
    }
    try{
      for(const file of selected){
        if(cancelImport)break;
        processed++;
        if(tracks.length+batch.length>=MAX_TRACKS){limited=selected.length-processed+1;processed=selected.length;break;}
        if(!isAudioFile(file)){invalid++;continue;}
        const key=fileKey(file.name,file.size,file.lastModified);
        if(keys.has(key)){duplicates++;continue;}
        try{
          const metadata=await fileMetadata(file);
          const track={...metadata,id:crypto.randomUUID(),blob:file,fileName:file.name,modified:file.lastModified,added:Date.now()};
          keys.add(key);batch.push(track);
        }catch{invalid++;}
        if(batch.length>=12){await flush();progressText();renderList();await new Promise(resolve=>setTimeout(resolve,0));}
        else if(processed%20===0)progressText();
      }
      await flush();
    }finally{
      if(shuffle)resetShuffle();
      importing=false;progressText();progress.hidden=true;
      renderList();
      const parts=[`${count+temporary}곡 등록 완료 (저장 ${count}곡 · 임시 ${temporary}곡)`];
      if(duplicates)parts.push(`중복 ${duplicates}개 제외`);
      if(invalid)parts.push(`지원되지 않는 형식 또는 크기 ${invalid}개 제외`);
      if(limited)parts.push(`1,000곡 제한으로 ${limited}개 미등록`);
      if(cancelImport)parts.push('사용자 중단');
      status(parts.join(' · '));updateCaption(parts.join(' · '));
    }
  }
  for(const input of [files,folder])input.onchange=()=>{
    const selected=Array.from(input.files||[]);input.value='';
    void addFiles(selected);
  };
  find('[data-edit-cancel]').onclick=()=>{editingId=null;find('[data-edit]').hidden=true;};
  find('[data-edit-save]').onclick=async()=>{
    const track=tracks.find(t=>t.id===editingId);if(!track)return;
    const updated={...track,title:find('[data-edit-title]').value.trim()||'제목 정보 없음',artist:find('[data-edit-artist]').value.trim()};
    try{if(!updated.temporary)await musicDB('put',updated);}catch{status('음악 정보를 저장하지 못했어요.');return;}
    const index=tracks.findIndex(t=>t.id===updated.id);if(index!==-1)tracks[index]=updated;
    if(index===current)updateMetadata();
    editingId=null;find('[data-edit]').hidden=true;renderList();status('음악 정보를 저장했어요.');
  };
  selectTrack(0,false);
  loadSaved=musicDB('getAll').then(saved=>{
    const ids=new Set(tracks.map(t=>t.id));tracks.push(...saved.filter(t=>t.blob&&!ids.has(t.id)).sort((a,b)=>a.added-b.added));if(shuffle)resetShuffle();renderList();
  }).catch(()=>status('이 브라우저에서는 저장을 지원하지 않을 수 있어요. 임시 음악 재생은 가능합니다.'));
  updateCaption('음악 파일이나 폴더를 추가해 최대 1,000곡을 재생할 수 있습니다.');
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
  window.addEventListener('pagehide',event=>{controls.stopAll();if(!event.persisted&&currentBlobUrl)URL.revokeObjectURL(currentBlobUrl);});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)controls.stopAll();});
  draw();
  return {
    stop:controls.stopAll,
    update(nextState){
      portal.updateAccount(nextState);
      // 서버가 같은 상태를 반복해서 보낼 때 미리보기와 낭독이 끊기지 않도록 합니다.
      if(['signedIn','phase','managerReady','commandChecked'].every(k=>state[k]===nextState[k]))return;
      state=nextState;
      preview=null;
      draw();
    }
  };
}
