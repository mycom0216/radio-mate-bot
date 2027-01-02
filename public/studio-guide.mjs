// 장면은 실제 데이터와 분리한 예시다. 여기서 명령을 보내거나 계정을 변경하지 않는다.
const account=['내 연결 보기','#account'],reviews=['후기 열기','#reviews'],desk=['방송 관리 열기','/'],help=['명령어 모음','/commands.pdf'];
const tour={
  dj:[
    ['시작하기','스푼 계정으로 바로 시작','내 방송 연결에서 스푼 계정 연결을 누르세요. 운영진에게 먼저 신청하려면 닉네임을 입력하는 방법도 있어요.',account,'DJ 연결',['스푼 계정 연결 ↗','모바일 연결','닉네임으로 먼저 신청하기']],
    ['시작하기','네 자리 PIN 만들기','가입 신청을 선택했다면 확인용 숫자 네 자리를 적거나 자동 생성하세요. PIN은 개인 메모에만 보관하고 채팅으로 공유하지 마세요.',account,'가입 신청',['스푼 닉네임  ·  노을DJ','신청 확인 PIN  ·  • • • •','자동 생성   /   표시   /   복사']],
    ['시작하기','신청 결과 확인하기','신청한 브라우저에서 닉네임과 PIN을 입력하면 승인 상태가 보여요. 운영자가 수동 승인을 선택한 경우 처리 전까지 대기로 표시됩니다.',account,'신청 내역',['신청 확인 → 승인 완료','연결 전 기록은 7일간 보관','스푼 로그인으로 이어가기']],
    ['계정 연결','방송할 계정 선택하기','공식 스푼 화면에서 실제 방송을 진행할 DJ 계정인지 확인해 주세요. 다른 계정이 열리면 스푼에서 먼저 전환하세요.',account,'스푼 로그인',['DJ 계정 확인','방송 닉네임 확인','연결 요청 진행']],
    ['계정 연결','사용할 권한 확인하기','스푼 화면에 표시되는 권한을 확인하고 동의하세요. 입장과 새 팬 인사는 매니저 지정이 필요하고 새 팬 인사에는 추가 권한도 필요해요.',account,'연결 전 체크',['이벤트 수신 · 메시지 전송','재생 중인 방송 계정 확인','입장 · 새 팬 인사 권한 확인']],
    ['계정 연결','내 방송 상태 읽기','로그인이 끝나면 아래에서 내 연결을 확인하세요. 방송을 시작하지 않았다면 대기 상태가 정상이에요. 자세한 연결 상태는 방송 관리에서 확인할 수 있어요.',account,'내 방송',['노을DJ · 계정 연결됨','방송 전 → 방송 시작 대기','방송 시작 → 방송 연결됨']],
    ['계정 연결','계정과 기기 바꾸기','다른 DJ로 바꿀 때는 방송 관리에서 로그아웃 후 스푼 계정을 전환하세요. 같은 DJ가 새 기기로 이동할 때는 PC에서 일회용 코드를 발급할 수 있어요.',['모바일 연결','/mobile'],'새 기기',['같은 계정  ·  PC에서 코드 발급','다른 계정  ·  로그아웃','스푼 로그인 계정 다시 확인']],
    ['방송 준비','방송을 열고 봇 확인하기','스푼에서 라이브를 시작하고 관리 화면의 연결 상태를 보세요. 자동 팔로우는 해당 권한을 받은 경우에만 가능해요. 매니저 지정은 스푼에서 직접 해 주세요.',desk,'방송 전 점검',['연결 상태 확인','봇 계정과 팬 등록 확인','매니저 지정 → 인사 테스트']],
    ['이용 안내','운영진과 소통하기','운영자가 등록한 카카오 오픈채팅이 있다면 연결된 계정 또는 승인된 신청에 링크가 나타나요. 운영진은 동의한 닉네임만 표시돼요.',account,'커뮤니티',['운영진 이름 공개는 선택','오픈채팅은 등록된 경우만 표시','공지사항은 시작 화면에서 확인']],
    ['이용 안내','내 방송의 후기 남기기','실제 계정을 연결한 뒤 후기를 한 개 남길 수 있어요. 닉네임 공개, 익명 공개, 비공개 중에서 고르고 언제든 수정하거나 지워 주세요.',reviews,'후기 공개 범위',['비공개  ·  기본 선택','익명 공개  ·  글만 표시','닉네임 공개  ·  확인된 이름 표시']],
    ['이용 안내','연장할 수 있는 날 확인','기본 운영은 기간 제한이 없어요. 기간제 프로에서 후기 연장을 제공할 때만 신청 가능일이 표시됩니다. 만료 전 신청하면 남아 있는 기간에 더해져요.',reviews,'기간제 예시',['기존 만료일  ·  4월 10일','4월 8일에 30일 연장','새 만료일  ·  5월 10일']],
    ['이용 안내','기간이 지난 뒤 다시 시작','후기 연장이 가능한 기간제 프로라면 만료 뒤에도 신청할 수 있어요. 이때는 신청일부터 연장해요. 같은 회차에 다시 작성해도 기간이 중복 지급되지 않아요.',reviews,'만료 뒤 신청 예시',['기존 만료일  ·  4월 10일','4월 12일에 30일 연장','새 만료일  ·  5월 12일']],
    ['이용 안내','연결과 데이터 정리','오픈채팅 퇴장은 카카오톡에서 관리합니다. 봇 연결 해제와 방송 데이터 영구 삭제는 따로 할 수 있어요. 삭제 전 필요한 내용은 백업하세요.',desk,'방송 관리',['로그아웃  ·  이 기기의 세션 종료','연결 해제  ·  봇 연동 중단','계정 삭제  ·  확인 문구 필요']],
    ['방송 진행','라이브 데스크 열기','방송 관리 메뉴의 라이브 데스크에서 인사, 게임, 룰렛, 보상을 조절해요. 신청곡 접수 상태와 대기 중인 곡 수도 함께 볼 수 있어요.',desk,'라이브 데스크',['신청곡 접수 켜짐  ·  대기 3곡','방송 인사   /   게임 시간','후원 룰렛   /   보상 지급']],
    ['방송 진행','인사말을 내 말투로','{name} 자리에 청취자 이름이 들어갑니다. 입장, 첫 채팅, 좋아요, 새 팬을 따로 설정하세요. 퇴장은 전체 목록에서 두 번 연속 사라질 때 추정합니다.',desk,'방송 인사',['첫 채팅 인사 켜기','{name}님, 첫 인사 반가워요!','은하님, 첫 인사 반가워요!']],
    ['방송 진행','신청곡을 차례대로','청취자가 가수와 제목을 적어 신청하면 대기열에 들어옵니다. DJ는 신청곡 관리에서 순서를 바꾸고 재생할 곡을 정해요.',desk,'신청곡 관리',['!신청곡 가수 - 제목','!신청곡목록','!현재곡   /   !다음곡']],
    ['청취자 참여','점수 게임 열기','낚시와 홀짝, 주사위 대결, 슬롯을 골라 열어 주세요. 금액을 적는 게임은 방송 안에서만 쓰는 PT로 진행해요. !슬롯만 입력하면 연습입니다.',desk,'게임 시간',['!낚시   /   !홀짝 짝 100','!주사위 100  ·  봇과 대결','!슬롯  ·  점수 변동 없는 연습']],
    ['청취자 참여','후원 룰렛 구성하기','보상 이름과 가중치를 정하고 미리 돌려 보세요. 미리보기는 실제 보상을 지급하지 않아요. 설정을 저장한 다음 후원 룰렛권으로 참여할 수 있어요.',desk,'후원 룰렛',['예시 A  ·  가중치 3  →  75%','예시 B  ·  가중치 1  →  25%','!후원확률  ·  배율 확인']],
    ['청취자 참여','여러 장 돌리고 킵 확인','한 번에 1~10장을 쓸 수 있어요. 당첨 보상은 킵으로 옮겨지고 꽝 기록은 따로 보관돼요. 최근 결과를 다시 봐도 권은 더 쓰지 않아요.',help,'청취자 채팅',['!후원룰렛 3','!킵  ·  보유 보상','!킵 꽝  ·  이번 달 기록']],
    ['청취자 참여','특정 청취자에게 선물','보상 지급에서 청취자를 찾아 복권이나 룰렛권과 수량을 선택하세요. 이름이 같을 수 있으니 대상을 확인한 후 지급하세요.',desk,'보상 지급',['대상  ·  은하','종류  ·  후원 룰렛권 3장','청취자는 !보상함으로 확인']],
    ['청취자 참여','게임별 대기 시간 맞추기','게임마다 개인 대기 시간을 지정할 수 있어요. 0초는 개인 대기를 끄고 기본은 공통 시간을 따릅니다. 도배 방지와 방송 전체 응답 간격은 유지돼요.',desk,'게임 시간',['!쿨타임 낚시 0','!쿨타임 주사위 10','!게임대기  ·  현재 설정 확인']]
  ],
  fan:[
    ['첫 방문','채팅으로 바로 참여','DJ가 연결한 스푼 방송 채팅에 명령어를 적으세요. 청취자는 이 사이트에 가입하지 않아도 됩니다. 어떤 기능이 열려 있는지 먼저 확인해 보세요.',help,'처음이라면',['!시작','!도움말 게임','!규칙']],
    ['출석','오늘의 보상 받기','출석이 켜진 방송에서 하루에 한 번 복권 20장을 받아요. 게임에서 쓸 수 있는 PT와 복권, 룰렛권은 보상함에서 확인하세요.',help,'내 활동',['!출석','!내정보','!보상함']],
    ['음악','좋아하는 곡 신청','접수가 열렸을 때 가수와 제목을 함께 적어 주세요. 대기 중인 내 마지막 곡은 취소할 수 있어요.',help,'신청곡',['!신청곡 가수 - 제목','!신청곡목록','!신청취소']],
    ['게임','점수 없이 연습부터','DJ가 켠 게임에 참여하세요. 슬롯에 숫자를 붙이지 않으면 연습이고, 주사위에 1~6을 적으면 숫자 맞히기예요. 100을 적으면 100 PT를 걸고 대결해요.',help,'게임 참여',['!슬롯','!주사위 4','!게임대기']],
    ['게임','내 전적과 대기 시간','오늘의 주사위 대결과 점수 슬롯 승패를 확인하세요. 잠시 기다리라는 안내가 나오면 대기 시간을 확인하고 다시 참여하세요.',help,'내 기록',['!게임전적','!보상함','!게임대기']],
    ['보상','후원 룰렛과 킵','룰렛권이 있다면 확률을 먼저 확인한 뒤 돌려 보세요. 당첨된 보상은 내 킵에 모이고 사용 방식은 DJ가 정해요.',help,'내 보상',['!후원확률','!후원룰렛 1','!킵']]
  ]
};

