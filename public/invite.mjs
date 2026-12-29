// public/invite.mjs — 연결 도우미 페이지(invite.html) 스크립트
// 한 화면에서 동의부터 첫 명령어와 선택 사항인 매니저 지정까지 5단계 순서를 보여 주고 3초마다 상태를 새로 고칩니다.
// 서버 API: /api/session, /api/connect-status(연결 상태), /api/reconnect(다시 연결), /api/bot-call-link(호출 링크 발급),
//           /api/bot-call-public/<토큰>(링크로 연 사람용 상태·연결), /api/bot-call-code, /api/spoon-handle(@아이디 저장). 동의 화면은 /oauth/start.
// 연결: connect-ui.mjs(순수 함수), invite-tools.mjs(주소·반복 확인·복사), request-json.mjs(요청)
// [주의] 모듈 최상위에서 await(initialize) 를 쓰는 브라우저 전용 스크립트입니다. <script type="module"> 로만 불러와야 하며 Node 에서 import 하면 document 가 없어 실패합니다.
// 화면 모드 3가지: (1) /call/<토큰> 링크로 연 손님/다른 기기, (2) /call 코드 입력 화면, (3) 로그인한 DJ 본인. 모드에 따라 보이는 버튼과 호출 API 가 다릅니다.
// 요청마다 session.csrf 를 X-CSRF-Token 으로 보냅니다(로그인 전에는 빈 값).
import {mountGuide} from './dj-guide.mjs';
import {requestJSON} from './request-json.mjs';
import {callToken,portableCallUrl,watchConnection,copyCallUrl} from './invite-tools.mjs';
import {connectStartUrl,inAppBrowser,externalBrowserUrl,autoExternal,inviteHandle,inviteLink,inviteMessage,waitingMeta,managerTip} from './connect-ui.mjs';
// 연결 도우미: 한 화면에서 동의부터 첫 명령어와 선택 사항인 매니저 지정까지 5단계 순서를 보여 주고, 3초마다 상태를 스스로 새로 고칩니다.
// [준비] 화면 요소(#invite-*, #connect-*)와 현재 주소에서 호출 토큰을 읽어 둡니다.
// document.querySelector 의 짧은 이름. 아래 변수들은 invite.html 의 요소 id 와 1:1 대응하므로 id 를 바꾸면 여기도 고쳐야 합니다(없는 id 면 null 이라 첫 사용 때 오류).
const $=s=>document.querySelector(s);
const account=$('#invite-account'),status=$('#invite-status'),button=$('#invite-summon'),authorize=$('#invite-authorize'),copy=$('#invite-copy'),linkBox=$('#invite-link');
const card=$('#connect-card'),hint=$('#connect-hint'),meta=$('#connect-meta'),form=$('#connect-form'),handleInput=$('#connect-handle'),saveHandle=$('#connect-save-handle');
// token: 주소 /call/<토큰> 의 토큰(없으면 빈 값). codeEntry: 코드 입력 전용 주소(/call)인지 여부. 코드 입력 패널은 이 주소에서만 보입니다.
const token=callToken(location.pathname),codeEntry=/^\/call\/?$/.test(location.pathname);
$('#device-code-panel').hidden=!codeEntry;
const isCall=!!token||codeEntry;
const guide=isCall?null:mountGuide($('.dj-setup'));
if(isCall){
  $('.dj-layout').classList.add('dj-call');
  $('[data-player]').hidden=true;
  $('[data-guide]').hidden=true;
  if(codeEntry)$('#invite-help').after($('#device-code-panel'));
}
if(!isCall&&location.hash==='#invite-other'){
  $('#invite-other').open=true;
  $('#invite-other-handle').focus();
}
// '다른 DJ 초대하기'는 처음 연결하는 일반 화면에서만 보여 줍니다(호출 링크·코드 입력 화면에서는 숨김).
$('#invite-other').hidden=!!token||codeEntry;
// 초대 링크(/start?dj=아이디)의 아이디. 로그인 전 화면(initialize의 로그인 전 분기)에서만 미리 채워, 이미 로그인된 다른 DJ의 상태와 섞이지 않게 합니다.
const consentAccount=$('#consent-account');
const showConsentAccount=raw=>{const handle=inviteHandle('?dj='+encodeURIComponent(String(raw||'').trim()));consentAccount.textContent=handle?`@${handle} 계정`:'방송하는 내 계정';};
const invited=token||codeEntry?'':inviteHandle(location.search);let prefilled=false;
handleInput.addEventListener('input',()=>showConsentAccount(handleInput.value));
// session: /api/session 결과, checking: 상태 확인이 겹쳐 실행되지 않게 하는 잠금.
let session=null,checking=false;
const request=(path,data)=>requestJSON(path,data,{csrf:session?.csrf||''});
// 토큰(/call/<토큰>)으로 열렸으면 공개 호출 API, 아니면 로그인한 DJ 본인용 재연결 API 를 씁니다.
// 이 변수 하나로 호출 링크 모드/본인 모드를 구분합니다. GET 은 상태 조회, POST({}) 는 봇 재연결 요청입니다.
const endpoint=token?'/api/bot-call-public/'+token:'/api/reconnect';

