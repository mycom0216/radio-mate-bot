// [이 파일은 무엇인가요?]
// 후원 화면 캡처 확장(donation-capture)의 "규칙(정책)" 모듈입니다. 크롬 API를 직접 쓰지 않는 순수 함수 위주라서
// 서비스 워커(worker.mjs)가 가져다 쓰고, Node 에서 단독으로 시험(테스트)하기도 쉽습니다. 직접 실행하는 파일이 아니라 import 로 불려옵니다.
// 담긴 규칙: 캡처할 수 있는 방송 주소인지 / 연결한 탭이 아직 그대로인지 / 후원이 너무 오래됐는지 / 저장 파일 이름 / 연속 촬영 시점 정하기.
//
// ORIGIN: 이 확장이 통신하도록 고정된 라디오메이트 서버 주소. 확장은 이 주소로만 요청하고, 연결 정보의 origin 이 다르면 거부합니다(worker.mjs attach 참고).
export const ORIGIN='https://radiomate-mycom0216.gallanttamarind4.chatgpt.site';
// 스푼 방송 페이지 주소인지 검사해 맞으면 정규화된 주소(href)를, 아니면 null 을 돌려줍니다.
// 조건: https, 호스트가 (www.)spooncast.net, 경로가 /kr/live/<id> 또는 /jp/live/<id>(끝 슬래시 허용). 잘못된 주소 문자열은 예외 대신 null.
export function liveUrl(value){try{const url=new URL(value);return url.protocol==='https:'&&['www.spooncast.net','spooncast.net'].includes(url.hostname)&&/^\/(kr|jp)\/live\/[^/]+\/?$/.test(url.pathname)?url.href:null;}catch{return null;}}
// 연결한 방송 탭이 지금 그대로 보이는 상태인지 확인합니다. (사진·영상 공통) 아니면 건너뛰는 이유를 돌려줍니다.
// 건너뛰어야 하는 경우: 탭 주소가 방송 주소가 아님 / 연결한 탭·창 id 와 다름 / 연결 당시 주소와 달라짐 / 탭이 활성(맨 앞)이 아님 / 창이 최소화됨.
// (활성 탭이어야 하는 이유: captureVisibleTab 은 "지금 보이는 화면"만 찍기 때문입니다.)
export function tabDecision(binding,tab,window){
 return (!liveUrl(tab?.url)||tab.id!==binding.tabId||tab.windowId!==binding.windowId||tab.url!==binding.spoonUrl||!tab.active||window?.state==='minimized')?'다른 탭·다른 방송이거나 창이 최소화되어 캡처하지 않았습니다.':null;
}
// 사진 캡처 여부 판단: 탭 조건에 더해, 후원 시각(event.time, 밀리초 epoch)이 현재보다 10초(10000ms) 넘게 과거이거나
// 5초(5000ms) 넘게 미래이면(시계 오차 등) 건너뜁니다. 건너뛸 이유 문장을 반환하고, 캡처해도 되면 null 을 반환합니다.
export function captureDecision(event,binding,tab,window,now=Date.now()){
 const tabReason=tabDecision(binding,tab,window);if(tabReason)return tabReason;
 if(!Number.isFinite(event?.time)||now-event.time>10000||event.time-now>5000)return '후원 시점에서 10초 이상 지나 실제 순간 캡처를 건너뛰었습니다.';
 return null;
}
// 파일 이름에 쓸 수 없는 문자를 안전하게 바꿉니다: 유니코드 정규화(NFKC) 후 윈도우 금지 문자(< > : " / \ | ? * 와 제어문자)를 '_' 로,
// 끝의 마침표·공백을 제거하고, 글자 35개(한글 등은 1글자=1개로 셈)까지만 남기며, 비면 'listener' 를 씁니다.
const safe=value=>[...String(value).normalize('NFKC').replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').replace(/[. ]+$/g,'')].slice(0,35).join('')||'listener';
// 사진 저장 경로(다운로드 폴더 기준): RadioMate-Captures/날짜/시각_DJ_닉네임_수량spoon_이벤트id앞10자[_frameNN].png
// 날짜·시각은 UTC 시각에 9시간(9*3600000ms)을 더해 한국 시간(KST)으로 만든 뒤 ISO 문자열에서 잘라 씁니다. 시각의 ':' 는 파일 이름에 못 쓰므로 제거합니다.
// frame(1~5)이 정수면 _frame01 같은 꼬리표가 붙습니다.
export function captureFilename(event,dj){const stamp=new Date(event.time+9*3600000).toISOString(),frame=Number.isInteger(event.frame)?`_frame${String(event.frame).padStart(2,'0')}`:'';return `RadioMate-Captures/${stamp.slice(0,10)}/${stamp.slice(11,19).replaceAll(':','')}_${safe(dj)}_${safe(event.nickname)}_${event.amount}spoon_${safe(event.id).slice(0,10)}${frame}.png`;}
// 후원 순간 영상의 저장 파일 이름: RadioMate-Captures/날짜/시간_DJ_닉네임_수량spoon_이벤트_video.webm
export function videoFilename(event,dj){const stamp=new Date(event.time+9*3600000).toISOString();return `RadioMate-Captures/${stamp.slice(0,10)}/${stamp.slice(11,19).replaceAll(':','')}_${safe(dj)}_${safe(event.nickname)}_${event.amount}spoon_${safe(event.id).slice(0,10)}_video.webm`;}
// 후원 한 건(의 한 프레임)을 캡처합니다. io 는 "바깥 세상과의 연결 부품" 객체(탭 조회·화면 캡처·다운로드·업로드 함수)로,
// 크롬 API 를 직접 부르지 않고 주입받기 때문에 시험에서 가짜 부품으로 바꿔 끼울 수 있습니다.
// 반환: {kind:'skipped'|'captured'|'download-started', ...}. 흐름: 허용 확인 → 탭 상태 확인 → 화면 캡처 → 캡처 후 재확인 → 저장/업로드.
export async function captureEvent(event,binding,io,now=Date.now){
 if(io.allowed&&!await io.allowed())return {kind:'skipped',reason:'캡처 연결이 중지·변경되었습니다.'};
 // epoch: 탭이 이동·갱신·닫힘될 때마다 올라가는 번호표. 캡처 전후 값이 다르면 그 사이에 탭이 바뀐 것입니다.
 const epoch=io.epoch?.(binding);
 const tab=await io.tab(binding.tabId),window=await io.window(binding.windowId),reason=captureDecision(event,binding,tab,window,now());if(reason)return {kind:'skipped',reason};
 const image=await io.capture(binding.windowId);
 // Re-check after capture; never save a screenshot if navigation raced the request.
 const after=await io.tab(binding.tabId);if(captureDecision(event,binding,after,await io.window(binding.windowId),now())||io.epoch?.(binding)!==epoch||(io.allowed&&!await io.allowed()))return {kind:'skipped',reason:'캡처 도중 탭 상태나 연결이 바뀌어 이미지를 저장하지 않았습니다.'};
 // 캡처 결과는 'data:image/png;base64,...' 형태의 문자열(data URL)이어야 합니다. 아니면 오류.
 if(typeof image!=='string'||!image.startsWith('data:image/png;base64,'))throw Error('브라우저가 PNG 화면을 반환하지 않았습니다.');
 const filename=captureFilename(event,binding.dj);
 // 이 PC에 저장(io.local이 false가 아닐 때)하고, 서버 업로드(io.upload)가 있으면 기다리지 않고 시작합니다.
 // (업로드가 오래 걸려도 1초 간격 연속 촬영이 늦어지지 않도록, 업로드 결과는 result.upload(Promise)로 따로 돌려줍니다)
 let downloadId;if(io.local!==false)downloadId=await io.download({url:image,filename,saveAs:false,conflictAction:'uniquify'});
 const result=downloadId===undefined?{kind:'captured',filename}:{kind:'download-started',downloadId,filename};
 if(io.upload)result.upload=io.upload({image,event,binding,filename});
 return result;
}

// Capture several real frames: donation SSE can arrive before the web animation renders.
// The caller supplies all newly received events together so overlapping donations do
// not wait for an earlier donation's entire burst. Each screenshot is acquired once.
// (위 영어 설명 요약) 후원 알림 신호가 웹 애니메이션이 그려지기 전에 먼저 도착할 수 있어서, 한 번이 아니라 여러 장을 찍습니다.
// MOTION_OFFSETS: 첫 알림을 받은 시점 기준 0·1·2·3·4초(밀리초 단위 배열) 뒤에 각각 한 장씩, 총 5장. Object.freeze 는 배열을 못 바꾸게 잠급니다.
export const MOTION_OFFSETS=Object.freeze([0,1000,2000,3000,4000]);
// 연속 캡처 실행. now/sleep/active/onResult 는 시험에서 바꿔 끼울 수 있는 부품입니다(기본값: 실제 시계, setTimeout 대기, 항상 활성, 아무것도 안 함).
// onResult 는 프레임 하나가 끝날 때마다 호출되어 팝업에 진행 상황을 기록하게 합니다. 모든 프레임 결과 배열을 반환합니다.
export async function captureMotion(events,binding,io,{now=Date.now,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms)),active=async()=>true,onResult=async()=>{}}={}){
 const started=now(),epoch=io.epoch?.(binding),results=[];
 for(let index=0;index<MOTION_OFFSETS.length;index++){
  // 이번 프레임을 찍을 목표 시각까지 남은 시간만큼 기다립니다. 연결이 해제됐거나 탭이 바뀌었으면(epoch 변화) 연속 촬영을 중단합니다.
  const wait=started+MOTION_OFFSETS[index]-now();if(wait>0)await sleep(wait);
  if(!await active()||io.epoch?.(binding)!==epoch)break;
  // Avoid collapsing delayed frames into a rapid burst after a stalled browser.
  if(now()-started-MOTION_OFFSETS[index]>1000)continue;
  // 아직 유효한(10초 이내 과거 ~ 5초 이내 미래) 후원만 남깁니다. 하나도 없으면 "건너뜀" 결과를 기록하고 연속 촬영을 끝냅니다.
  const current=events.filter(event=>Number.isFinite(event.time)&&now()-event.time<=10000&&event.time-now()<=5000);
  if(!current.length){const result={kind:'skipped',reason:'후원 시점에서 10초 이상 지나 연속 캡처를 건너뛰었습니다.',frame:index+1};results.push(result);await onResult(result);break;}
  // One frame can contain several simultaneous donations. The filename names the
  // latest event; report records the number of triggers covered by that frame.
  let result;try{result=await captureEvent({...current.at(-1),frame:index+1},binding,{...io,allowed:active},now);}catch(error){result={kind:'failed',reason:error.message};}
  // frame 은 1부터 세는 프레임 번호, triggerCount 는 이 프레임이 대표하는 동시 후원 건수입니다.
  result={...result,frame:index+1,triggerCount:current.length};results.push(result);await onResult(result);
  // 캡처가 성공(저장 시작 또는 캡처 완료)이 아니면 남은 프레임도 시도하지 않고 멈춥니다.
  if(!['download-started','captured'].includes(result.kind))break;
 }
 return results;
}