const $=id=>document.getElementById(id);
const el=(tag,text,cls='')=>{const node=document.createElement(tag);node.textContent=text;if(cls)node.className=cls;return node;};
const tell=(id,message,problem=false)=>{const node=$(id);node.textContent=message;node.classList.toggle('problem',problem);};
function error(message=''){$('error').hidden=!message;$('error').textContent=message;}
const readAloud='speechSynthesis' in window&&'SpeechSynthesisUtterance' in window;
let mode=new URLSearchParams(location.search).get('role')==='fan'?'fan':'dj';
let scene=0,reading=false,playing=false,timer,tip=0,voiceVersion=0;
const tips=[
  '청취자는 스푼 채팅에서 !시작을 입력하면 참여 방법을 볼 수 있어요.',
  '방송 전에 테스트 모드에서 인사말과 보상을 확인해 보세요.',
  '다른 DJ나 청취자에게 가이드 주소를 복사해 보내세요. 로그인 정보는 들어가지 않아요.',
  '후원 룰렛을 미리 돌려 봐도 보상이나 잔액은 바뀌지 않아요.'
];
const showTip=()=>{$('notice').textContent=tips[tip++%tips.length];};
$('more-tip').onclick=showTip;showTip();
setInterval(()=>{if(!document.hidden&&!matchMedia('(prefers-reduced-motion: reduce)').matches)showTip();},16000);
function stopVoice(){voiceVersion++;if(readAloud&&reading)window.speechSynthesis.cancel();}
function stop(){
  playing=false;clearTimeout(timer);stopVoice();
  $('play').textContent=scene===tour[mode].length-1?'처음부터 재생':'자동 재생';
}
function draw(n,announce=true){
  clearTimeout(timer);stopVoice();
  const slides=tour[mode];
  scene=Math.max(0,Math.min(slides.length-1,n));
  const [chapter,title,caption,[label,href],name,items]=slides[scene];
  $('chapter').textContent=chapter;
  $('count').textContent=String(scene+1).padStart(2,'0')+' / '+String(slides.length).padStart(2,'0');
  $('progress').style.width=(scene+1)/slides.length*100+'%';
  $('step-title').textContent=title;$('caption').textContent=caption;
  $('step-action').href=href;$('step-action').textContent=label+' →';
  $('scene').value=String(scene);
  $('sample-title').textContent=name;
  $('sample-items').replaceChildren(...items.map(text=>el('p',text)));
  $('prev').disabled=!scene;$('next').disabled=scene===slides.length-1;
  $('play').textContent=playing?'일시 정지':$('next').disabled?'처음부터 재생':'자동 재생';
  const version=voiceVersion;
  const advance=()=>{if(playing&&version===voiceVersion){if(scene===slides.length-1)stop();else draw(scene+1);}};
  const schedule=delay=>{if(playing&&version===voiceVersion){clearTimeout(timer);timer=setTimeout(advance,delay);}};
  if(announce&&reading){
    const speech=new SpeechSynthesisUtterance(title+'. '+caption);speech.lang='ko-KR';speech.rate=1;
    speech.onend=()=>schedule(1800);
    speech.onerror=()=>{if(version===voiceVersion){tell('speech-status','기기에서 음성 안내를 재생할 수 없어요. 자막으로 안내합니다.');schedule(13000);}};
    schedule(35000);window.speechSynthesis.speak(speech);
  }else schedule(Math.max(9000,caption.length*155));
}
function chooseMode(value){
  stop();mode=value;
  $('headline').textContent=value==='dj'?'첫 방송 가이드':'청취자 가이드';
  for(const button of document.querySelectorAll('[data-mode]'))button.setAttribute('aria-pressed',String(button.dataset.mode===mode));
  $('scene').replaceChildren(...tour[value].map(([,title],i)=>new Option((i+1)+'. '+title,String(i))));
  draw(0,false);
}
for(const button of document.querySelectorAll('[data-mode]'))button.onclick=()=>chooseMode(button.dataset.mode);
$('scene').onchange=()=>draw(Number($('scene').value));
$('prev').onclick=()=>draw(scene-1);
$('next').onclick=()=>draw(scene+1);
$('play').onclick=()=>{if(playing)return stop();playing=true;draw(scene===tour[mode].length-1?0:scene);};
$('speak').hidden=!readAloud;
$('speak').onclick=()=>{
  stopVoice();reading=!reading;
  $('speak').textContent=reading?'음성 안내 켬':'음성 안내 끔';
  $('speak').setAttribute('aria-pressed',String(reading));tell('speech-status','');draw(scene);
};
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
window.addEventListener('pagehide',stop);
chooseMode(mode);

