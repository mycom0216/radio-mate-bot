// 후원 순간 영상 녹화 전용 숨은 문서입니다. (MV3의 서비스 워커는 녹화를 직접 할 수 없어 이 문서가 대신합니다)
// 연결한 방송 탭의 화면(과 선택하면 소리)을 WebM으로 녹화하고, 이 PC 저장용 주소와 서버 업로드 결과를 확장의 워커에게 돌려줍니다.
// [용어] 오프스크린 문서(offscreen document): 화면에 보이지 않는 숨은 HTML 문서(offscreen.html)입니다. 서비스 워커는 DOM·MediaRecorder 같은
// 웹 API 를 쓸 수 없어서, 녹화처럼 "문서가 필요한 일"을 이 숨은 문서가 대신 맡습니다. 워커가 chrome.offscreen.createDocument 로 만들어 두고,
// 아래 맨 끝의 onMessage 리스너로 워커의 메시지(record-start)를 받아 녹화를 시작합니다(메시지 브릿지). 이 파일은 offscreen.html 이 불러와 실행합니다.
import {ORIGIN} from './policy.mjs';
// 녹화 형식 후보(우선순위 순): 브라우저가 지원하는 첫 번째를 씁니다. vp9/vp8 은 영상 코덱, opus 는 소리 코덱, WebM 은 파일 형식입니다.
const MIME_TYPES=['video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'];
// MAX_UPLOAD: 서버 업로드 최대 크기 50MB(50*1024*1024 바이트). MAX_TOTAL_MS: 한 영상의 최대 총 길이 60초(60000ms).
const MAX_UPLOAD=50*1024*1024,MAX_TOTAL_MS=60000;
// session: 지금 진행 중인 녹화 한 건(없으면 null). 동시에 하나만 녹화합니다.
let session=null;
// 지원되는 첫 형식을 고릅니다. 하나도 없으면 빈 문자열 → 브라우저 기본 형식을 쓰게 됩니다.
const pickMime=()=>MIME_TYPES.find(type=>MediaRecorder.isTypeSupported(type))||'';
// 종료 예약: 기존 타이머를 지우고, 종료 시각(endAt)까지 남은 시간 뒤에 녹화를 멈추도록 다시 겁니다(음수가 되지 않게 최소 0).
function schedule(current){
 clearTimeout(current.timer);
 current.timer=setTimeout(()=>{if(current.recorder.state!=='inactive')current.recorder.stop();},Math.max(0,current.endAt-Date.now()));
}
// 녹화 시작. 길이(seconds)는 숫자로 바꿔 3~45초로 제한하고, 숫자가 아니면 15초를 씁니다.
async function begin(message){
 const seconds=Math.max(3,Math.min(45,Number(message.seconds)||15));
 // 녹화 중에 다른 후원이 오면 새 녹화를 시작하지 않고 끝나는 시각만 늘립니다. (한 영상에 이어서 담김, 최대 60초)
 if(session){session.endAt=Math.min(session.startedAt+MAX_TOTAL_MS,Date.now()+seconds*1000);session.count++;schedule(session);return {extended:true};}
 // streamId: 워커가 chrome.tabCapture.getMediaStreamId 로 받아 넘긴 "탭 화면 스트림 열쇠"입니다. 이 열쇠로 해당 탭의 화면(과 소리)을 가져옵니다.
 // 영상은 최대 1280x720 픽셀, 초당 30프레임(maxFrameRate)으로 제한합니다. message.audio 가 거짓이면 소리는 가져오지 않습니다.
 const source={chromeMediaSource:'tab',chromeMediaSourceId:message.streamId};
 const stream=await navigator.mediaDevices.getUserMedia({audio:message.audio?{mandatory:source}:false,video:{mandatory:{...source,maxWidth:1280,maxHeight:720,maxFrameRate:30}}});
 // 탭 소리를 가져가면 그 탭이 조용해지므로, 같은 소리를 다시 스피커로 내보냅니다.
 let context=null;
 if(stream.getAudioTracks().length){context=new AudioContext();context.createMediaStreamSource(stream).connect(context.destination);}
 // 비트레이트(1초당 데이터량): 영상 1,500,000bps(약 1.5Mbps), 소리 64,000bps(64kbps). 파일 크기를 줄이기 위한 값입니다.
 const mimeType=pickMime(),recorder=new MediaRecorder(stream,{...(mimeType?{mimeType}:{}),videoBitsPerSecond:1500000,audioBitsPerSecond:64000});
 // current: 이번 녹화의 상태 묶음. chunks=녹화 조각 모음, startedAt/endAt=시작·예정 종료 시각(ms), count=한 영상에 담긴 후원 건수.
 const current={recorder,stream,context,chunks:[],startedAt:Date.now(),endAt:Date.now()+seconds*1000,count:1,timer:null,message};
 // 녹화 중 조각이 나올 때마다 모으고, 멈추거나 오류가 나면 finish 로 마무리합니다. start(1000) = 1000ms(1초)마다 조각을 하나씩 만듭니다.
 recorder.ondataavailable=event=>{if(event.data?.size)current.chunks.push(event.data);};
 recorder.onstop=()=>{void finish(current);};
 recorder.onerror=event=>{void finish(current,event?.error?.message||'녹화 중 오류가 났습니다.');};
 session=current;recorder.start(1000);schedule(current);
 return {};
}
// 서버 업로드(POST /api/screen-capture/video). 업로드 대상(target)이 없으면 건너뜀({skipped:true}), 50MB 초과면 보내지 않고 실패 반환.
// 후원 정보는 X-Capture-* 요청 헤더로 보내며, 닉네임은 한글·특수문자가 헤더에 안전하도록 encodeURIComponent 로 인코딩합니다.
// credentials:'omit' = 쿠키 미전송, cache:'no-store' = 캐시 금지, 180000ms(3분) 지나면 시간 초과. HTTP 상태별로 한국어 오류 문구를 돌려줍니다.
async function upload(blob,event,target){
 if(!target)return {skipped:true};
 if(blob.size>MAX_UPLOAD)return {ok:false,error:'영상이 50MB를 넘어 서버에 올리지 못했습니다.'};
 try{
  const response=await fetch(target.origin+'/api/screen-capture/video',{method:'POST',headers:{Authorization:'Bearer '+target.token,'Content-Type':'video/webm','X-Capture-Event':String(event.id),'X-Capture-Amount':String(event.amount),'X-Capture-Time':String(event.time),'X-Capture-Nick':encodeURIComponent(event.nickname||'')},body:blob,credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(180000)});
  if(response.ok)return {ok:true};
  return {ok:false,error:response.status===401?'연결이 만료·해제되어 서버에 올리지 못했습니다.':response.status===413?'영상이 서버 허용 크기를 넘었습니다.':response.status===429?'영상 업로드가 너무 많아 건너뜁니다.':response.status===503?'서버에 캡처 보관 폴더가 설정되어 있지 않습니다.':'서버 응답 오류 '+response.status};
 }catch(error){return {ok:false,error:error.name==='TimeoutError'?'서버 업로드 시간이 초과되었습니다.':'서버에 연결하지 못했습니다.'};}
}
// 녹화 마무리(정상 종료·오류 모두 여기로 옴): 상태 정리 → 화면/소리 트랙 중지 → 오디오 컨텍스트 닫기 → 조각을 하나의 WebM 파일(Blob)로 합치기 →
// 서버 업로드 → (이 PC 저장용) 임시 주소 만들기 → 결과를 워커에 메시지(record-result)로 보고. 어느 단계든 실패하면 실패 결과를 보고합니다.
async function finish(current,failure){
 if(session===current)session=null;
 clearTimeout(current.timer);
 // 캡처 스트림의 모든 트랙을 멈춰야 크롬의 "화면 녹화 중" 표시가 꺼지고 자원이 풀립니다.
 for(const track of current.stream.getTracks())track.stop();
 try{await current.context?.close();}catch{/* 이미 닫힘 */}
 // 실제 녹화 길이는 시작~지금을 초 단위로 반올림한 값입니다.
 const {message}=current,seconds=Math.round((Date.now()-current.startedAt)/1000);
 try{
  if(failure||!current.chunks.length)throw Error(failure||'녹화된 영상이 없습니다.');
  const blob=new Blob(current.chunks,{type:'video/webm'}),uploaded=await upload(blob,message.event,message.upload);
  // 이 PC 저장용 주소: 워커가 다운로드한 뒤에도 잠시 두었다가 5분 뒤 정리합니다.
  let blobUrl=null;if(message.local){blobUrl=URL.createObjectURL(blob);const revoke=setTimeout(()=>URL.revokeObjectURL(blobUrl),300000);revoke?.unref?.();} // unref: Node 시험에서 이 5분 타이머가 프로세스 종료를 막지 않게 함(브라우저에서는 영향 없음)
  // blobUrl 은 숨은 문서 안에서만 의미 있는 임시 주소이고 워커가 이것으로 다운로드합니다. bytes 는 파일 크기(바이트)입니다.
  await chrome.runtime.sendMessage({type:'record-result',ok:true,seconds,bytes:blob.size,count:current.count,blobUrl,filename:message.filename,local:!!message.local,uploaded});
 }catch(error){await chrome.runtime.sendMessage({type:'record-result',ok:false,error:error.message,seconds});}
}
// 워커가 보낸 메시지 수신: 자기 확장에서 왔고 target 이 'offscreen' 인 것만 처리합니다(워커가 보낸 record-result 는 target 이 없어 무시).
// 지원하는 요청은 record-start 하나뿐이며, 결과는 {ok:true,...} 또는 {ok:false,error} 로 응답합니다. 비동기 응답이라 true 를 반환합니다.
chrome.runtime.onMessage.addListener((message,sender,respond)=>{
 if(sender.id!==chrome.runtime.id||message?.target!=='offscreen')return;
 (async()=>{
  if(message.type==='record-start')return begin(message);
  throw Error('요청을 확인해주세요.');
 })().then(result=>respond({ok:true,...result}),error=>respond({ok:false,error:error.message}));
 return true;
});
