const form=document.querySelector('form'),status=document.querySelector('[role=status]');
const setupLabel=document.createElement('label');setupLabel.textContent='운영자 설정 파일 불러오기';
const setup=document.createElement('input');setup.type='file';setup.accept='.json,application/json';setupLabel.append(setup);form.prepend(setupLabel);
setup.onchange=async()=>{try{const file=setup.files[0];if(!file||file.size>4096)throw Error();const config=JSON.parse(await file.text());for(const key of ['origin','botId','key']){if(typeof config[key]!=='string')throw Error();form.elements[key].value=config[key];}status.textContent='설정을 불러왔습니다. 계정 확인 후 연결을 눌러주세요.';}catch{status.textContent='올바른 운영자 설정 파일을 선택하세요.';}};
const messages={'wrong-account':'로그인한 계정이 설정한 봇 계정과 다릅니다.','web-version-changed':'스푼 웹이 업데이트되어 연결 코드를 갱신해야 합니다.','login-or-network':'봇 계정 로그인 또는 스푼 연결을 확인하세요.','server-auth-or-network':'라디오메이트 서버 주소·연결 키·서버 실행 상태를 확인하세요.','busy':'앞선 요청이 처리 중입니다. 잠시 후 확인하세요.'};
const current=await chrome.storage.local.get(['config','lastResult']);
if(current.config)for(const key of ['origin','botId','key'])form.elements[key].value=current.config[key];
status.textContent=current.lastResult?(current.lastResult.ok?'마지막 스푼 요청을 확인했습니다.':messages[current.lastResult.reason]||'스푼 요청 처리에 실패했습니다.'):current.config?.enabled?'연결됨 · 약 30초 간격으로 요청을 확인합니다.':'연결 전';
form.onsubmit=async event=>{
  event.preventDefault();const button=form.querySelector('button');button.disabled=true;
  try{
    const origin=new URL(form.elements.origin.value).origin,botId=form.elements.botId.value.trim(),key=form.elements.key.value.trim();
    if(!/^https:\/\//.test(origin)&&!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))throw Error('HTTPS 서버 또는 로컬 서버 주소를 입력하세요.');
    if(!/^[1-9]\d{0,14}$/.test(botId)||!/^[a-f0-9]{64}$/.test(key))throw Error('봇 ID와 64자리 연결 키를 확인하세요.');
    const granted=await chrome.permissions.request({origins:[origin+'/*']});if(!granted)throw Error('해당 라디오메이트 서버 연결 권한이 필요합니다.');
    status.textContent='로그인한 봇 계정을 확인합니다…';
    const config={origin,botId,key,enabled:false};
    const result=await chrome.runtime.sendMessage({action:'probe',config});
    if(!result?.ok)throw Error(messages[result?.reason]||'봇 계정을 확인하지 못했습니다.');
    config.enabled=true;await chrome.storage.local.set({config});await chrome.runtime.sendMessage({action:'poll'});
    status.textContent='봇 계정 '+result.name+' 연결됨. 브라우저가 켜져 있으면 약 30초 안에 적용합니다.';
  }catch(error){status.textContent=error.message;}finally{button.disabled=false;}
};
document.querySelector('#stop').onclick=async()=>{const {config}=await chrome.storage.local.get('config');if(config)await chrome.storage.local.set({config:{...config,enabled:false}});status.textContent='새 요청 처리를 중지했습니다. 이미 시작된 저장은 완료될 수 있습니다.';};
document.querySelector('#poll').onclick=async()=>{await chrome.runtime.sendMessage({action:'poll'});const {lastResult}=await chrome.storage.local.get('lastResult');status.textContent=lastResult?.ok?'스푼 저장 확인 완료':messages[lastResult?.reason]||'요청 확인 완료. 관리 화면에서 상태를 확인하세요.';};