// 카카오톡 등 앱 안 브라우저 안내
// 카카오톡(아이폰 포함)·라인은 외부 브라우저 열기 주소가 있어, 아직 로그인하지 않은 첫 연결 화면에서만 한 번 자동으로 Chrome·Safari로 넘깁니다(initialize 뒤 maybeAutoExternal).
// 이미 로그인된 화면(/mobile 코드로 들어온 휴대폰 등)·호출 링크(/call/토큰)·코드 입력(/call)은 넘기지 않습니다. 넘기면 새 브라우저에 로그인 쿠키가 없어 다시 스푼 로그인을 해야 하기 때문입니다.
// inAppContinue: 밖으로 넘기기를 한 번 시도했거나 넘길 방법이 없을 때, 다음 누름은 이 앱 안에서 그대로 동의를 시작한다는 표시입니다.
// 넘기기 시도는 sessionStorage(TRIED)에도 {넘긴 화면·넘겨서 열 화면의 경로, 그때 세션 지문}으로 적어 둡니다. 라인처럼 넘기기 주소가 같은 https 주소라
// 앱이 화면을 다시 불러와도 다음 누름은 이 앱에서 그대로 진행됩니다. 동의를 마쳐 세션이 바뀌면(로그인·다른 계정 연결) 기록을 지워 버튼이 원래대로 돌아옵니다.
// 세션 지문은 세션마다 고정되고 새 세션이면 바뀌는 CSRF 값의 앞 8자입니다(로그인 전에는 빈 값).
// foreignInvite: 로그인된 브라우저에서 다른 DJ(@초대 아이디)의 초대 링크를 열었는지(로그인된 DJ의 @아이디를 알 때만 판단). 이때 동의는 초대 아이디로 시작합니다.
const inApp=inAppBrowser(navigator.userAgent),outside=inApp?externalBrowserUrl(location.href,navigator.userAgent):null,TRIED='radiomate-inapp-tried';let inAppContinue=false,foreignInvite=false,noticeShown=false;
const CONTINUE_LABEL='그래도 이 앱에서 계속하기';
const sessionMark=()=>String(session?.csrf||'').slice(0,8);
function triedOutside(){
 if(!inApp)return false;
 try{const record=JSON.parse(sessionStorage.getItem(TRIED)||'null');if(!record)return false;
  if(record.session!==sessionMark()){sessionStorage.removeItem(TRIED);return false;}
  return Array.isArray(record.paths)&&record.paths.includes(location.pathname);}catch{return false;}
}
// 동의를 시작할 @아이디: 실제 DJ로 로그인된 브라우저(테스트 세션 제외)에서 초대 링크를 열었고, 다른 DJ가 로그인돼 있거나(안내가 뜸) 입력칸이 비어 있으면 초대 아이디,
// 그 밖에는 입력칸 값. 사용자가 직접 적은 아이디는 몰래 바꾸지 않습니다(테스트·로그인 전 화면은 입력칸에 초대 아이디가 미리 채워져 있어 고친 값이 그대로 쓰임).
const chosenHandle=()=>invited&&session?.loggedIn&&!session.testing&&(foreignInvite||!handleInput.value.trim())?'@'+invited:handleInput.value;
// 주소 복사: 첫 연결 화면이면 동의할 @아이디를 담은 초대 주소를, 호출 링크·코드 화면이면 지금 주소를 그대로 복사합니다.
const shareableHere=()=>{if(token||codeEntry)return location.href;try{return inviteLink(location.origin,chosenHandle());}catch{return location.href;}};
if(inApp){$('#inapp-warning').hidden=false;const open=$('#inapp-open');
 if(outside)open.href=outside;else{open.hidden=true;$('#inapp-help').textContent='이 앱에서는 바로 넘길 수 없어요. 「주소 복사」를 누른 뒤 Chrome·Safari 주소창에 붙여 넣어 주세요. 앱 메뉴(··· 또는 ⋮)에 "브라우저로 열기"가 있으면 그것을 눌러도 돼요.';}
 $('#inapp-copy').onclick=async()=>{status.textContent=await copyCallUrl(shareableHere(),linkBox)?'주소를 복사했어요. Chrome·Safari 주소창에 붙여 넣으세요.':'아래 주소를 길게 눌러 복사하세요.';};}
