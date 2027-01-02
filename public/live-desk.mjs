// 라디오메이트 라이브 데스크. 설정 저장은 기존 버전 검사·자동 백업 경로를 공유한다.
// 보상은 별도의 1회성 요청으로, 미리보기는 브라우저 안에서만 처리한다.
import {GAME_NAMES,MAX_COOLDOWN,MAX_REWARD,MAX_SPINS,wheelOdds,wheelSlices} from './game-rules.mjs';

const enc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=n=>Number(n||0).toLocaleString('ko-KR');
const stamp=t=>new Date(t).toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit'});
const tabNames={welcome:'방송 인사',games:'게임 시간',wheel:'후원 룰렛',give:'보상 지급'};
const examples=[
  ['welcomeEnabled','입장','welcome','스푼 매니저로 지정한 뒤 입장 이벤트를 받으면 이 방송에서 한 번 인사해요.'],
  ['firstChatEnabled','첫 채팅','firstChatGreeting','명령을 제외한 첫 대화에 한 번만 보내요. 신규 안내와 겹치면 이 인사를 먼저 보내요.'],
  ['likeGreetingEnabled','좋아요','likeGreeting','하트를 보내 준 청취자에게 감사 인사를 전해요.'],
  ['followGreetingEnabled','새 팬','followGreeting','봇이 매니저이고 events.follow 권한을 승인받았을 때만 방송 중 새 팔로우에 반응해요.'],
  ['farewellEnabled','퇴장 추정','farewellGreeting','1분마다 확인한 전체 목록에서 두 번 연속 사라진 경우만 안내해요. 실제 퇴장 시각과 차이가 있어요.']
];
const gameToggles=new Set(['fishing','odd','dice','slots','rps','numberGuess']);
const control=(key,title,checked)=>`<label class="ld-switch"><input type="checkbox" data-setting="${key}" ${checked?'checked':''}><span>${title}</span></label>`;
const section=(name,lead,body)=>`<section class="ld-box"><div class="ld-copy"><h2>${name}</h2><p>${lead}</p></div>${body}</section>`;

export function deskLink(target='welcome',label='라이브 데스크'){
  return `<button type="button" data-page="desk" data-desk-target="${target}">${label} <span aria-hidden="true">→</span></button>`;
}
export function deskBanner(){
  return `<aside class="ld-banner"><div><b>라이브 데스크</b><p>인사말과 게임 시간을 정하고 방송 중에 보상을 건네세요.</p></div>
    <div>${deskLink('welcome','방송 인사')}${deskLink('games','게임 시간')}${deskLink('wheel','후원 룰렛')}${deskLink('give','보상 지급')}</div></aside>`;
}
function greetings(s){
  return section('청취자를 맞이하는 다섯 가지 인사','{name}은 청취자 닉네임으로 바뀌어요. 첫 채팅·새 팬·퇴장에는 {dj}로 방송 이름도 넣을 수 있어요.',
    `<div class="ld-greetings">${examples.map(([key,label,field,help])=>`
    <div class="ld-greeting">
      ${control(key,label,s[key])}
      <p>${help}</p>
      <label class="ld-input">${label} 인사말<input data-field="${field}" type="text" maxlength="${field==='welcome'?500:field==='likeGreeting'?200:150}" value="${enc(s[field])}"></label>
      <output data-try="${field}"></output>
      ${field==='welcome'?control('smartWelcome','첫 방문·기념일에는 상황에 맞는 인사로 바꾸기',s.smartWelcome):''}
    </div>`).join('')}
    <div class="ld-greeting ld-instructions"><strong>입장이나 팔로우가 보이지 않나요?</strong>
      <p>스푼에서 봇을 매니저로 지정하고 연결 상태를 확인하세요. 목록 조회는 listeners.read 권한이 필요해요.</p>
      <p>조용 모드와 봇 전원을 확인하세요. 먼저 보내는 인사에는 시간당 발언 상한이 적용돼요.</p>
      <button type="button" data-page="settings">연결과 운영 설정 열기</button></div></div>`);
}

