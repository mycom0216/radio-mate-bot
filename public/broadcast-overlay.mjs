// ============================================================================
// public/broadcast-overlay.mjs : OBS 오버레이를 주기적으로 갱신하고 안전한 텍스트로 그립니다.
//
// 페이지 주소의 43자 토큰은 공개 조회 API의 권한입니다. 별도 로그인은 요구하지 않지만,
// 유효한 링크가 없으면 서버가 404를 돌려줍니다. 화면 갱신은 2초마다 하며 브라우저 소스가
// 숨겨져 있으면 요청을 멈춰 OBS의 불필요한 폴링과 서버 부하를 줄입니다.
// 모든 서버 값은 innerHTML 대신 textContent로 출력해 방송 문구가 HTML로 실행되지 않게 합니다.
// 연결 관계: public/broadcast-overlay.html, server.mjs의 /api/broadcast-overlay/<token>.
// ============================================================================

// 링크의 마지막 경로 조각만 토큰으로 사용합니다. 나머지 경로·쿼리는 API 주소에 포함하지 않습니다.
const token=location.pathname.split('/').filter(Boolean).at(-1)||'';
const $=selector=>document.querySelector(selector);
const activityList=$('#activity-list');
const commandList=$('#command-list');
let stopped=false;

// 고정된 아이콘만 사용해 이벤트 종류를 알아보기 쉽게 구분합니다.
const iconFor=kind=>kind==='command'?'⌘':'✦';

// 서버가 준 이벤트 배열을 최근 순으로 보이고, 빈 목록에는 첫 방송 안내를 표시합니다.
function renderActivities(events=[]){
  activityList.replaceChildren();
  if(!events.length){
    const empty=document.createElement('li');
    empty.className='empty';
    empty.textContent='방송이 시작되면 활동이 여기에 표시됩니다.';
    activityList.append(empty);
    return;
  }
  for(const event of events){
    const row=document.createElement('li');
    row.className='activity-item';
    const mark=document.createElement('span');
    mark.className='event-mark';
    mark.textContent=iconFor(event.kind);
    const label=document.createElement('strong');
    label.className='event-label';
    label.textContent=String(event.label||'봇 활동');
    const detail=document.createElement('span');
    detail.className='event-detail';
    detail.textContent=String(event.detail||'');
    row.append(mark,label,detail);
    activityList.append(row);
  }
}

// 자주 쓰는 명령은 버튼 기능 없이 칩으로만 표시해 방송 채팅 명령과 혼동되지 않게 합니다.
function renderCommands(commands=[]){
  commandList.replaceChildren();
  for(const item of commands){
    const row=document.createElement('li');
    row.className='command-chip';
    const command=document.createElement('code');
    command.textContent=String(item.command||'');
    const description=document.createElement('span');
    description.textContent=String(item.description||'');
    row.append(command,description);
    commandList.append(row);
  }
}

// 실행 코드 창에는 서버가 허용한 core.mjs 발췌만 텍스트로 표시합니다.
function renderCode(code){
  $('#code-file').textContent=String(code?.file||'core.mjs');
  $('#code-caption').textContent=String(code?.title||'실시간 명령 처리 코드');
  $('#code-content').textContent=String(code?.text||'코드를 불러오는 중입니다.');
  $('#code-line').textContent=`line ${Number(code?.line)||'--'}`;
}

// 한 번 조회한 결과로 방송 상태, 최근 활동, 안내 명령, 실제 코드 조각을 함께 갱신합니다.
async function refresh(){
  if(stopped||document.visibilityState==='hidden')return;
  if(!/^[A-Za-z0-9_-]{43}$/.test(token)){
    stopped=true;
    $('#overlay-error').hidden=false;
    $('#live-state').textContent='링크 확인 필요';
    return;
  }
  try{
    const response=await fetch(`/api/broadcast-overlay/${token}`,{cache:'no-store',headers:{Accept:'application/json'}});
    const data=await response.json();
    if(!response.ok){
      // 링크를 해지하거나 새 링크로 교체하면 이전 화면에 남은 명령·코드도 지우고 조회를 멈춥니다.
      if(response.status===404){
        stopped=true;
        $('#overlay-error').hidden=false;
        $('#live-state').textContent='링크 해제됨';
        activityList.replaceChildren();
        $('#code-content').textContent='이 링크는 해지되어 코드를 더 이상 표시하지 않습니다.';
        $('#code-caption').textContent='DJ에게 새 오버레이 링크를 요청하세요.';
      }
      throw new Error('overlay-unavailable');
    }
    const live=$('#live-state');
    live.textContent=String(data.status||'연결 확인 중');
    live.classList.toggle('is-live',data.live===true);
    $('#updated-at').textContent=new Date(data.updatedAt).toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
    renderActivities(data.events);
    renderCommands(data.commands);
    renderCode(data.currentCode);
  }catch{
    // 끊긴 순간에는 기존 활동을 유지하고, 다음 주기에서 서버를 다시 확인합니다.
    if(stopped)return;
    $('#live-state').textContent='서버 연결 확인 중';
  }
}

// 현재 토큰이 잘못된 경우 처음부터 반복 요청하지 않습니다.
if(!/^[A-Za-z0-9_-]{43}$/.test(token)){
  stopped=true;
  $('#overlay-error').hidden=false;
  $('#live-state').textContent='링크 확인 필요';
}
void refresh();
setInterval(()=>void refresh(),2000);
