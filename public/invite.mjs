// public/invite.mjs — 연결 도우미 페이지(invite.html) 스크립트
// 한 화면에서 1) 스푼 계정 동의 2) 방송 켜기 3) 봇 자동 연결 순서를 보여 주고 3초마다 상태를 새로 고칩니다.
// 서버 API: /api/session, /api/connect-status(연결 상태), /api/reconnect(다시 연결), /api/bot-call-link(호출 링크 발급),
//           /api/bot-call-public/<토큰>(링크로 연 사람용 상태·연결), /api/bot-call-code, /api/spoon-handle(@아이디 저장). 동의 화면은 /oauth/start.
// 연결: connect-ui.mjs(순수 함수), invite-tools.mjs(주소·반복 확인·복사), request-json.mjs(요청)
// [주의] 모듈 최상위에서 await(initialize) 를 쓰는 브라우저 전용 스크립트입니다. <script type="module"> 로만 불러와야 하며 Node 에서 import 하면 document 가 없어 실패합니다.
// 화면 모드 3가지: (1) /call/<토큰> 링크로 연 손님/다른 기기, (2) /call 코드 입력 화면, (3) 로그인한 DJ 본인. 모드에 따라 보이는 버튼과 호출 API 가 다릅니다.
// 요청마다 session.csrf 를 X-CSRF-Token 으로 보냅니다(로그인 전에는 빈 값).
import {requestJSON} from './request-json.mjs';
import {callToken,portableCallUrl,watchConnection,copyCallUrl} from './invite-tools.mjs';
import {connectStartUrl,inAppBrowser,chromeIntentUrl,stepStates,waitingMeta,managerTip} from './connect-ui.mjs';
// 연결 도우미: 한 화면에서 1) 스푼 계정 동의 2) 방송 켜기 3) 봇 자동 연결 순서를 보여 주고, 3초마다 상태를 스스로 새로 고칩니다.
// [준비] 화면 요소(#invite-*, #connect-*)와 현재 주소에서 호출 토큰을 읽어 둡니다.
// document.querySelector 의 짧은 이름. 아래 변수들은 invite.html 의 요소 id 와 1:1 대응하므로 id 를 바꾸면 여기도 고쳐야 합니다(없는 id 면 null 이라 첫 사용 때 오류).
const $=s=>document.querySelector(s);
const account=$('#invite-account'),status=$('#invite-status'),button=$('#invite-summon'),authorize=$('#invite-authorize'),copy=$('#invite-copy'),linkBox=$('#invite-link');
const card=$('#connect-card'),hint=$('#connect-hint'),meta=$('#connect-meta'),form=$('#connect-form'),handleInput=$('#connect-handle'),saveHandle=$('#connect-save-handle');
// token: 주소 /call/<토큰> 의 토큰(없으면 빈 값). codeEntry: 코드 입력 전용 주소(/call)인지 여부. 코드 입력 패널은 이 주소에서만 보입니다.
const token=callToken(location.pathname),codeEntry=/^\/call\/?$/.test(location.pathname);
$('#device-code-panel').hidden=!codeEntry;
// session: /api/session 결과, checking: 상태 확인이 겹쳐 실행되지 않게 하는 잠금.
let session=null,checking=false;
const request=(path,data)=>requestJSON(path,data,{csrf:session?.csrf||''});
// 토큰(/call/<토큰>)으로 열렸으면 공개 호출 API, 아니면 로그인한 DJ 본인용 재연결 API 를 씁니다.
// 이 변수 하나로 호출 링크 모드/본인 모드를 구분합니다. GET 은 상태 조회, POST({}) 는 봇 재연결 요청입니다.
const endpoint=token?'/api/bot-call-public/'+token:'/api/reconnect';

// 카카오톡 등 앱 안 브라우저 안내
const inApp=inAppBrowser(navigator.userAgent);
if(inApp){$('#inapp-warning').hidden=false;const intent=chromeIntentUrl(location.href,navigator.userAgent);const open=$('#inapp-open');if(intent)open.href=intent;else open.hidden=true;
 $('#inapp-copy').onclick=async()=>{status.textContent=await copyCallUrl(location.href,linkBox)?'주소를 복사했어요. Chrome·Safari 주소창에 붙여 넣으세요.':'아래 주소를 길게 눌러 복사하세요.';};}

// 3단계 표시(.connect-steps)를 상태에 맞춰 done/current 클래스로 칠합니다. stepStates 는 connect-ui.mjs 의 순수 함수입니다.
function markSteps(state){const s=stepStates(state);document.querySelectorAll('.connect-steps li').forEach(li=>{li.classList.toggle('done',s[li.dataset.step]==='done');li.classList.toggle('current',s[li.dataset.step]==='current');});}
// 서버가 준 연결 상태(view.phase: waiting/connected/reconsent …)를 단계 표시·안내 문구·버튼에 반영합니다.
function render(view){
 card.dataset.phase=view.phase||'starting';account.textContent=view.state||'방송 연결을 기다리고 있어요.';
 hint.hidden=!view.hint;hint.textContent=view.hint||'';meta.textContent=waitingMeta(view);
 markSteps({signedIn:true,phase:view.phase,managerReady:view.managerReady});
 const tip=managerTip(view),tipBox=document.querySelector('#manager-tip');if(tipBox){tipBox.hidden=!tip;tipBox.textContent=tip;}
 if(view.phase==='reconsent'){authorize.textContent='스푼 계정으로 다시 동의하기';authorize.classList.add('primary');}
}
// 상태를 서버에서 한 번 확인해 render() 합니다(화면이 숨겨져 있거나 이미 확인 중이면 건너뜀). watchConnection 이 3초마다 호출합니다.
// 상태 확인 한 번: 토큰 모드면 공개 API, 본인 모드면 /api/connect-status 를 조회합니다. 테스트 세션(session.testing)에서는 조회하지 않습니다. 사용자가 아이디 입력칸을 쓰는 중이거나 이미 값이 있으면 입력값을 덮어쓰지 않습니다. 실패는 status 문구로만 표시하고 반복 확인은 계속됩니다.
async function check(){if(document.hidden||checking)return;checking=true;try{
 if(token)render(await request(endpoint));
 else if(session?.loggedIn&&!session.testing){const view=await request('/api/connect-status');render(view);if(document.activeElement!==handleInput&&!handleInput.value)handleInput.value=view.handle?'@'+view.handle:'';}
}catch(error){status.textContent=error.message;}finally{checking=false;}}