function games(s){
  const fields=Object.entries(GAME_NAMES).map(([key,title])=>{
    const label=gameToggles.has(key)?control(key,title,s[key]):`<strong>${title}</strong>`;
    return `<div class="ld-game">${label}
      <label><input data-cooldown="${key}" aria-label="${title} 개인 대기 시간 (초)" type="number" inputmode="numeric" min="0" step="1" max="${MAX_COOLDOWN}" value="${s.gameCooldowns[key]??''}" placeholder="기본 ${s.cooldown}"> 초</label>
    </div>`;
  }).join('');
  return section('같은 게임을 다시 할 수 있는 시간',`빈칸은 공통 대기 ${s.cooldown}초를 적용해요. 0초로 두면 이 게임의 개인 대기만 사라집니다. 방송 응답 간격과 도배 방지는 유지돼요.`,
    `<div class="ld-chips"><button type="button" data-speed="short">빠른 진행</button><button type="button" data-speed="off">모두 0초</button><button type="button" data-speed="default">모두 기본값</button></div>
    <div class="ld-game-list">${fields}</div>${control('gameControlDjOnly','게임 켜기도 DJ만 허용',s.gameControlDjOnly)}
    <p>DJ 채팅으로 <code>!쿨타임 낚시 5</code> 또는 <code>!쿨타임 낚시 기본</code>을 입력해도 바뀝니다. <code>!게임대기</code>로 현재 설정을 확인하세요.</p>`)+
    section('청취자용 게임 안내','PT는 이 방송의 게임 점수입니다. 현금 교환과 결제는 지원하지 않아요.',
    `<dl class="ld-help"><dt>!주사위 100</dt><dd>메이트와 한 번씩 굴려 큰 쪽이 이겨요. 승리하면 건 점수만큼 얻고, 지면 잃어요. 같은 숫자는 무승부예요. 1~6을 쓰면 기존 숫자 맞히기가 열려요.</dd>
    <dt>!슬롯</dt><dd>점수 변동 없이 연습해요. <b>!슬롯 100</b>처럼 점수를 입력하면 4가지 그림 중 3개가 같을 때 +6배, 두 개만 같을 때 0, 모두 다르면 −1배예요.</dd>
    <dt>!게임전적</dt><dd>오늘의 주사위 대결과 슬롯 전적을 확인해요. 홀짝과 함께 하루 이익 50만 PT 이내에서만 플레이할 수 있어요.</dd></dl><button type="button" data-page="games">낚시·일반 룰렛·퀴즈 세부 설정</button>`);
}

function rewardRow(item){
  return `<div class="ld-prize" data-prize-id="${enc(item.id)}">
    <label class="ld-input"><span>보상 이름</span><input data-prize="name" maxlength="40" type="text" value="${enc(item.name)}"></label>
    <label class="ld-input"><span>가중치</span><input data-prize="weight" type="number" min="1" max="100000" inputmode="numeric" value="${item.weight}"></label>
    <label class="ld-switch"><input data-prize="miss" type="checkbox" ${item.miss?'checked':''}>꽝</label>
    <span data-odds></span><button type="button" data-drop-prize aria-label="${enc(item.name||'보상')} 삭제">삭제</button>
  </div>`;
}
function wheel(s){
  return `<div class="ld-wheel-layout">
    ${section('후원 룰렛','일반 !룰렛과 보상 목록을 따로 관리해요. 청취자가 가진 권만 사용할 수 있습니다.',
    `<div class="ld-options">${control('sponsorWheel','후원 룰렛 사용',s.sponsorWheel)}${control('sponsorAuto','기준 후원에 룰렛권 자동 지급',s.sponsorAuto)}</div>
     <div class="ld-pair"><label class="ld-input">한 번에 몇 스푼 이상<input type="number" min="1" max="100000000" inputmode="numeric" data-field="sponsorMin" value="${s.sponsorMin}"></label>
     <label class="ld-input">한 번에 지급할 장수<input type="number" min="1" max="${MAX_REWARD}" inputmode="numeric" data-field="sponsorCount" value="${s.sponsorCount}"></label></div>
     <p data-sponsor-note></p><p><code>!후원룰렛 3</code>처럼 1~${MAX_SPINS}장을 한꺼번에 사용해요. 당첨은 <code>!킵</code>, 꽝은 <code>!킵 꽝</code>에서 확인할 수 있어요. 사용하지 않은 룰렛권은 달이 바뀌어도 남아요.</p>`)}
    <section class="ld-box ld-stage" aria-label="후원 룰렛 시연">
      <div class="ld-wheel-frame" aria-hidden="true"><div data-wheel></div><span>RM</span></div>
      <output aria-live="polite" data-wheel-result>보상 지급 없이 시험해 보세요.</output>
      <div class="ld-chips"><button type="button" data-wheel-trial>미리 돌리기</button><button type="button" data-wheel-replay disabled>최근 결과 다시 보기</button></div>
    </section>
  </div>${section('룰렛 항목과 당첨 확률','가중치의 합을 100%로 계산해요. 채팅에서 !후원확률로 저장된 확률을 확인할 수 있어요. 꽝은 킵에 쌓이지 않아요.',
    `<div data-prize-list>${s.sponsorRewards.map(rewardRow).join('')}</div>
    <button type="button" data-add-prize>＋ 항목 추가</button> <span data-prize-count></span>`)}`;
}

