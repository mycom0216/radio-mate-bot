// [이 파일은 무엇인가요?]
// "후원 화면 캡처" 브라우저 확장의 서비스 워커(백그라운드 스크립트)입니다. 서비스 워커는 화면 없이 브라우저 뒤에서 동작하며 이벤트가 있을 때 깨어납니다
// (오래 쉬면 꺼져 메모리 변수가 사라질 수 있어서, 중요한 상태는 chrome.storage.local 에 저장합니다).
// 전체 흐름:
//  1) DJ 가 팝업에서 "연결 정보"를 붙여넣고 연결(attach) → 방송 탭에 installTicks 를 주입해 1초마다 capture-tick 메시지를 보내게 함
//  2) 워커가 tick 마다 라디오메이트 서버에서 새 후원 이벤트를 받아(relay) → 사진(PNG) 5장 연속 캡처, 옵션이면 영상 녹화(오프스크린 문서에 위임)
//  3) 사진/영상은 이 PC 다운로드 폴더에 저장하고 서버에도 업로드(옵션)
// 실행: 확장 설치 후 크롬이 자동으로 로드합니다. 직접 실행하는 파일이 아닙니다. 순수 판단 규칙은 policy.mjs, 영상 녹화는 offscreen.mjs 에 있습니다.
import {ORIGIN,liveUrl,captureMotion,tabDecision,videoFilename} from './policy.mjs';
// busy: 후원 처리(tick)나 시험 캡처가 동시에 겹치지 않게 하는 잠금. lastCapture: 마지막 화면 캡처 시각(ms). manualTestEpoch: 수동 테스트·연결 변경을 구분하는 번호.
let busy=false,lastCapture=0,manualTestEpoch=0;
// tabEpoch/windowEpoch: 탭·창 별 "변경 횟수" 번호표. 캡처 도중 탭이 이동·갱신·닫히거나 다른 탭이 활성화되면 번호가 올라가 policy.mjs 가 이를 감지해 저장을 취소합니다.
const tabEpoch=new Map(),windowEpoch=new Map();
// 창에서 다른 탭이 활성화됨 / 탭 주소 변경 또는 로딩 시작 / 탭 닫힘 → 각각 번호표를 1 올립니다.
chrome.tabs.onActivated.addListener(({windowId})=>windowEpoch.set(windowId,(windowEpoch.get(windowId)||0)+1));
chrome.tabs.onUpdated.addListener((tabId,change)=>{if(change.url||change.status==='loading')tabEpoch.set(tabId,(tabEpoch.get(tabId)||0)+1);});
chrome.tabs.onRemoved.addListener(tabId=>tabEpoch.set(tabId,(tabEpoch.get(tabId)||0)+1));
// 저장소(연결 토큰 포함)를 확장의 신뢰된 화면(팝업·워커 등)에서만 읽게 제한합니다. 웹페이지에 주입된 콘텐츠 스크립트는 접근할 수 없습니다.
void chrome.storage.local.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'});
// io: policy.mjs 의 캡처 로직에 주입하는 "바깥 세상 연결 부품" 모음. epoch=탭·창 번호표 조합 문자열, tab/window=정보 조회,
// capture=현재 보이는 탭을 PNG 로 캡처(이전 캡처와 최소 550ms 간격을 두고 찍음), download=파일 다운로드.
const io={epoch:binding=>(tabEpoch.get(binding.tabId)||0)+':'+(windowEpoch.get(binding.windowId)||0),tab:id=>chrome.tabs.get(id),window:id=>chrome.windows.get(id),capture:async id=>{const wait=Math.max(0,550-(Date.now()-lastCapture));if(wait)await new Promise(resolve=>setTimeout(resolve,wait));lastCapture=Date.now();return chrome.tabs.captureVisibleTab(id,{format:'png'});},download:options=>chrome.downloads.download(options)};
// 저장소에서 확장의 상태를 한꺼번에 읽습니다: binding=현재 연결 정보, report=사진 진행 안내, options=저장 옵션, uploadReport/videoReport=업로드·영상 결과 안내.
const read=async()=>await chrome.storage.local.get(['binding','report','options','uploadReport','videoReport']);
// 저장 방식: local=이 PC 다운로드 폴더에 저장, upload=라디오메이트 서버에 보관(DJ가 태블릿·폰에서도 내려받을 수 있음). 기본은 둘 다 켬.
// video=후원 순간 영상 녹화(기본 꺼짐: 녹화 중에는 PC 부하가 늘고 크롬에 녹화 표시가 뜸), videoSeconds=녹화 길이(초), videoAudio=소리 포함.
// 저장된 옵션에 기본값을 채워 줍니다(저장된 값이 있으면 그 값이 기본값을 덮어씀).
const optionsOf=stored=>({local:true,upload:true,video:false,videoSeconds:15,videoAudio:true,...(stored||{})});
// 서버 업로드: 한 장씩 차례로 보내고(연속 촬영을 막지 않도록 촬영과 따로), 네트워크 오류면 한 번 더 시도합니다.
// uploadChain: 업로드를 줄 세우는 Promise 사슬(앞 업로드가 끝나야 다음 업로드 시작).
let uploadChain=Promise.resolve();
// 사진 한 장 업로드. image 는 data URL(base64 문자열)이라 fetch 로 Blob(이진 데이터)으로 바꿔 보냅니다. 요청당 20000ms(20초) 제한, 최대 2번 시도.
async function uploadFrame({image,event,binding}){
 const send=async()=>{
  const blob=await (await fetch(image)).blob();let last='서버에 연결하지 못했습니다.';
  for(let attempt=0;attempt<2;attempt++){
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);
   try{
    const response=await fetch(ORIGIN+'/api/screen-capture/upload',{method:'POST',headers:{Authorization:'Bearer '+binding.token,'Content-Type':'image/png','X-Capture-Event':String(event.id),'X-Capture-Frame':String(event.frame),'X-Capture-Amount':String(event.amount),'X-Capture-Time':String(event.time),'X-Capture-Nick':encodeURIComponent(event.nickname||'')},body:blob,credentials:'omit',cache:'no-store',signal:controller.signal});
    // 후원 정보는 X-Capture-* 헤더로 전달(닉네임은 인코딩). credentials:'omit' 은 쿠키를 보내지 않고 Bearer 토큰만 쓴다는 뜻입니다.
    if(response.ok)return {ok:true};
    // HTTP 상태 코드별 안내: 401 인증 만료, 413 용량 초과, 429 요청 과다, 503 서버 보관 폴더 미설정.
    last=response.status===401?'연결이 만료·해제되어 서버에 올리지 못했습니다.':response.status===413?'이미지가 서버 허용 크기를 넘었습니다.':response.status===429?'업로드가 너무 많아 잠시 건너뜁니다.':response.status===503?'서버에 캡처 보관 폴더가 설정되어 있지 않습니다.':'서버 응답 오류 '+response.status;
    // 다시 시도해도 소용없는 상태 코드는 바로 실패로 끝내고, 그 외(예: 5xx)와 네트워크 오류만 한 번 더 시도합니다.
    if([400,401,413,415,429,503].includes(response.status))return {ok:false,error:last};
   }catch(error){last=error.name==='AbortError'?'서버 업로드 시간이 초과되었습니다.':'서버에 연결하지 못했습니다.';}finally{clearTimeout(timer);}
  }
  return {ok:false,error:last};
 };
 // 앞선 업로드가 성공하든 실패하든 이번 업로드를 이어서 실행하고, 사슬은 실패가 번지지 않게 결과를 삼킨 Promise 로 갱신합니다.
 const run=uploadChain.then(send,send);uploadChain=run.then(()=>{},()=>{});return run;
}
// 업로드 결과를 집계해 팝업에 보여 줍니다. (성공·실패 장수와 마지막 안내)
// 집계 갱신도 한 번에 하나씩(uploadStats 사슬) 해야 읽고-쓰기가 겹쳐 숫자가 틀어지지 않습니다.
let uploadStats=Promise.resolve();
function trackUpload(promise){
 uploadStats=uploadStats.then(async()=>{
  const result=await promise.catch(error=>({ok:false,error:error.message})),{uploadReport}=await read(),base=uploadReport||{ok:0,fail:0};
  await chrome.storage.local.set({uploadReport:{ok:base.ok+(result.ok?1:0),fail:base.fail+(result.ok?0:1),last:result.ok?'서버에 보관했습니다.':result.error,at:Date.now()}});
 }).catch(()=>{});
}
// ── 후원 순간 영상 녹화 ──
// 서비스 워커는 녹화를 직접 못 해서, 숨은 문서(offscreen.html)에 탭 화면 스트림을 넘겨 녹화하게 합니다. 끝나면 숨은 문서가 결과(record-result)를 보내오고,
// 이 PC 저장은 워커가 다운로드로, 서버 업로드는 숨은 문서가 직접 합니다.
// 오프스크린 문서가 이미 있으면 그대로 쓰고, 없으면 만듭니다. reasons:['USER_MEDIA'] 는 "카메라·화면 같은 미디어 스트림을 쓰는 문서"라고 크롬에 알리는 이유 코드이고,
// justification 은 그 필요성을 설명하는 문구입니다(크롬이 요구).
async function ensureOffscreen(){
 if(chrome.offscreen.hasDocument&&await chrome.offscreen.hasDocument())return;
 await chrome.offscreen.createDocument({url:'offscreen.html',reasons:['USER_MEDIA'],justification:'후원 순간의 방송 탭 화면을 영상으로 녹화합니다.'});
}
// 영상 녹화 결과 안내문을 저장소에 기록합니다(팝업이 읽어 보여 줌). at 은 기록 시각(ms).
async function setVideoReport(text,extra={}){await chrome.storage.local.set({videoReport:{text,at:Date.now(),...extra}});}
// 영상 녹화 시작: 연결된 탭이 여전히 보이는 같은 방송인지 확인(tabDecision) → tabCapture 로 탭 스트림 열쇠(streamId) 발급 → 오프스크린 문서 준비 →
// 녹화 시작 메시지 전송. seconds 기본값은 옵션의 영상 길이(초). 업로드는 옵션이 켜져 있고 토큰이 있을 때만 요청합니다.
async function startVideo(binding,event,options,{seconds=options.videoSeconds}={}){
 const tab=await chrome.tabs.get(binding.tabId),window=await chrome.windows.get(binding.windowId),reason=tabDecision(binding,tab,window);
 if(reason){await setVideoReport('영상 녹화를 건너뛰었습니다: '+reason);return {skipped:true};}
 const streamId=await chrome.tabCapture.getMediaStreamId({targetTabId:binding.tabId});
 await ensureOffscreen();
 // target:'offscreen' 은 이 메시지의 수신자를 숨은 문서로 지정합니다(같은 확장의 다른 리스너는 무시). 응답 {ok,extended,error}.
 const response=await chrome.runtime.sendMessage({target:'offscreen',type:'record-start',streamId,seconds,audio:options.videoAudio,event:{id:event.id,amount:event.amount,time:event.time,nickname:event.nickname},filename:videoFilename(event,binding.dj),local:options.local,upload:options.upload&&binding.token?{origin:ORIGIN,token:binding.token}:null});
 if(!response?.ok)throw Error(response?.error||'영상 녹화를 시작하지 못했습니다.');
 await setVideoReport(response.extended?'영상 녹화 시간을 늘렸습니다. (이어서 온 후원도 같은 영상에 담깁니다)':`영상 녹화 중 · 약 ${seconds}초`);
 return response;
}
// 숨은 문서가 보낸 녹화 결과: 이 PC 저장(다운로드)을 시작하고 서버 업로드 결과와 함께 팝업에 보여 줍니다.
async function finishVideo(result){
 if(!result.ok){await setVideoReport('영상 녹화 실패: '+(result.error||'알 수 없는 오류'));return {};}
 const parts=[`영상 ${result.seconds}초 · ${(result.bytes/1048576).toFixed(1)}MB`];
 if(result.local&&result.blobUrl){
  try{await chrome.downloads.download({url:result.blobUrl,filename:result.filename,saveAs:false,conflictAction:'uniquify'});parts.push('이 PC 저장 요청');}
  catch(error){parts.push('이 PC 저장 실패: '+error.message);}
 }
 if(result.uploaded&&!result.uploaded.skipped)parts.push(result.uploaded.ok?'서버에 보관했습니다':'서버 업로드 실패: '+result.uploaded.error);
 if(result.count>1)parts.push('후원 '+result.count+'건을 한 영상에 담음');
 await setVideoReport(parts.join(' · '),{ok:true});
 return {};
}
// 이번 캡처에 쓸 io 를 만듭니다: 공통 부품 + 옵션(local=이 PC 저장 여부, upload=서버 업로드 함수; 옵션이 꺼져 있거나 토큰이 없으면 없음).
const ioFor=(binding,options)=>({...io,local:options.local,upload:options.upload&&binding.token?uploadFrame:undefined});
// 다운로드가 끝나면(완료/중단) 팝업 안내문을 "PNG 저장 완료/실패"로 갱신합니다. 이미 다른 다운로드의 안내로 바뀌었다면 건드리지 않습니다.
async function settleDownload(id){try{const [download]=await chrome.downloads.search({id}),{report}=await read();if(report?.downloadId!==id)return;if(download?.state==='complete')await chrome.storage.local.set({report:{...report,text:'PNG 저장 완료: '+report.filename}});else if(download?.state==='interrupted')await chrome.storage.local.set({report:{...report,text:'PNG 저장 실패: '+(download.error||'다운로드 중단')}});}catch{}}
// 서버에서 새 후원 이벤트를 가져옵니다: GET /api/screen-capture/events?after=<이미 받은 커서>. 커서(cursor)는 "여기까지 받았다"는 표지라 같은 이벤트를 두 번 받지 않습니다.
// 8000ms(8초) 안에 응답이 없으면 중단. 401 이면 연결 만료로 보고 status 를 붙여 오류를 던집니다. 성공하면 JSON(events, cursor 등)을 반환합니다.
async function relay(binding){const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);try{const response=await fetch(ORIGIN+'/api/screen-capture/events?after='+binding.cursor,{headers:{Authorization:'Bearer '+binding.token},credentials:'omit',cache:'no-store',signal:controller.signal});if(!response.ok)throw Object.assign(Error(response.status===401?'연결이 만료·해제되었습니다. DJ 관리 화면에서 새 연결 정보를 발급해주세요.':'서버 응답 오류 '+response.status),{status:response.status});return await response.json();}finally{clearTimeout(timer);}}
// 이 함수는 워커가 아니라 "방송 탭 페이지 안"에서 실행됩니다(chrome.scripting.executeScript 로 주입). 그래서 바깥 변수를 쓰지 않고 window 를 씁니다.
// 1초(1000ms)마다 탭이 화면에 보일 때(document.hidden 이 아닐 때)만 워커에 'capture-tick' 메시지를 보내 "새 후원 확인"을 요청합니다(메시지 브릿지).
// 워커가 stop 을 돌려주거나 메시지 전송이 실패하면(확장 재시작 등) 반복을 멈춥니다. 중복 설치 방지 표식: window.__radiomateCaptureTicks.
function installTicks(){
 if(window.__radiomateCaptureTicks)return;window.__radiomateCaptureTicks=true;
 async function tick(){if(!window.__radiomateCaptureTicks)return;try{if(!document.hidden){const result=await chrome.runtime.sendMessage({type:'capture-tick'});if(result?.stop){window.__radiomateCaptureTicks=false;return;}}}catch{window.__radiomateCaptureTicks=false;return;}setTimeout(tick,1000);}void tick();
}
// 연결(attach): 팝업에 붙여넣은 연결 정보(config)를 검증하고, 현재 활성 방송 탭에 묶어(binding) 저장한 뒤 tick 반복을 심습니다.
// 연결 정보는 JSON 객체이며 token 은 43자 영숫자·'_'·'-'(base64url 형식), origin 은 이 확장의 고정 ORIGIN 과 같아야 합니다.
async function attach(config){
 manualTestEpoch++;
 // 연결 실패 원인을 구분해 알려 줍니다: 붙여넣은 내용이 잘못됐는지, 확장이 전용으로 쓰는 서버 주소와 연결 정보를 발급한 스튜디오 주소가 다른지.
 if(!config||typeof config!=='object'||typeof config.token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(config.token))throw Error('연결 정보가 올바르지 않습니다. 스튜디오의 「연결 정보 복사」로 복사한 글자 전체({ 로 시작해 } 로 끝남)를 그대로 붙여넣으세요.');
 if(config.origin!==ORIGIN)throw Error(`이 확장은 ${ORIGIN} 서버 전용입니다. 연결 정보를 발급한 스튜디오 주소(${String(config.origin||'알 수 없음').slice(0,80)})가 달라 연결할 수 없습니다. 위 주소의 스튜디오에서 연결 정보를 다시 발급해주세요.`);
 const [tab]=await chrome.tabs.query({active:true,currentWindow:true});if(!tab?.id||!liveUrl(tab.url))throw Error('먼저 PC 스푼 웹의 해당 DJ 방송 탭을 열어주세요.');
 // 처음 한 번 서버에 물어 DJ 이름·시작 커서·만료 시각을 받고, 연결 정보(binding)를 만듭니다. 이후에는 이 시점 이후의 후원만 감지합니다. instanceId 는 이번 연결을 구별하는 임의 id 입니다.
 const initial=await relay({token:config.token,cursor:0}),binding={instanceId:crypto.randomUUID(),origin:ORIGIN,token:config.token,tabId:tab.id,windowId:tab.windowId,spoonUrl:tab.url,dj:initial.dj,cursor:initial.cursor,expiresAt:initial.expiresAt};
 await chrome.storage.local.remove('uploadReport');
 await chrome.storage.local.set({binding,report:{text:'연결됨 · 이제부터 수신하는 후원을 감지합니다. 방송 탭을 보이는 상태로 유지하세요.'}});
 // 방송 탭에 1초 반복 도우미를 주입합니다. 실패하면 방금 저장한 연결을 되돌리고 오류를 올립니다.
 try{await chrome.scripting.executeScript({target:{tabId:tab.id},func:installTicks});}catch(error){await chrome.storage.local.remove('binding');throw error;}
 return {dj:binding.dj,url:binding.spoonUrl};
}
// 1초마다 방송 탭에서 오는 capture-tick 을 처리합니다: 연결된 그 탭이 보낸 신호인지 확인 → 서버에서 새 후원 수신 → 있으면 연속 캡처(+영상 녹화).
// 반환값 {stop:true} 는 "이 탭의 반복을 멈추라"는 뜻입니다(연결 해제·다른 연결로 교체·토큰 만료).
async function tick(sender){
 const {binding}=await read();if(!binding?.instanceId||sender.tab?.id!==binding.tabId)return {stop:true};if(busy)return {};
 busy=true;try{
  const data=await relay(binding);
  // active(): 수신 도중 사용자가 연결을 해제하거나 새로 연결했는지(instanceId 가 달라졌는지) 확인하는 함수. 달라졌다면 작업을 중단합니다.
  const active=async()=>(await read()).binding?.instanceId===binding.instanceId;
  if(!await active())return {stop:true};
  // Claim this batch before capturing so a worker restart cannot replay it.
  binding.cursor=Math.max(binding.cursor,data.cursor);await chrome.storage.local.set({binding});
  if(data.events.length){
   // 마지막 캡처로부터 550ms 가 지나지 않았다면 남은 시간만큼 기다립니다(크롬의 captureVisibleTab 호출 빈도 제한을 피하기 위함으로 보임).
   const wait=Math.max(0,550-(Date.now()-lastCapture));if(wait)await new Promise(resolve=>setTimeout(resolve,wait));
   const options=optionsOf((await read()).options);
   // 영상 녹화를 켰다면 사진 촬영을 기다리지 않고 바로 시작합니다. (오류는 팝업에만 표시)
   if(options.video)void startVideo(binding,data.events.at(-1),options).catch(error=>setVideoReport('영상 녹화를 시작하지 못했습니다: '+error.message));
   // 5장 연속 캡처 실행. 프레임이 끝날 때마다 onResult 가 불려, 업로드 결과를 집계하고 팝업에 보일 진행 안내문(report)을 저장하며 PNG 다운로드 완료 여부를 확인합니다.
   await captureMotion(data.events,binding,ioFor(binding,options),{active,onResult:async result=>{
    if(!await active())return;
    if(result.upload)trackUpload(result.upload);
    await chrome.storage.local.set({report:{kind:result.kind,reason:result.reason,frame:result.frame,downloadId:result.downloadId,filename:result.filename,triggerCount:result.triggerCount,text:result.reason||`후원 모션 연속 캡처 ${result.frame}/5 · ${result.downloadId!==undefined?'PNG 저장 요청':'캡처 완료'}${result.upload?' · 서버 업로드':''}${result.triggerCount>1?' · 동시 후원 '+result.triggerCount+'건':''}`,at:Date.now()}});
    if(result.downloadId!==undefined)await settleDownload(result.downloadId);
   }});
  }
  return {};
 // 오류 처리: 연결이 이미 바뀌었으면 조용히 멈춤 / 아니면 오류 문구를 팝업용으로 저장하고, 401(만료·해제)이면 연결 정보를 지우고 반복을 멈춥니다. finally 에서 busy 잠금을 반드시 풉니다.
 }catch(error){if((await read()).binding?.instanceId!==binding.instanceId)return {stop:true};await chrome.storage.local.set({report:{text:error.message,at:Date.now()}});if(error.status===401){await chrome.storage.local.remove('binding');return {stop:true};}return {};}finally{busy=false;}
}
// 메시지 브릿지(수신부): 방송 탭의 tick, 숨은 문서의 녹화 결과, 팝업의 명령을 한 곳에서 받아 처리합니다.
// 보안: 자기 확장이 보낸 것만 받고, 팝업·오프스크린 문서는 보낸 곳의 주소(sender.url)로 구별합니다. 팝업 전용 명령(state/options/connect/stop/test 등)은 팝업이 아니면 거부합니다.
// 응답은 {ok:true,...} 또는 {ok:false,error}. 비동기 응답이라 맨 끝에서 true 를 반환합니다.
chrome.runtime.onMessage.addListener((message,sender,respond)=>{
 if(sender.id!==chrome.runtime.id)return;
 const popup=sender.url===chrome.runtime.getURL('popup.html'),offscreen=sender.url===chrome.runtime.getURL('offscreen.html');
 (async()=>{
  if(message.type==='capture-tick')return tick(sender);
  if(message.type==='record-result'&&offscreen)return finishVideo(message);
  if(!popup)throw Error('허용되지 않은 요청입니다.');
  if(message.type==='state'){const {binding,report,options,uploadReport,videoReport}=await read();return {binding:binding?{dj:binding.dj,url:binding.spoonUrl,expiresAt:binding.expiresAt}:null,report,options:optionsOf(options),uploadReport:uploadReport||null,videoReport:videoReport||null};}
  // 저장 옵션 변경 검증: local/upload 는 true/false 여야 하고 둘 다 끄는 것은 불가. 영상 길이는 3~45 사이 정수(초)여야 합니다.
  if(message.type==='options'){
   if(typeof message.local!=='boolean'||typeof message.upload!=='boolean')throw Error('저장 방식 설정이 올바르지 않습니다.');if(!message.local&&!message.upload)throw Error('이 PC 저장과 서버 업로드 중 하나는 켜 두어야 합니다.');
   const video=message.video===undefined?false:message.video,videoAudio=message.videoAudio===undefined?true:message.videoAudio,videoSeconds=message.videoSeconds===undefined?15:message.videoSeconds;
   if(typeof video!=='boolean'||typeof videoAudio!=='boolean'||!Number.isInteger(videoSeconds)||videoSeconds<3||videoSeconds>45)throw Error('영상 녹화 설정이 올바르지 않습니다. (길이는 3~45초)');
   await chrome.storage.local.set({options:{local:message.local,upload:message.upload,video,videoSeconds,videoAudio}});return {};
  }
  if(message.type==='video-test'){
   // 영상 녹화가 이 PC·브라우저에서 되는지 후원 없이 5초만 녹화해 확인합니다. (연결되어 있으면 서버에도 올립니다)
   if(busy)throw Error('후원 화면 처리 중입니다. 잠시 후 다시 시도해주세요.');
   let {binding,options}=await read();options=optionsOf(options);
   if(!binding?.instanceId){
    const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
    if(!tab?.id||!liveUrl(tab.url))throw Error('PC 스푼 웹의 실제 방송 탭에서 확장 아이콘을 눌러 테스트해주세요.');
    binding={tabId:tab.id,windowId:tab.windowId,spoonUrl:tab.url,dj:'수동테스트'};
   }
   const started=await startVideo(binding,{id:'TEST-VIDEO-'+Date.now(),time:Date.now(),nickname:'녹화테스트',amount:0},options,{seconds:5});
   return {skipped:!!started.skipped};
  }
  // connect: 팝업에서 "이 탭이 맞다"는 확인(confirmed)을 받은 경우에만 연결합니다. stop: 연결 정보를 지워 자동 캡처를 중지합니다.
  if(message.type==='connect'){if(!message.confirmed)throw Error('대상 DJ 방송 탭인지 확인해주세요.');return attach(message.config);}
  if(message.type==='stop'){manualTestEpoch++;await chrome.storage.local.remove('binding');await chrome.storage.local.set({report:{text:'이 PC의 자동 캡처를 중지했습니다.'}});return {};}
  // test: 가짜 후원(금액 0)으로 5장 연속 캡처를 해 보는 수동 시험. 연결이 없으면 현재 방송 탭을 임시 대상으로 씁니다.
  // manualTestEpoch 번호가 바뀌면(연결/중지 등) 진행 중이던 시험은 active() 가 거짓이 되어 중단됩니다.
  if(message.type==='test'){
   if(busy)throw Error('후원 화면 처리 중입니다. 잠시 후 다시 시도해주세요.');busy=true;
   try{
    let {binding}=await read();const epoch=++manualTestEpoch,linked=!!binding?.instanceId;
    if(!linked){
     const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
     if(!tab?.id||!liveUrl(tab.url))throw Error('PC 스푼 웹의 실제 방송 탭에서 확장 아이콘을 눌러 테스트해주세요.');
     binding={tabId:tab.id,windowId:tab.windowId,spoonUrl:tab.url,dj:'수동테스트'};
    }
    const active=async()=>epoch===manualTestEpoch&&(linked?(await read()).binding?.instanceId===binding.instanceId:!(await read()).binding);
    const options=optionsOf((await read()).options);
    const results=await captureMotion([{id:'TEST-'+Date.now(),time:Date.now(),nickname:'캡처테스트',amount:0}],binding,ioFor(binding,options),{active,onResult:async result=>{
     if(!await active())return;
     if(result.upload)trackUpload(result.upload);
     await chrome.storage.local.set({report:{kind:result.kind,reason:result.reason,frame:result.frame,downloadId:result.downloadId,filename:result.filename,text:result.reason||('테스트 연속 캡처 '+result.frame+'/5 · '+(result.downloadId!==undefined?'PNG 저장 요청':'캡처 완료')+(result.upload?' · 서버 업로드':''))}});
     if(result.downloadId!==undefined)await settleDownload(result.downloadId);
    }});
    return {frames:results.filter(result=>['download-started','captured'].includes(result.kind)).length};
   }finally{busy=false;}
  }
  throw Error('요청을 확인해주세요.');
 })().then(result=>respond({ok:true,...result}),error=>respond({ok:false,error:error.message}));return true;
});
// 다운로드 상태가 바뀔 때(완료·오류) 현재 안내문의 downloadId 와 같으면 "PNG 저장 완료/실패"로 갱신합니다(settleDownload 와 같은 목적의 이벤트 방식 보완).
chrome.downloads.onChanged.addListener(async change=>{if(!change.state&&!change.error)return;const {report}=await read();if(report?.downloadId!==change.id)return;const state=change.state?.current;await chrome.storage.local.set({report:{...report,text:state==='complete'?'PNG 저장 완료: '+report.filename:change.error?'PNG 저장 실패: '+change.error.current:'PNG 다운로드 상태: '+state}});});
