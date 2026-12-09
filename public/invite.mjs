// public/invite.mjs — 연결 도우미 페이지(invite.html) 스크립트
// 한 화면에서 1) 스푼 계정 동의 2) 방송 켜기 3) 봇 자동 연결 순서를 보여 주고 3초마다 상태를 새로 고칩니다.
// 서버 API: /api/session, /api/connect-status(연결 상태), /api/reconnect(다시 연결), /api/bot-call-link(호출 링크 발급),
//           /api/bot-call-public/<토큰>(링크로 연 사람용 상태·연결), /api/bot-call-code, /api/spoon-handle(@아이디 저장). 동의 화면은 /oauth/start.
// 연결: connect-ui.mjs(순수 함수), invite-tools.mjs(주소·반복 확인·복사), request-json.mjs(요청)
import {requestJSON} from './request-json.mjs';
import {callToken,portableCallUrl,watchConnection,copyCallUrl} from './invite-tools.mjs';
import {connectStartUrl,inAppBrowser,chromeIntentUrl,stepStates,waitingMeta,managerTip} from './connect-ui.mjs';
// 연결 도우미: 한 화면에서 1) 스푼 계정 동의 2) 방송 켜기 3) 봇 자동 연결 순서를 보여 주고, 3초마다 상태를 스스로 새로 고칩니다.
// [준비] 화면 요소(#invite-*, #connect-*)와 현재 주소에서 호출 토큰을 읽어 둡니다.
const $=s=>document.querySelector(s);
const account=$('#invite-account'),status=$('#invite-status'),button=$('#invite-summon'),authorize=$('#invite-authorize'),copy=$('#invite-copy'),linkBox=$('#invite-link');
const card=$('#connect-card'),hint=$('#connect-hint'),meta=$('#connect-meta'),form=$('#connect-form'),handleInput=$('#connect-handle'),saveHandle=$('#connect-save-handle');
const token=callToken(location.pathname),codeEntry=/^\/call\/?$/.test(location.pathname);
$('#device-code-panel').hidden=!codeEntry;
// session: /api/session 결과, checking: 상태 확인이 겹쳐 실행되지 않게 하는 잠금.
let session=null,checking=false;
const request=(path,data)=>requestJSON(path,data,{csrf:session?.csrf||''});
// 토큰(/call/<토큰>)으로 열렸으면 공개 호출 API, 아니면 로그인한 DJ 본인용 재연결 API 를 씁니다.
const endpoint=token?'/api/bot-call-public/'+token:'/api/reconnect';

// 카카오톡 등 앱 안 브라우저 안내
const inApp=inAppBrowser(navigator.userAgent);
if(inApp){$('#inapp-warning').hidden=false;const intent=chromeIntentUrl(location.href,navigator.userAgent);const open=$('#inapp-open');if(intent)open.href=intent;else open.hidden=true;
 $('#inapp-copy').onclick=async()=>{status.textContent=await copyCallUrl(location.href,linkBox)?'주소를 복사했어요. Chrome·Safari 주소창에 붙여 넣으세요.':'아래 주소를 길게 눌러 복사하세요.';};}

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
async function check(){if(document.hidden||checking)return;checking=true;try{
 if(token)render(await request(endpoint));
 else if(session?.loggedIn&&!session.testing){const view=await request('/api/connect-status');render(view);if(document.activeElement!==handleInput&&!handleInput.value)handleInput.value=view.handle?'@'+view.handle:'';}
}catch(error){status.textContent=error.message;}finally{checking=false;}}