function give(){
  return `<div class="ld-wheel-layout">${section('한 명에게 보상 건네기','이 방송에 참여한 청취자만 선택할 수 있어요. 닉네임이 같으면 뒤에 표시된 ID 일부를 확인하세요.',
    `<form data-gift class="ld-form">
     <label class="ld-input">청취자 검색<input type="search" data-gift-search placeholder="닉네임 또는 ID 일부" autocomplete="off"></label>
     <label class="ld-input">받는 청취자<select name="user" required></select></label>
     <output data-balance>청취자를 선택하세요.</output>
     <div class="ld-pair"><label class="ld-input">보상 종류<select name="kind"><option value="wheelTickets">후원 룰렛권</option><option value="tickets">복권</option></select></label>
     <label class="ld-input">수량 (장)<input type="number" name="amount" min="1" max="${MAX_REWARD}" value="1" required inputmode="numeric"></label></div>
     <label class="ld-input">사유<input type="text" name="reason" maxlength="100" placeholder="예) 오늘 퀴즈 정답" required></label>
     <div class="ld-chips"><button type="submit" class="primary" value="grant">지급하기</button><button type="submit" value="deduct">회수하기</button></div>
     <output role="status" data-gift-status></output></form>`)}
     ${section('최근 게임 보상','자동 지급과 라이브 데스크 지급·회수 내역을 최신순으로 표시해요.',
      `<div data-rewards-log></div><button type="button" data-page="records">운영 기록 더 보기</button>`)}</div>`;
}

export function deskView(room){
  const s=room.settings;
  return `<div class="live-desk">
    <div class="ld-top"><div><span class="ld-tag">RADIO MATE</span><h2>${enc(room.name)}</h2>
    <p data-live-summary></p></div>
    <div class="ld-top-actions">${control('requests','신청곡 접수',s.requests)}<button type="button" data-page="songs">대기열 <span data-queue-size>${room.songs.length}</span>곡 →</button></div></div>
    <div class="ld-tabs" role="group" aria-label="라이브 데스크 메뉴">${Object.entries(tabNames).map(([key,text])=>`<button type="button" data-pane="${key}" aria-controls="desk-${key}">${text}</button>`).join('')}</div>
    <div id="desk-welcome" hidden>${greetings(s)}</div><div id="desk-games" hidden>${games(s)}</div><div id="desk-wheel" hidden>${wheel(s)}</div><div id="desk-give" hidden>${give()}</div>
    <div class="ld-save"><span data-save-hint>변경 사항은 저장 후 다음 이벤트부터 적용돼요.</span><button type="button" class="primary" data-action="save">설정 저장</button></div>
  </div>`;
}

