// [이 파일은 무엇인가요?]
// "프로필 브릿지" 브라우저 확장의 서비스 워커(백그라운드 스크립트)입니다.
// 서비스 워커는 화면 없이 브라우저 뒤에서 돌며, 필요할 때만 깨어나 이벤트(알람·메시지 등)를 처리하는 확장의 "두뇌"입니다. 오래 켜져 있지 않아서 변수는 언제든 사라질 수 있습니다.
// 하는 일: 30초마다 라디오메이트 서버에 "프로필 변경 작업(job)이 있나요?"라고 묻고(claim),
//   있으면 스푼캐스트 프로필 편집 페이지를 보이지 않는 새 탭으로 열어 스푼 프로필을 바꾼 뒤(applySpoonProfile), 결과(성공/실패)를 서버에 알립니다.
// 실행: 크롬이 확장을 설치/시작할 때 자동으로 로드되고, 아래 알람(chrome.alarms)이 주기적으로 poll() 을 호출합니다. 직접 실행하는 파일이 아닙니다.
import {applySpoonProfile} from './spoon-profile.mjs';
// running: poll/probe 가 동시에 두 번 돌지 않게 하는 잠금 표시. alarm: 알람 이름표.
let running=false;
const alarm='profile-bridge';
// 서버 API 호출 도우미: POST {origin}/api/profile-bridge/{action}, 헤더 Authorization 에 확장 설정의 키(Bearer 토큰)를 담아 JSON 을 보냅니다.
// 20초(20000ms) 안에 응답이 없으면 AbortSignal.timeout 이 요청을 중단합니다. 응답이 실패(ok 아님)면 status 를 붙인 오류를 던집니다.
async function request(config,action,data={}){
  const response=await fetch(config.origin+'/api/profile-bridge/'+action,{method:'POST',headers:{Authorization:'Bearer '+config.key,'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Object.assign(Error('server-auth-or-network'),{status:response.status});return response.json();
}
// 스푼 프로필 편집 페이지를 백그라운드 탭(active:false)으로 열어 작업하고, 끝나면 반드시 탭을 닫습니다(finally).
// profile 이 null 이면 "점검(probe)" 용도로 페이지만 열어 보고 결과를 받아옵니다(무엇이 일어나는지는 applySpoonProfile 구현에 달려 있음).
async function spoon(config,profile=null){
  const tab=await chrome.tabs.create({url:'https://www.spooncast.net/kr/channel/'+config.botId+'/edit',active:false});
  try{
    // Loading includes both the page module and Spoon's normal login initialization.
    // 1초 간격으로 최대 30번(약 30초) 탭 로딩 상태를 확인합니다. 'complete' 가 되면 탈출, 마지막 시도까지 안 되면 page-timeout 으로 실패 반환.
    for(let i=0;i<30;i++){
      const state=await chrome.tabs.get(tab.id);
      if(state.status==='complete')break;
      if(i===29)return {ok:false,reason:'page-timeout'};
      await new Promise(r=>setTimeout(r,1000));
    }
    // 로딩 완료 후 2.5초(2500ms) 더 기다려 스푼 페이지의 자체 초기화(로그인 상태 복원 등)가 끝나게 합니다.
    await new Promise(r=>setTimeout(r,2500));
    // 페이지 안에서 applySpoonProfile 함수를 실행합니다. world:'MAIN' 은 확장의 격리 공간이 아니라 페이지 본래의 자바스크립트 환경에서 실행한다는 뜻입니다.
    // 이 함수는 페이지에 복사되어 실행되므로 바깥 변수를 쓸 수 없고 args 로 넘긴 값만 받습니다. 결과가 없으면 page-unavailable 로 처리합니다.
    const results=await chrome.scripting.executeScript({target:{tabId:tab.id},world:'MAIN',func:applySpoonProfile,args:[config.botId,profile]});
    return results[0]?.result||{ok:false,reason:'page-unavailable'};
  }finally{await chrome.tabs.remove(tab.id).catch(()=>{});}
}
// 한 번의 확인 주기: (1) 저장된 설정을 읽고 꺼져 있으면 종료 (2) 못 보낸 결과 통보(pendingAck)가 있으면 먼저 재전송
// (3) 서버에서 작업을 하나 받아(claim) 실행 (4) 결과를 저장한 뒤 서버에 통보. 어디서든 실패하면 lastResult 에 실패 사유를 남깁니다.
async function poll(){
  if(running)return;running=true;
  try{
    const {config,pendingAck}=await chrome.storage.local.get(['config','pendingAck']);if(!config?.enabled)return;
    // 재전송이 HTTP 409(충돌)로 거절되면 오류로 보지 않고 넘어가 pendingAck 를 지웁니다(코드상 동작). 그 외 오류는 바깥 catch 로 올립니다.
    // A lost acknowledgement must never execute the profile update a second time.
    if(pendingAck){try{await request(config,'result',pendingAck);}catch(error){if(error.status!==409)throw error;}await chrome.storage.local.remove('pendingAck');}
    // 받을 작업이 없으면(job 없음) 조용히 종료합니다.
    const {job}=await request(config,'claim');if(!job)return;
    // 작업이 이 확장에 설정된 봇 계정용이 아니면 실행하지 않고 wrong-account 로 실패 처리합니다(엉뚱한 계정을 바꾸지 않기 위한 안전장치).
    let result;
    if(job.botId!==config.botId)result={ok:false,reason:'wrong-account'};
    else result=await spoon(config,job.profile).catch(()=>({ok:false,reason:'page-unavailable'}));
    // 통보(ack)를 먼저 저장소에 써 둔 뒤 서버에 보내고, 성공하면 지웁니다: 전송 중 워커가 꺼져도 다음 주기에 다시 통보할 수 있게 하기 위함입니다.
    const ack={id:job.id,ok:result.ok===true};
    await chrome.storage.local.set({pendingAck:ack,lastResult:result});
    await request(config,'result',ack);await chrome.storage.local.remove('pendingAck');
  }catch{await chrome.storage.local.set({lastResult:{ok:false,reason:'server-auth-or-network'}});}
  finally{running=false;}
}
// 알람 등록: periodInMinutes 0.5 = 30초마다. 확장 설치 시(onInstalled)와 브라우저 시작 시(onStartup)에 만듭니다.
// 알람이 울리면 이름이 맞을 때 poll() 을 실행합니다(void = 결과를 기다리지 않음).
chrome.alarms.onAlarm.addListener(a=>{if(a.name===alarm)void poll();});
chrome.runtime.onStartup.addListener(()=>void chrome.alarms.create(alarm,{periodInMinutes:0.5}));
chrome.runtime.onInstalled.addListener(()=>void chrome.alarms.create(alarm,{periodInMinutes:0.5}));
// 확장의 다른 화면(팝업/설정 페이지)이 보내는 메시지 처리. 자기 확장이 보낸 메시지만 받습니다.
//  - probe: 작업 없이 스푼 프로필 페이지가 열리는지 점검. 작업 중(running)이면 busy 로 거절.
//  - poll : 지금 바로 한 번 확인 주기를 실행.
// 비동기로 응답하므로 true 를 반환해 "나중에 reply 를 부를 것"이라고 크롬에 알립니다.
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
  if(sender.id!==chrome.runtime.id)return;
  if(message.action==='probe'){
    if(running){reply({ok:false,reason:'busy'});return;}
    running=true;spoon(message.config).then(reply,()=>reply({ok:false,reason:'page-unavailable'})).finally(()=>{running=false;});return true;
  }
  if(message.action==='poll'){poll().then(()=>reply({ok:true}));return true;}
});