// 첫 진입: /api/session 으로 로그인 여부를 보고 화면 모드(DJ 본인 / 호출 링크 / 코드 입력)를 정합니다.
async function initialize(){try{
 button.hidden=true;copy.hidden=true;$('#invite-device-code').hidden=true;
 if(token){
  $('#invite-title').textContent='이 방송에 봇 호출';$('#invite-help').textContent='이미 동의한 DJ 방송의 봇 연결만 다시 시도하는 링크예요. 스푼에 다시 로그인할 필요가 없어요. 방송 중에도 누를 수 있어요.';
  form.hidden=true;button.hidden=false;button.textContent='이 방송에 봇 호출';$('#invite-device-code').hidden=false;$('#invite-dashboard').hidden=true;
  render(await request(endpoint));return;
 }
 if(codeEntry){$('#invite-title').textContent='다른 기기 호출 코드 입력';$('#invite-help').textContent='이미 연결된 DJ에게 받은 코드가 있을 때만 입력하세요. 처음 연결하는 DJ는 아래 "스푼 계정으로 연결하기"를 누르세요. 방송 중에도 연결할 수 있어요.';}
 session=await request('/api/session');
 if(!session.configured){account.textContent='서버의 스푼 연결 설정을 확인해야 합니다.';form.hidden=true;return;}
 if(session.loggedIn&&!session.testing){
  button.hidden=false;copy.hidden=false;$('#invite-device-code').hidden=false;saveHandle.hidden=false;
  authorize.textContent='다른 계정으로 연결하기';authorize.classList.remove('primary');
  $('#connect-handle-label').textContent='연결한 스푼 @아이디 (표시용)';
  await check();
 }else{
  markSteps({signedIn:false});card.dataset.phase='signed-out';
  account.textContent='아직 연결된 스푼 계정이 없어요. 방송하는 계정의 @아이디를 적고 "스푼 계정으로 연결하기"를 눌러 주세요.';
 }
}catch(error){status.textContent=error.message;}}
await initialize();watchConnection(check);

form.onsubmit=event=>{event.preventDefault();try{location.assign(connectStartUrl(handleInput.value));}catch(error){status.textContent=error.message;handleInput.focus();}};
saveHandle.onclick=async()=>{saveHandle.disabled=true;try{const result=await request('/api/spoon-handle',{handle:handleInput.value});status.textContent=result.handle?`@${result.handle}(으)로 표시할게요.`:'표시용 아이디를 지웠어요.';await check();}catch(error){status.textContent=error.message;}finally{saveHandle.disabled=false;}};
button.onclick=async()=>{button.disabled=true;status.textContent='지금 바로 다시 확인하고 있어요…';try{const result=await request(endpoint,{});status.textContent=result.preview?'테스트 공간입니다. 실제 방송에는 호출되지 않습니다.':result.connected?'봇이 방송에 연결되어 있어요.':'다시 확인을 요청했어요. 방송이 켜져 있으면 몇 초 안에 연결돼요.';await check();}catch(error){status.textContent=error.message;}finally{button.disabled=false;}};
copy.onclick=async()=>{copy.disabled=true;try{const result=await request('/api/bot-call-link',{});status.textContent=await copyCallUrl(result.url,linkBox)?'다음 방송에도 로그인 없이 호출할 전용 링크를 복사했습니다.':'아래 주소를 길게 눌러 복사해 보관하세요.';}catch(error){status.textContent=error.message;}finally{copy.disabled=false;}};
$('#invite-copy-guide').onclick=async()=>{status.textContent=await copyCallUrl(portableCallUrl(location),linkBox)?'이 화면 주소를 복사했습니다.':'아래 주소를 길게 눌러 복사한 뒤 다른 기기의 브라우저 주소창에 붙여넣으세요.';};
$('#invite-share').onclick=async()=>{const url=token?portableCallUrl(location):linkBox.value||portableCallUrl(location);if(navigator.share)try{await navigator.share({title:'라디오메이트 방송 봇 호출',url});return;}catch(error){if(error.name==='AbortError')return;}status.textContent=await copyCallUrl(url,linkBox)?'다른 기기에서 열 주소를 복사했습니다.':'아래 주소를 길게 눌러 복사하세요.';};
$('#invite-refresh').onclick=async()=>{status.textContent='';await initialize();await check();};
$('#device-code-form').onsubmit=async event=>{event.preventDefault();const submit=event.currentTarget.querySelector('button');submit.disabled=true;try{const result=await request('/api/bot-call-code',{code:$('#device-code').value});location.assign(result.url);}catch(error){status.textContent=error.message;status.scrollIntoView({block:'nearest'});}finally{submit.disabled=false;}};
$('#invite-device-code').onclick=async event=>{const control=event.currentTarget;control.disabled=true;try{let target=endpoint;if(!token){const result=await request('/api/bot-call-link',{});target='/api/bot-call-public/'+new URL(result.url).pathname.split('/').at(-1);}const result=await request(target,{action:'device-code'}),code=result.code.slice(0,5)+'-'+result.code.slice(5);status.textContent=`${result.dj} 전용 호출 코드: ${code} · ${new Date(result.expiresAt).toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit'})}까지 · 다른 기기에서 ${location.origin}/call 을 직접 열고 입력하세요.`;}catch(error){status.textContent=error.message;}finally{control.disabled=false;}};