function readPrizes(root){
  return [...root.querySelectorAll('[data-prize-id]')].map(row=>({
    id:row.dataset.prizeId,name:row.querySelector('[data-prize="name"]').value.trim(),
    weight:Number(row.querySelector('[data-prize="weight"]').value),miss:row.querySelector('[data-prize="miss"]').checked
  }));
}
export function collectDesk(root,s){
  if(!root)return;
  const cooldowns={};
  for(const input of root.querySelectorAll('[data-cooldown]')){
    if(!input.validity.valid)throw Error(GAME_NAMES[input.dataset.cooldown]+' 대기 시간을 0~3,600초로 입력하세요.');
    if(input.value!=='')cooldowns[input.dataset.cooldown]=Number(input.value);
  }
  s.gameCooldowns=cooldowns;
  s.sponsorRewards=readPrizes(root);
}

export function peopleForDesk(room){
  const people=new Map();
  for(const [id,u] of Object.entries(room.seen||{}))people.set(id,{id,name:u.name||'청취자'});
  for(const [id,u] of Object.entries(room.users||{}))people.set(id,{id,name:u.name||'청취자',tickets:u.tickets,wheelTickets:u.wheelTickets});
  return [...people.values()].sort((a,b)=>a.name.localeCompare(b.name,'ko')||a.id.localeCompare(b.id));
}
function bindGifts(root,room,{api,toast}){
  const form=root.querySelector('[data-gift]'),els=form.elements,person=els.user,search=form.querySelector('[data-gift-search]');
  const status=form.querySelector('[data-gift-status]'),balance=form.querySelector('[data-balance]'),log=root.querySelector('[data-rewards-log]');
  let people=[],lastRequest,submitting=false;
  const selected=()=>people.find(p=>p.id===person.value);
  const identify=p=>p.name+' · '+p.id.slice(-6);
  function describe(){
    const p=selected();
    balance.textContent=p?`현재 복권 ${fmt(p.tickets)}장 · 룰렛권 ${fmt(p.wheelTickets)}장`:'청취자를 선택하세요.';
    for(const b of form.querySelectorAll('button'))b.disabled=submitting||!p;
  }
  function filter(){
    const old=person.value,q=search.value.trim().toLowerCase();
    const matches=people.filter(p=>identify(p).toLowerCase().includes(q));
    const choices=matches.slice(0,100);
    const current=matches.find(p=>p.id===old);
    if(current&&!choices.includes(current))choices.unshift(current);
    person.replaceChildren(new Option(matches.length?`청취자 ${matches.length}명 중 선택`:people.length?'일치하는 청취자가 없어요':'청취자 참여를 기다리고 있어요',''),
      ...choices.map(p=>new Option(identify(p),p.id)));
    if(current)person.value=old;
    describe();
  }
  function refresh(next){
    people=peopleForDesk(next);
    filter();
    const events=(next.logs||[]).filter(item=>item.type==='game-reward').slice(0,7);
    log.innerHTML=events.length?events.map(({user,data,time})=>{
      const name=next.users[user]?.name||'청취자';
      return `<div class="ld-event"><span>${enc(name)} <small>${stamp(time)}</small></span>
        <b>${data.kind==='tickets'?'복권':'룰렛권'} ${data.amount>0?'+':''}${fmt(data.amount)}장</b>
        <p>${enc(data.reason)}</p></div>`;
    }).join(''):'<p>아직 지급한 보상이 없어요.</p>';
  }
  search.addEventListener('input',filter);
  person.addEventListener('change',describe);
  form.addEventListener('input',()=>{status.textContent='';});
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const p=selected();
    if(!p||submitting||!event.submitter)return;
    const kind=els.kind.value,reason=els.reason.value.trim();
    const amount=Number(els.amount.value)*(event.submitter.value==='deduct'?-1:1);
    if(!reason){status.textContent='사유를 입력해 주세요.';els.reason.focus();return;}
    if((p[kind]||0)+amount<0){status.textContent='보유 장수보다 많이 회수할 수 없어요.';return;}
    const payload={user:p.id,kind,amount,reason};
    const summary=identify(p)+' / '+(kind==='tickets'?'복권':'후원 룰렛권')+' '+fmt(Math.abs(amount))+'장 '+(amount<0?'회수':'지급');
    if(!window.confirm(summary+'\n사유  '+reason+'\n이대로 진행할까요?'))return;
    // 네트워크 오류 뒤 같은 내용으로 재시도하면 원래의 요청 번호를 사용한다.
    const key=JSON.stringify(payload);
    if(lastRequest?.key!==key)lastRequest={key,requestId:crypto.randomUUID()};
    submitting=true;describe();status.textContent='처리하고 있습니다…';
    try{
      const result=await api('/api/game-reward',{...payload,requestId:lastRequest.requestId});
      lastRequest=null;
      if(!result.duplicate)p[kind]=result.balance;
      status.textContent=result.text;toast(result.text);
      els.reason.value='';els.amount.value='1';
      try{refresh(await api('/api/room'));}catch{status.textContent+=' · 목록은 다음 동기화 때 갱신돼요.';}
    }catch(error){status.textContent=error.message;}
    finally{submitting=false;describe();}
  });
  refresh(room);
  return next=>{if(!submitting&&document.activeElement!==person)refresh(next);};
}