// 첫 진입: /api/session 으로 로그인 여부를 보고 화면 모드(DJ 본인 / 호출 링크 / 코드 입력)를 정합니다.
// 화면을 다시 그릴 때(새로고침 버튼 포함) 여러 번 호출될 수 있으므로 버튼 표시 상태를 먼저 초기 상태로 돌립니다.
async function initialize(){try{
 button.hidden=true;copy.hidden=true;$('#invite-device-code').hidden=true;
 if(token){
  $('#invite-title').textContent='이 방송에 봇 호출';$('#invite-help').textContent='이미 동의한 DJ 방송의 봇 연결만 다시 시도하는 링크예요. 스푼에 다시 로그인할 필요가 없어요. 방송 중에도 누를 수 있어요.';
  form.hidden=true;button.hidden=false;button.textContent='이 방송에 봇 호출';$('#invite-device-code').hidden=false;$('#invite-dashboard').hidden=true;
  // 호출 링크 모드는 로그인 정보가 필요 없으므로 session 조회 없이 바로 상태를 그리고 끝냅니다.
  render(await request(endpoint));return;
 }
 if(codeEntry){$('#invite-title').textContent='다른 기기 호출 코드 입력';$('#invite-help').textContent='이미 연결된 DJ에게 받은 코드가 있을 때만 입력하세요. 처음 연결하는 DJ는 아래 "스푼 계정으로 연결하기"를 누르세요. 방송 중에도 연결할 수 있어요.';}
 // 여기서부터 일반 모드: 서버 설정(configured) -> 로그인 여부(loggedIn)/테스트 세션 여부에 따라 분기합니다.
 session=await request('/api/session');
 if(!session.configured){account.textContent='서버의 스푼 연결 설정을 확인해야 합니다.';form.hidden=true;return;}
 if(session.loggedIn&&!session.testing){
  button.hidden=false;copy.hidden=false;$('#invite-device-code').hidden=false;saveHandle.hidden=false;
  authorize.textContent='다른 계정으로 연결하기';authorize.classList.remove('primary');
  $('#connect-handle-label').textContent='연결한 스푼 @아이디 (표시용)';
  await check();
 }else{
  // 로그인 전: 단계 표시를 처음 상태로 두고, 사용자가 @아이디 입력 후 '스푼 계정으로 연결하기'(form 제출)를 누르길 기다립니다.
  markSteps({signedIn:false});card.dataset.phase='signed-out';
  account.textContent='아직 연결된 스푼 계정이 없어요. 방송하는 계정의 @아이디를 적고 "스푼 계정으로 연결하기"를 눌러 주세요.';
 }
}catch(error){status.textContent=error.message;}}
// 첫 구성 후 watchConnection 이 check 를 주기적으로(약 3초) 호출해 연결 상태를 계속 새로 고칩니다(invite-tools.mjs).
await initialize();watchConnection(check);

// 스푼 계정 연결 시작: 입력한 @아이디를 검증해 /oauth/start 로 이동합니다. 아이디 형식이 틀리면 예외 문구를 표시하고 입력칸으로 돌아갑니다.
form.onsubmit=event=>{event.preventDefault();try{location.assign(connectStartUrl(handleInput.value));}catch(error){status.textContent=error.message;handleInput.focus();}};
// 표시용 스푼 @아이디만 저장합니다(연결/권한과는 무관). 빈 값을 저장하면 지우기.
saveHandle.onclick=async()=>{saveHandle.disabled=true;try{const result=await request('/api/spoon-handle',{handle:handleInput.value});status.textContent=result.handle?`@${result.handle}(으)로 표시할게요.`:'표시용 아이디를 지웠어요.';await check();}catch(error){status.textContent=error.message;}finally{saveHandle.disabled=false;}};
// '봇 호출/다시 확인' 버튼: endpoint 로 POST 해 즉시 재연결을 요청합니다. preview(테스트 공간)이면 실제 호출이 아님을 알리고, 응답 후 상태를 다시 확인합니다.
button.onclick=async()=>{button.disabled=true;status.textContent='지금 바로 다시 확인하고 있어요…';try{const result=await request(endpoint,{});status.textContent=result.preview?'테스트 공간입니다. 실제 방송에는 호출되지 않습니다.':result.connected?'봇이 방송에 연결되어 있어요.':'다시 확인을 요청했어요. 방송이 켜져 있으면 몇 초 안에 연결돼요.';await check();}catch(error){status.textContent=error.message;}finally{button.disabled=false;}};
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