// 서버가 "로그인 안 됨"을 확인해 준 경우에만 넘깁니다(세션 조회가 실패해 모르는 경우도 넘기지 않음).
function maybeAutoExternal(){
 if(!outside||!autoExternal(navigator.userAgent)||token||codeEntry||!session||session.loggedIn)return;
 let tried=false;try{tried=sessionStorage.getItem('radiomate-external-open')===location.href;sessionStorage.setItem('radiomate-external-open',location.href);}catch{}
 if(!tried)location.href=outside;
}

// 답변 확인은 이 화면에서만 유효합니다. 복사로는 완료되지 않고 방송이 끊기면 초기화합니다.
let lastView=null,commandChecked=false;
const firstCommand=$('#first-command'),commandStatus=$('#command-status');
$('#command-copy').onclick=async()=>{
  const field=$('#command-value');
  const copied=await copyCallUrl('!도움말',field);
  field.hidden=copied;
  commandStatus.textContent=copied?'복사했어요. 스푼 채팅에 붙여 넣어 보내세요.':'위의 명령어를 직접 복사해 스푼 채팅에 보내 주세요.';
};
$('#command-confirm').onclick=()=>{
  if(lastView?.phase!=='connected')return;
  commandChecked=true;
  render(lastView);
  $('#invite-dashboard').focus();
};
function render(view){
  if(view.phase!=='connected'||view.dj!==lastView?.dj){
    commandChecked=false;
    commandStatus.textContent='';
    $('#command-value').hidden=true;
  }
  lastView=view;
  card.dataset.phase=view.phase||'starting';
  const message=view.state||'방송 연결을 기다리고 있어요.';
  if(account.textContent!==message)account.textContent=message;
  hint.hidden=!view.hint;
  hint.textContent=view.hint||'';
  meta.textContent=waitingMeta(view);
  guide?.update({signedIn:true,phase:view.phase,state:view.state,managerReady:view.managerReady,commandChecked});
  firstCommand.hidden=isCall||view.phase!=='connected'||commandChecked;
  const tip=managerTip(view);
  $('#manager-tip').hidden=!tip||!commandChecked||isCall;
  $('#manager-tip').textContent=tip;
  if(token)return;
  const renew=view.phase==='reconsent'||view.followNeedsConsent&&!view.managerReady;
  authorize.textContent=inAppContinue?CONTINUE_LABEL:renew?'스푼 계정으로 다시 동의하기':'다른 계정으로 연결하기';
  authorize.classList.toggle('primary',view.phase==='reconsent');
  button.classList.toggle('primary',view.phase!=='connected'&&view.phase!=='reconsent');
  $('#invite-dashboard').classList.toggle('primary',view.phase==='connected');
}
// 상태를 서버에서 한 번 확인해 render() 합니다(화면이 숨겨져 있거나 이미 확인 중이면 건너뜀). watchConnection 이 3초마다 호출합니다.
// 상태 확인 한 번: 토큰 모드면 공개 API, 본인 모드면 /api/connect-status 를 조회합니다. 테스트 세션(session.testing)에서는 조회하지 않습니다. 사용자가 아이디 입력칸을 쓰는 중이거나 이미 값이 있으면 입력값을 덮어쓰지 않습니다. 실패는 status 문구로만 표시하고 반복 확인은 계속됩니다.
async function check(){if(document.hidden||checking)return;checking=true;try{
 if(token)render(await request(endpoint));
 else if(session?.loggedIn&&!session.testing){const view=await request('/api/connect-status');render(view);if(document.activeElement!==handleInput&&!handleInput.value)handleInput.value=view.handle?'@'+view.handle:'';markForeignInvite(view);}
}catch(error){status.textContent=error.message;}finally{checking=false;}}
// 로그인된 브라우저에서 초대 링크(?dj=)를 열었을 때: 로그인된 DJ의 @아이디를 알고 그것이 초대 아이디와 다를 때만 안내합니다(같거나 모르면 안내하지 않음).
// 상태를 확인할 때마다 다시 판단하므로, 처음 확인이 늦거나 실패해도 다음 확인에서 바로잡힙니다. 화면은 로그인된 DJ의 상태 그대로 두고 입력칸도 덮어쓰지 않습니다.
function markForeignInvite(view){
 const foreign=!!invited&&!!view?.handle&&view.handle.toLowerCase()!==invited.toLowerCase();if(foreign===foreignInvite)return;foreignInvite=foreign;
 if(foreign){status.textContent=`@${invited} 님 초대 링크예요. 지금 보이는 것은 이 브라우저에 로그인된 DJ(@${view.handle})의 연결 상태예요. @${invited} 계정으로 새로 동의하려면 "다른 계정으로 연결하기"를 누르세요.`;noticeShown=true;}
 else if(noticeShown){status.textContent='';noticeShown=false;}
}