const date=value=>new Date(value).toLocaleDateString('ko-KR',{year:'numeric',month:'long',day:'numeric',timeZone:'Asia/Seoul'});
const moment=value=>new Date(value).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'medium',timeStyle:'short'});
const words={approved:'승인 완료',pending:'운영자 승인 대기',declined:'승인 보류'};
const join=$('join'),review=$('review'),pin=join.elements.pin;
let session={},hub={},dirty=false,busy=false,queuePage=0,requestId=0;
async function request(path,data,guest=false){
  const headers={'Accept':'application/json'},init={headers,cache:'no-store',signal:AbortSignal.timeout(15000)};
  if(data){
    init.method='POST';init.body=JSON.stringify(data);headers['Content-Type']='application/json';
    if(guest)headers['X-Radio-Join']='1';else headers['X-CSRF-Token']=session.csrf||'';
  }
  let response,result;
  try{response=await fetch('/api/'+path,init);result=await response.json();}
  catch{throw Error('서버 연결을 확인하고 잠시 후 다시 시도해 주세요.');}
  if(!response.ok)throw Error(result.error||'요청을 완료할 수 없어요.');
  return result;
}
async function run(id,job){
  if(busy)return;
  busy=true;
  try{await job();}
  catch(e){if(id)tell(id,e.message,true);else{error(e.message);$('error').scrollIntoView({block:'center'});}}
  finally{busy=false;}
}
function linkGroup(url){
  $('group').hidden=!url;
  if(url)$('group-link').href=url;else $('group-link').removeAttribute('href');
}
function applicationState(exists){
  const linked=hub.linked;
  $('application').hidden=!!linked;
  $('finish').hidden=!(linked&&exists);
  $('application-title').textContent=exists?'가입 신청 확인':'닉네임으로 먼저 신청하기 (선택)';
  $('approval').textContent=exists?'신청할 때의 닉네임과 PIN을 입력해 주세요.':hub.manual?'운영자가 신청을 확인합니다. 승인 전에도 스푼으로 방송을 연결할 수 있어요.':'신청하면 바로 승인됩니다. 스푼으로 바로 연결하는 경우 이 단계는 생략해도 돼요.';
  $('join-action').textContent=exists?'승인 상태 확인':'가입 신청';
  $('cancel-join').hidden=!exists;$('generate').hidden=!!exists;
}
function drawHub(){
  const {linked,signedIn,nickname,role,counts,team}=hub;
  $('account-title').textContent=linked?(nickname||'내 스푼 계정')+' · 연결됨':
    session.testing?'테스트 방송을 사용 중이에요':signedIn?'스푼 연결을 다시 확인해 주세요':'스푼 계정으로 시작하세요';
  $('account-desc').textContent=linked?'방송 관리에서 봇 상태와 신청곡, 인사말을 확인하세요.':
    session.configured?'공식 스푼 화면에서 방송할 계정으로 로그인해 주세요. 청취자는 방송 채팅에서 바로 참여할 수 있어요.':
    '이 서버에 스푼 로그인이 설정되지 않았습니다. 가이드와 공개 후기를 먼저 둘러볼 수 있어요.';
  $('connect').hidden=!!linked||!session.configured;
  $('dashboard').hidden=!session.loggedIn;
  $('dashboard').textContent=session.testing?'테스트 방송 열기':'방송 관리 열기';
  linkGroup(hub.group);applicationState(hub.hasRequest);
  for(const key of ['registered','linked','live'])$(key).textContent=counts[key].toLocaleString('ko-KR');
  $('team').hidden=!team.length;
  $('roster').replaceChildren(...team.map(row=>el('li',row.role+' · '+row.nickname)));
  $('toggle-team').hidden=!role||!nickname;
  $('toggle-team').textContent=hub.teamVisible?'운영진 이름 숨기기':'운영진에 내 닉네임 공개';
  $('admin').hidden=role!=='운영자';
  drawReviews();
}
function action(title,handler){
  const node=el('button',title);node.type='button';node.onclick=handler;return node;
}
function pages(id,data,load){
  const root=$(id);root.replaceChildren();if(data.pages<=1)return;
  const prev=action('이전',()=>load(data.page-1)),next=action('다음',()=>load(data.page+1));
  prev.disabled=data.page<=0;next.disabled=data.page>=data.pages-1;
  root.append(prev,el('span',(data.page+1)+' / '+data.pages),next);
}
async function loadQueue(page=0){
  const data=await request('member/queue?page='+page);
  queuePage=data.page;
  const root=$('queue');root.replaceChildren();
  if(!data.applications.length)root.append(el('p','현재 신청이 없습니다.'));
  for(const row of data.applications){
    const article=el('article',''),buttons=el('div','','row');
    const decide=decision=>run(null,async()=>{
      if(!confirm(row.nickname+'님의 신청을 '+words[decision]+' 상태로 바꿀까요?'))return;
      await request('member/decision',{id:row.id,decision});await loadQueue(queuePage);
    });
    if(row.status!=='approved')buttons.append(action('승인',()=>decide('approved')));
    if(row.status!=='declined')buttons.append(action('보류',()=>decide('declined')));
    article.append(el('strong',row.nickname+' · '+words[row.status]),el('p',moment(row.created)+' 신청 · '+date(row.expires)+' 만료'),buttons);root.append(article);
  }
  pages('queue-pages',data,next=>run(null,()=>loadQueue(next)));
}
$('admin').ontoggle=()=>{if($('admin').open)run(null,()=>loadQueue());};
$('toggle-team').onclick=()=>run(null,async()=>{await request('member/team',{visible:!hub.teamVisible});await refresh();});
$('generate').onclick=()=>{
  const value=new Uint16Array(1);
  do{crypto.getRandomValues(value);}while(value[0]>=60000);
  pin.value=String(value[0]%10000).padStart(4,'0');
  pin.type='text';$('reveal').textContent='숨김';tell('join-status','이 PIN을 따로 기억해 두세요.');
};
$('reveal').onclick=()=>{pin.type=pin.type==='password'?'text':'password';$('reveal').textContent=pin.type==='password'?'표시':'숨김';};
async function copy(id,text){
  try{await navigator.clipboard.writeText(text);tell(id,'복사했습니다.');}
  catch{tell(id,'자동 복사가 지원되지 않습니다. 직접 선택해 복사해 주세요.',true);}
}
$('copy-pin').onclick=()=>{if(pin.reportValidity())copy('join-status',pin.value);};
$('copy-link').onclick=()=>copy('share-status',location.origin+'/studio-guide'+(mode==='fan'?'?role=fan':''));
join.onsubmit=event=>{
  event.preventDefault();run('join-status',async()=>{
    const {application,group}=await request('member/'+(hub.hasRequest?'lookup':'apply'),{nickname:join.elements.nickname.value,pin:pin.value},true);
    hub.hasRequest=true;applicationState(true);linkGroup(group);
    pin.type='password';$('reveal').textContent='표시';
    tell('join-status',application.nickname+'님 · '+words[application.status]+' · '+moment(application.expires)+'까지'+(group?' · 위에서 오픈채팅을 열 수 있어요.':''));
  });
};
$('cancel-join').onclick=()=>run('join-status',async()=>{
  if(!confirm('이 브라우저의 가입 신청을 지울까요?'))return;
  await request('member/cancel',{},true);hub.hasRequest=false;applicationState(false);linkGroup('');join.reset();tell('join-status','신청을 취소했습니다.');
});
$('finish').onclick=()=>run(null,async()=>{await request('member/finish',{});$('finish').hidden=true;join.reset();});