function bindWheel(root,room,dirty){
  const q=selector=>root.querySelector(selector);
  const wheel=q('[data-wheel]'),result=q('[data-wheel-result]'),list=q('[data-prize-list]');
  const trial=q('[data-wheel-trial]'),replay=q('[data-wheel-replay]');
  let last=room.lastWheel,angle=0,pending=false,animation,drawTimer;
  const saved=JSON.stringify(room.settings.sponsorRewards);
  function update(){
    const items=readPrizes(root),slices=wheelSlices(items);
    const valid=items.length>0&&items.every(p=>p.name&&Number.isInteger(p.weight)&&p.weight>=1&&p.weight<=100000);
    q('[data-prize-count]').textContent=items.length+' / 30개';
    q('[data-add-prize]').disabled=items.length>=30;
    list.querySelectorAll('[data-prize-id]').forEach((row,i)=>{
      row.querySelector('[data-drop-prize]').disabled=items.length<=1;
      const label=row.querySelector('[data-odds]'),slice=slices[i];
      label.textContent=valid?wheelOdds(slice.fraction):'—';
      label.style.setProperty('--swatch',slice.color);
    });
    trial.disabled=!valid;
    wheel.style.background=valid?'conic-gradient('+slices.map(s=>s.color+' '+(s.start*100)+'% '+(s.end*100)+'%').join(',')+')':'#e6dff0';
    replay.disabled=!valid||!last||saved!==JSON.stringify(items)||last.revision!==(room.settingsRevision||0)||!items.some(i=>i.id===last.results.at(-1));
    const enabled=q('[data-setting="sponsorWheel"]').checked&&q('[data-setting="sponsorAuto"]').checked;
    q('[data-sponsor-note]').textContent=enabled?`한 건에 ${fmt(q('[data-field="sponsorMin"]').value)}스푼 이상이면 ${fmt(q('[data-field="sponsorCount"]').value)}장씩 한 번 지급해요. 같은 후원은 한 번만 계산해요.`:'지금 설정에서는 자동 지급이 꺼져 있어요. 보상 지급에서 직접 줄 수 있습니다.';
  }
  function stop(){
    animation?.cancel();
    clearTimeout(drawTimer);
    result.textContent='미리 돌리기는 룰렛권이나 킵을 바꾸지 않아요.';
  }
  function spin(preview){
    const items=readPrizes(root),slices=wheelSlices(items);
    const random=Math.random();
    const index=preview?slices.findIndex(s=>random<s.end):items.findIndex(i=>i.id===last?.results.at(-1));
    if(index<0||(!preview&&replay.disabled)||trial.disabled)return;
    stop();
    const item=items[index];
    const outcome=(preview?'시연':`${stamp(last.at)} · 최근 ${last.results.length}회 중 마지막`)+' · '+item.name+(item.miss?' (꽝)':'');
    const next=angle+360*4+(360-360*slices[index].center-angle%360+360)%360;
    const duration=matchMedia('(prefers-reduced-motion: reduce)').matches?0:1550;
    wheel.style.transform=`rotate(${next}deg)`;
    if(duration&&wheel.animate)animation=wheel.animate([{transform:`rotate(${angle}deg)`},{transform:`rotate(${next}deg)`}],{duration,easing:'cubic-bezier(.16,.64,.21,1)'});
    angle=next;
    result.textContent=preview?'시연 중 · 지급 없음':'최근 결과를 다시 보는 중';
    drawTimer=setTimeout(()=>{result.textContent=outcome;},duration);
  }
  trial.onclick=()=>spin(true);
  replay.onclick=()=>spin(false);
  function mutate(){stop();update();dirty(true);}
  list.addEventListener('input',mutate);
  root.addEventListener('input',e=>{if((e.target.dataset.field||e.target.dataset.setting||'').startsWith('sponsor'))update();});
  q('[data-add-prize]').onclick=()=>{
    if(list.children.length>=30)return;
    list.insertAdjacentHTML('beforeend',rewardRow({id:crypto.randomUUID(),weight:1,name:'',miss:false}));
    list.lastElementChild.querySelector('input').focus();mutate();
  };
  list.addEventListener('click',e=>{
    if(e.target.closest('[data-drop-prize]')&&list.children.length>1){e.target.closest('[data-prize-id]').remove();mutate();}
  });
  function showLatest(){
    if(!pending||q('#desk-wheel').hidden||replay.disabled)return;
    pending=false;spin(false);
  }
  update();
  return {showLatest,refresh(next){
    if(!next.lastWheel||next.lastWheel.id===last?.id)return;
    last=next.lastWheel;pending=true;update();showLatest();
  }};
}