// 첫 진입: /api/session 으로 로그인 여부를 보고 화면 모드(DJ 본인 / 호출 링크 / 코드 입력)를 정합니다.
// 화면을 다시 그릴 때(새로고침 버튼 포함) 여러 번 호출될 수 있으므로 버튼 표시 상태를 먼저 초기 상태로 돌립니다.
async function initialize(){try{
 button.hidden=true;copy.hidden=true;$('#invite-device-code').hidden=true;inAppContinue=false;
 $('#invite-dashboard').hidden=true;
 form.hidden=true;
 saveHandle.hidden=true;
 card.hidden=false;
 firstCommand.hidden=true;
 hint.hidden=true;
 meta.textContent='';
 $('#manager-tip').hidden=true;
 if(token){
  $('#invite-title').textContent='이 방송에 봇 호출';$('#invite-help').textContent='이미 동의한 DJ 방송의 봇 연결만 다시 시도하는 링크예요. 스푼에 다시 로그인할 필요가 없어요. 방송 중에도 누를 수 있어요.';
  form.hidden=true;button.hidden=false;button.textContent='이 방송에 봇 호출';$('#invite-device-code').hidden=false;$('#invite-dashboard').hidden=true;
  // 호출 링크 모드는 로그인 정보가 필요 없으므로 session 조회 없이 바로 상태를 그리고 끝냅니다.
  render(await request(endpoint));return;
 }
 if(codeEntry){$('#invite-title').textContent='다른 기기 호출 코드 입력';$('#invite-help').textContent='이미 연결된 DJ에게 받은 코드가 있을 때만 입력하세요. 처음 연결하는 DJ는 아래 "스푼 계정으로 연결하기"를 누르세요. 방송 중에도 연결할 수 있어요.';}
 // 여기서부터 일반 모드: 서버 설정(configured) -> 로그인 여부(loggedIn)/테스트 세션 여부에 따라 분기합니다.
 // 처음 서버가 깨어날 때도 안내와 음악을 바로 쓸 수 있게 연결 상태만 별도로 표시한다.
 const pending='서버에 연결하고 있어요. 기다리는 동안 단계별 안내와 음악을 이용할 수 있어요.';
 const slow=setTimeout(()=>{account.textContent=pending;},1200);
 try{session=await request('/api/session');}
 finally{
  clearTimeout(slow);
  if(account.textContent===pending)account.textContent='연결 상태를 확인하고 있어요.';
 }
 if(!session.configured){
   guide?.update({signedIn:false,phase:'unconfigured'});
   card.hidden=!isCall;
   account.textContent='서버의 스푼 연결 설정을 확인해야 합니다.';
   $('#invite-dashboard').hidden=!session.demo;
   $('#invite-dashboard').textContent='첫 화면에서 테스트하기';
   return;
 }
 form.hidden=false;
 $('#invite-dashboard').textContent='방송 관리 화면';
 // 로그인 여부를 안 뒤에 넘기기 기록을 읽습니다(로그인 전 기록은 동의가 끝났으면 지워짐). 버튼 문구는 항상 이 상태와 함께 정합니다.
 inAppContinue=triedOutside();
 if(session.loggedIn&&!session.testing){
  $('#invite-dashboard').hidden=false;
  $('#connect-handle-help').textContent='아이디 저장은 화면 표시만 바꿔요. 계정을 변경하려면 스푼에서 다시 동의하세요.';
  button.hidden=false;copy.hidden=false;$('#invite-device-code').hidden=false;saveHandle.hidden=false;
  authorize.textContent=inAppContinue?CONTINUE_LABEL:'다른 계정으로 연결하기';authorize.classList.remove('primary');
  $('#connect-handle-label').textContent='연결한 스푼 @아이디 (표시용)';
  await check();
 }else{
  // 로그인 전: 단계 표시를 처음 상태로 두고, 사용자가 @아이디 입력 후 '스푼 계정으로 연결하기'(form 제출)를 누르길 기다립니다.
  guide?.update({signedIn:false,phase:'signed-out'});
  lastView=null;commandChecked=false;
  card.hidden=true;
  card.dataset.phase='signed-out';
  $('#connect-handle-label').textContent='스푼 @아이디 추가 (선택)';
  if(!consentAccount.isConnected)$('#connect-handle-help').replaceChildren('스푼 가입 때와 같은 방법으로 ',consentAccount,'에 로그인하세요.');
  authorize.textContent=inAppContinue?CONTINUE_LABEL:'스푼 계정으로 연결하기';authorize.classList.add('primary');
  // 초대 링크로 왔으면 아이디를 한 번만 채우고, 어느 계정으로 로그인해야 하는지 제목·체크리스트에 적습니다(새로 고침해도 사용자가 고친 값은 유지).
  if(invited&&!prefilled){prefilled=true;$('#handle-details').open=true;handleInput.value='@'+invited;$('#invite-title').textContent=`@${invited} 님 방송에 봇 연결`;showConsentAccount(invited);}
 }
}catch(error){
  status.textContent=error.message;
  account.textContent='서버 연결이 지연되고 있어요. 잠시 후 아래의 ‘연결 상태 새로고침’을 눌러 주세요.';
  $('#more-tools').open=true;
}}
// 첫 구성 후 watchConnection 이 check 를 주기적으로(약 3초) 호출해 연결 상태를 계속 새로 고칩니다(invite-tools.mjs).
await initialize();maybeAutoExternal();watchConnection(check);