let editing=null;
function renewalMessage(info){
  if(!info)return '스푼 계정을 연결한 DJ는 이용 후기를 작성할 수 있어요.';
  if(info.reason==='open')return '현재 모든 기능을 기간 제한 없이 쓸 수 있어요. 후기는 언제든 자유롭게 남겨 주세요.';
  if(info.reason==='ready')return '기간제 프로 만료 '+moment(info.until)+' · 지금 후기를 작성하면 '+info.days+'일 연장을 신청할 수 있어요. 만료 전에는 남은 기간에 더하고, 만료 뒤에는 신청일부터 계산합니다.';
  if(info.reason==='later')return '기간제 프로 만료 '+moment(info.until)+' · 다음 후기 연장은 '+moment(info.available)+'부터 신청할 수 있어요.';
  return '이용 중 느낀 점을 남겨 주세요. 현재 적용되는 후기 연장 혜택은 없습니다.';
}
function chars(){$('chars').textContent=review.elements.body.value.length+' / 500';}
function populateReview(){
  const own=hub.own;
  editing=own?{id:own.id,updated:own.updated}:{};
  review.elements.body.value=own?.body||'';
  review.elements.visibility.value=own?.visibility||'private';
  review.elements.renew.checked=false;chars();
}
function drawReviews(){
  $('total').textContent=hub.total.toLocaleString('ko-KR');
  $('write').hidden=!hub.linked&&!hub.own;
  $('write').textContent=hub.own?'내 후기 관리':'후기 남기기';
  $('sign-in').hidden=!!hub.linked;
  $('renewal').textContent=renewalMessage(hub.renewal);
  $('extend').hidden=hub.renewal?.reason!=='ready';
  $('delete-review').hidden=!hub.own;
  $('save-review').hidden=!hub.linked;
  review.elements.visibility.querySelector('option[value="public"]').disabled=!hub.nickname;
  if(!dirty)populateReview();
  if(!hub.linked&&!hub.own)review.hidden=true;
  const list=$('list');list.replaceChildren();
  if(!hub.reviews.length)list.append(el('p','아직 공개된 후기가 없어요.','empty'));
  for(const item of hub.reviews){
    const article=el('article','','card'),meta=el('div','','review-meta');
    meta.append(el('strong',item.nickname||'익명 DJ'),el('time',date(item.updated)));
    article.append(meta,el('p',item.body,'body'));
    if(item.extended)article.append(el('p','후기 작성으로 이용 기간을 연장받았습니다.','tag'));
    if(hub.role==='운영자'&&item.id!==hub.own?.id)article.append(action('공개 후기 삭제',()=>removeReview(item.id,true)));
    list.append(article);
  }
  pages('pages',hub,next=>run('review-status',async()=>{await refresh(next);$('reviews').scrollIntoView();}));
}
$('write').onclick=()=>{review.hidden=false;review.elements.body.focus();};
review.oninput=()=>{dirty=true;chars();};
review.onsubmit=event=>{
  event.preventDefault();
  run('review-status',async()=>{
    const result=await request('member/review',{action:'save',...editing,body:review.elements.body.value,
      visibility:review.elements.visibility.value,renew:!$('extend').hidden&&review.elements.renew.checked});
    dirty=false;await refresh(0);
    tell('review-status',result.extended?'후기를 저장하고 '+moment(result.renewal.until)+'까지 연장했어요.':'후기를 저장했습니다.');
  });
};
function removeReview(id,admin=false){
  run('review-status',async()=>{
    if(!confirm(admin?'공개된 이 후기를 삭제할까요?':'내 후기를 삭제할까요? 이미 적용된 연장 기간은 유지됩니다.'))return;
    await request('member/review',{action:'delete',id});
    if(!admin){dirty=false;review.hidden=true;}
    await refresh();tell('review-status','후기를 삭제했습니다.');
  });
}
$('delete-review').onclick=()=>removeReview(hub.own.id);
async function refresh(page=hub.page||0){
  const seq=++requestId;
  const [nextSession,nextHub]=await Promise.all([request('session'),request('member/hub?page='+page)]);
  if(seq!==requestId)return;
  if(session.room!==nextSession.room){dirty=false;review.hidden=true;$('admin').open=false;$('queue').replaceChildren();}
  hub=nextHub;session=nextSession;
  error();drawHub();
  if(hub.role==='운영자'&&$('admin').open)await loadQueue(queuePage);
}
$('reload').onclick=()=>run(null,async()=>{
  if(dirty&&!confirm('저장하지 않은 후기 내용을 지우고 상태를 다시 확인할까요?'))return;
  dirty=false;await refresh();
});
window.addEventListener('pageshow',event=>{if(event.persisted)run(null,()=>refresh());});
run(null,async()=>{
  try{await refresh();}
  catch(e){$('account-title').textContent='연결 정보를 가져오지 못했어요.';$('account-desc').textContent='상태 새로고침을 눌러 다시 시도해 주세요.';throw e;}
});