export function mountDesk(root,room,{api,toast,dirty,initial,onPane}){
  const q=selector=>root.querySelector(selector);
  const refreshGift=bindGifts(root,room,{api,toast});
  const wheel=bindWheel(root,room,dirty);
  function select(name){
    if(!Object.hasOwn(tabNames,name))name='welcome';
    for(const b of root.querySelectorAll('[data-pane]')){
      b.setAttribute('aria-pressed',String(b.dataset.pane===name));
      q('#desk-'+b.dataset.pane).hidden=b.dataset.pane!==name;
    }
    onPane(name);
    wheel.showLatest();
  }
  function previews(){
    for(const [flag,,field] of examples){
      const input=q('[data-field="'+field+'"]');
      const preview=q('[data-try="'+field+'"]'),enabled=q('[data-setting="'+flag+'"]').checked;
      preview.textContent=enabled&&input.value.trim()?'예시  '+input.value.replace(/\{name\}/g,'하늘').replace(/\{dj\}/g,()=>['firstChatGreeting','followGreeting','farewellGreeting'].includes(field)?room.name:'{dj}'):'인사를 보내지 않아요.';
    }
  }
  root.addEventListener('click',e=>{
    const target=e.target.closest('button');if(!target)return;
    if(target.dataset.pane)select(target.dataset.pane);
    if(target.dataset.speed){
      const mode=target.dataset.speed;
      for(const input of root.querySelectorAll('[data-cooldown]')){
        input.value=mode==='default'?'':mode==='off'?'0':String(({fishing:0,lottery:0,odd:5,dice:10,chain:3})[input.dataset.cooldown]??10);
      }
      dirty(true);
    }
  });
  root.addEventListener('input',e=>{
    if(e.target.matches('[data-cooldown]'))dirty(true);
    if(e.target.closest('#desk-welcome'))previews();
  });
  function summary(next){
    const status=next.settings.botOff?'봇 꺼짐':next.settings.quiet?'조용 모드':next.live?'방송 연결됨':next.id==='demo'?'연습 모드':'방송 대기';
    q('[data-live-summary]').textContent=status+'  ·  청취자 프로필 '+fmt(Object.keys(next.users).length)+'명';
    q('[data-queue-size]').textContent=fmt(next.songs.length);
  }
  select(initial);previews();summary(room);
  return {refresh(next){
    summary(next);
    wheel.refresh(next);
    refreshGift(next);
  }};
}