// 스푼 계정 연결 시작: 입력한 @아이디를 검증해 /oauth/start 로 이동합니다. 아이디 형식이 틀리면 예외 문구를 표시하고 입력칸으로 돌아갑니다.
// 앱 안 브라우저에서는 스푼 로그인 쿠키가 막히거나 로그인 창이 안 열리는 일이 많아, 동의를 시작하기 전에 같은 화면(@아이디 포함)을 Chrome·Safari로 먼저 엽니다.
// 밖으로 넘기기를 시도했는데 넘어가지 않았거나(앱이 막음·Chrome 없음) 넘길 방법이 없으면, 버튼을 한 번 더 눌렀을 때 이 앱 안에서 그대로 진행합니다.
form.onsubmit=event=>{event.preventDefault();try{
 // 로그인된 브라우저에서 남의 초대 링크를 열었으면 입력칸(로그인된 DJ의 표시용 아이디) 대신 초대 아이디로 동의를 시작합니다(chosenHandle).
 const chosen=chosenHandle(),next=connectStartUrl(chosen);
 guide?.stop();
 if(inApp&&!inAppContinue){
  const handoff=inviteLink(location.origin,chosen),target=externalBrowserUrl(handoff,navigator.userAgent);
  inAppContinue=true;authorize.textContent=CONTINUE_LABEL;
  if(target){try{sessionStorage.setItem(TRIED,JSON.stringify({paths:[location.pathname,new URL(handoff).pathname],session:sessionMark()}));}catch{}status.textContent='Chrome·Safari에서 열린 화면에서 "스푼 계정으로 연결하기"를 다시 눌러 주세요. 넘어가지 않았다면 버튼을 한 번 더 눌러 이 앱에서 계속할 수 있어요.';location.href=target;return;}
  status.textContent='이 앱 안에서는 스푼 로그인이 막힐 수 있어요. 위의 「주소 복사」로 Chrome·Safari에서 여는 것을 권해요. 그래도 계속하려면 버튼을 한 번 더 누르세요.';return;
 }
 location.assign(next);
}catch(error){status.textContent=error.message;$('#handle-details').open=true;handleInput.focus();}};
// 다른 DJ 초대: 적은 @아이디로 맞춤 링크(/start?dj=아이디)와 붙여 넣을 안내문을 만들어 복사·공유합니다. 서버에는 아무것도 저장하지 않습니다.
const otherStatus=$('#invite-other-status'),otherText=$('#invite-other-text');
const buildInvite=()=>{const link=inviteLink(location.origin,$('#invite-other-handle').value);return inviteMessage(link,inviteHandle(new URL(link).search));};
$('#invite-other-form').onsubmit=async event=>{event.preventDefault();try{otherStatus.textContent=await copyCallUrl(buildInvite(),otherText)?'초대 안내문을 복사했어요. 카카오톡 등에 붙여 넣어 보내세요.':'아래 안내문을 길게 눌러 복사하세요.';}catch(error){otherStatus.textContent=error.message;}};
$('#invite-other-share').onclick=async()=>{try{const text=buildInvite();if(navigator.share)try{await navigator.share({title:'라디오메이트 봇 연결 안내',text});return;}catch(error){if(error.name==='AbortError')return;}otherStatus.textContent=await copyCallUrl(text,otherText)?'공유를 지원하지 않아 안내문을 복사했어요.':'아래 안내문을 길게 눌러 복사하세요.';}catch(error){otherStatus.textContent=error.message;}};
// 표시용 스푼 @아이디만 저장합니다(연결/권한과는 무관). 빈 값을 저장하면 지우기.
saveHandle.onclick=async()=>{saveHandle.disabled=true;try{const result=await request('/api/spoon-handle',{handle:handleInput.value});status.textContent=result.handle?`@${result.handle}(으)로 표시할게요.`:'표시용 아이디를 지웠어요.';await check();}catch(error){status.textContent=error.message;}finally{saveHandle.disabled=false;}};
// '봇 호출/다시 확인' 버튼: endpoint 로 POST 해 즉시 재연결을 요청합니다. preview(테스트 공간)이면 실제 호출이 아님을 알리고, 응답 후 상태를 다시 확인합니다.
button.onclick=async()=>{button.disabled=true;status.textContent='지금 바로 다시 확인하고 있어요…';try{const result=await request(endpoint,{});status.textContent=result.preview?'테스트 공간입니다. 실제 방송에는 호출되지 않습니다.':result.connected?'봇이 방송에 연결되어 있어요.':'다시 확인을 요청했어요. 현재 연결 상태를 확인해 주세요.';await check();}catch(error){status.textContent=error.message;}finally{button.disabled=false;}};
// 다음 방송부터 로그인 없이 쓸 수 있는 전용 호출 링크를 발급(/api/bot-call-link)해 클립보드에 복사합니다. 복사가 막히면 링크 입력칸에 주소를 보여 주어 직접 복사하게 합니다.
copy.onclick=async()=>{copy.disabled=true;try{const result=await request('/api/bot-call-link',{});status.textContent=await copyCallUrl(result.url,linkBox)?'다음 방송에도 로그인 없이 호출할 전용 링크를 복사했습니다.':'아래 주소를 길게 눌러 복사해 보관하세요.';}catch(error){status.textContent=error.message;}finally{copy.disabled=false;}};
// 현재 화면 주소(다른 기기에서 열 수 있는 형태)를 복사합니다.
$('#invite-copy-guide').onclick=async()=>{status.textContent=await copyCallUrl(portableCallUrl(location),linkBox)?'이 화면 주소를 복사했습니다.':'아래 주소를 길게 눌러 복사한 뒤 다른 기기의 브라우저 주소창에 붙여넣으세요.';};
// 기기의 공유 시트(navigator.share)가 있으면 사용하고, 사용자가 취소(AbortError)하면 조용히 끝냅니다. 그 외 실패/미지원이면 주소 복사로 대신합니다.
$('#invite-share').onclick=async()=>{const url=token?portableCallUrl(location):linkBox.value||portableCallUrl(location);if(navigator.share)try{await navigator.share({title:'라디오메이트 방송 봇 호출',url});return;}catch(error){if(error.name==='AbortError')return;}status.textContent=await copyCallUrl(url,linkBox)?'다른 기기에서 열 주소를 복사했습니다.':'아래 주소를 길게 눌러 복사하세요.';};
// 수동 새로 고침: 화면 모드를 다시 판단하고 상태도 즉시 확인합니다.
$('#invite-refresh').onclick=async()=>{status.textContent='';await initialize();await check();};
// 다른 기기에서 입력한 호출 코드를 서버(/api/bot-call-code)에 보내고, 받은 호출 링크 주소로 이동합니다.
$('#device-code-form').onsubmit=async event=>{event.preventDefault();const submit=event.currentTarget.querySelector('button');submit.disabled=true;try{const result=await request('/api/bot-call-code',{code:$('#device-code').value});location.assign(result.url);}catch(error){status.textContent=error.message;status.scrollIntoView({block:'nearest'});}finally{submit.disabled=false;}};
// 일회용 호출 코드 발급: 본인 모드이면 먼저 호출 링크를 발급받아 그 토큰으로 요청합니다. 코드는 앞 5자리-나머지로 나눠 보여 주고, 만료 시각(한국어 시:분)을 함께 알립니다. 다른 기기에서는 /call 주소에서 입력합니다.
$('#invite-device-code').onclick=async event=>{const control=event.currentTarget;control.disabled=true;try{let target=endpoint;if(!token){const result=await request('/api/bot-call-link',{});target='/api/bot-call-public/'+new URL(result.url).pathname.split('/').at(-1);}const result=await request(target,{action:'device-code'}),code=result.code.slice(0,5)+'-'+result.code.slice(5);status.textContent=`${result.dj} 전용 호출 코드: ${code} · ${new Date(result.expiresAt).toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit'})}까지 · 다른 기기에서 ${location.origin}/call 을 직접 열고 입력하세요.`;}catch(error){status.textContent=error.message;}finally{control.disabled=false;}};
