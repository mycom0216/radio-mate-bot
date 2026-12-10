// public/voice.js — 청취자용 음성메시지 접수 페이지(voice.html) 스크립트
// 청취자가 DJ 가 준 링크(/voice/<토큰>)에서 음성을 녹음하거나 파일로 골라 보냅니다. 팬 등록·로그인이 필요 없습니다.
// 서버 API: GET/POST /api/voice-public/<토큰> (접수 가능 확인 / 음성 업로드). 받은 메시지는 관리 화면 '음성메시지 수신함'(extra-ui.mjs)에 보입니다.
// 연결: studio-icons.mjs(장식)
// import: 다른 파일(ES 모듈)에서 함수를 가져옵니다. 이 파일은 voice.html 에서 type="module" 로 불러와야 import 를 쓸 수 있습니다.
import {decorateStudio} from './studio-icons.mjs';
// 페이지에 스튜디오 분위기의 장식 아이콘을 입힙니다(기능과는 무관).
decorateStudio();
// [준비] token: 주소 끝의 접수 토큰, endpoint: 접수 API, maxBytes: 최대 8MB.
// $ 는 document.getElementById 를 줄여 쓴 도우미 함수 이름일 뿐 특별한 문법이 아닙니다(jQuery 와는 무관).
// location.pathname 은 주소에서 도메인 뒤 경로(/voice/abc123)이고, split('/').at(-1) 은 '/' 로 쪼갠 뒤 마지막 조각(토큰)을 꺼냅니다.
// 8*1024*1024 = 8,388,608 바이트 = 8MB. 서버도 같은 제한을 두므로 브라우저에서 미리 걸러 불필요한 업로드를 막습니다.
const $=id=>document.getElementById(id),token=location.pathname.split('/').at(-1),endpoint=`/api/voice-public/${token}`,maxBytes=8*1024*1024;
// 상태 변수: clip(보낼 음성 Blob), requestId(중복 접수 방지용 id), recorder/stream(녹음 중 객체), recording/sending/sent(진행 단계).
// (Blob: 파일처럼 다루는 이진 데이터 덩어리. clipUrl: 미리듣기용 임시 주소. timer/stopTimer: 녹음 시간 표시용 setInterval / 60초 자동 정지용 setTimeout 번호.
//  recordAttempt: 녹음 시작 시도 번호 — 권한 대기 중 취소/페이지 이탈이 있었는지 알아보는 데 씁니다.)
let clip=null,clipUrl=null,requestId=null,recorder=null,stream=null,timer=null,stopTimer=null,sending=false,sent=false,recording=false,recordAttempt=0;
// 화면의 안내 문구 영역에 글자를 표시합니다. textContent 는 HTML 로 해석하지 않고 순수 글자로 넣어 안전합니다.
const status=text=>$('voice-status').textContent=text;
// 버튼들의 활성/비활성을 현재 단계에 맞게 바꿉니다.
function controls(){
  // 녹음 시작 버튼: 녹음 중·전송 중이거나, 브라우저가 마이크(getUserMedia)나 MediaRecorder 를 지원하지 않으면 누를 수 없게 합니다.
  $('record-start').disabled=recording||sending||!navigator.mediaDevices?.getUserMedia||!globalThis.MediaRecorder;
  // 정지 버튼은 녹음 중일 때만, 파일 선택은 녹음/전송 중이 아닐 때만 사용 가능합니다.
  $('record-stop').disabled=!recording;$('voice-file').disabled=recording||sending;
  // 전송 버튼: 보낼 음성(clip)이 있고, 아직 보내지 않았고, 녹음·전송 중이 아닐 때만 켭니다(이미 보낸 뒤 재전송 방지).
  $('voice-send').disabled=recording||sending||!clip||sent;
}
// 마이크 사용을 끝내고 타이머를 정리합니다.
// (트랙(track)을 stop() 해야 브라우저의 '마이크 사용 중' 표시가 꺼집니다. clearInterval/clearTimeout 은 예약한 타이머를 취소합니다.)
function stopTracks(){clearInterval(timer);clearTimeout(stopTimer);stream?.getTracks().forEach(track=>track.stop());stream=null;}
// 녹음하거나 고른 음성을 미리 듣게 하고 크기를 검사합니다(비었거나 8MB 초과면 거절).
function preview(blob,label){
  // 이전 미리듣기 주소는 revokeObjectURL 로 반납(메모리 누수 방지)하고, 상태를 초기화한 뒤 미리듣기 영역을 숨깁니다.
  if(clipUrl)URL.revokeObjectURL(clipUrl);clip=null;clipUrl=null;$('voice-preview').hidden=true;
  // 크기가 0 이거나 8MB 초과면 안내 후 종료합니다(clip 이 null 이므로 전송 버튼도 꺼진 채 유지).
  if(!blob.size||blob.size>maxBytes){status('음성이 비어 있거나 8MB를 초과했습니다.');controls();return;}
 // 새 음성을 보관하고, createObjectURL 로 <audio> 가 재생할 수 있는 임시 주소(blob:...)를 만듭니다.
 // requestId 는 음성마다 한 번 만드는 무작위 UUID 로, 서버가 같은 id 를 두 번 받으면 중복 접수로 보고 한 번만 저장하게 하는 열쇠입니다.
 clip=blob;clipUrl=URL.createObjectURL(blob);requestId=crypto.randomUUID();sent=false;
  // 미리듣기 플레이어를 보이고, '라벨 · 크기(MB, 소수 둘째 자리)' 를 표시합니다. 바이트 -> KB -> MB 로 1024 를 두 번 나눕니다.
  $('voice-audio').src=clipUrl;$('voice-preview').hidden=false;$('voice-file-info').textContent=`${label} · ${(blob.size/1024/1024).toFixed(2)} MB`;status('미리 듣고 확인한 뒤 전송해 주세요.');controls();
}
// 이벤트 핸들러(on~ 속성에 함수를 대입): 파일 선택 창에서 파일을 고르면(change) 첫 파일을 미리듣기로 보냅니다.
$('voice-file').onchange=()=>{const file=$('voice-file').files[0];if(file)preview(file,file.name);};
// 브라우저가 해석하지 못하는 오디오 형식이면 <audio> 에서 error 이벤트가 발생합니다. 이 경우 보낼 음성을 비워 전송을 막습니다.
$('voice-audio').onerror=()=>{clip=null;status('이 브라우저에서 재생할 수 없는 파일입니다. 다른 음성 파일을 선택해 주세요.');controls();};
// 녹음 시작: 마이크 권한 -> MediaRecorder(최대 60초, 1초 단위 저장). 지원 형식은 브라우저마다 달라 webm/mp4/ogg 순으로 고릅니다.
$('record-start').onclick=async()=>{
  // 중복 클릭 방지 후, 이번 시도 번호(attempt)를 기록합니다. async 함수라 아래 await 에서 사용자가 권한을 허용할 때까지 기다립니다.
  if(recording||sending)return;const attempt=++recordAttempt;recording=true;controls();status('마이크 권한을 확인하고 있습니다…');
  try{
    // getUserMedia: 마이크 접근 권한 요청(브라우저가 허용 팝업을 띄움). HTTPS(또는 localhost)에서만 동작합니다.
    // 기다리는 사이 취소/페이지 이탈로 attempt 가 바뀌었다면 방금 얻은 마이크를 바로 끄고 중단합니다.
    const granted=await navigator.mediaDevices.getUserMedia({audio:true});if(attempt!==recordAttempt){granted.getTracks().forEach(track=>track.stop());return;}stream=granted;
    // 브라우저가 지원하는 첫 번째 형식을 고릅니다(Chrome/Firefox=webm·ogg, Safari=mp4). 하나도 없으면 undefined 로 두어 브라우저 기본값을 씁니다.
    const mime=['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus'].find(type=>MediaRecorder.isTypeSupported(type));
    // chunks: 녹음 조각 모음, size: 누적 바이트, started: 시작 시각(ms, 경과 시간 계산용). activeRecorder: 나중에 recorder 가 바뀌어도 이번 녹음을 가리키도록 따로 잡아 둔 참조.
    recorder=new MediaRecorder(stream,mime?{mimeType:mime}:undefined);const activeRecorder=recorder;let failed=false;const chunks=[];let size=0;const started=Date.now();
    // 조각이 도착할 때마다(start(1000) 이라 약 1초마다) 모으고, 누적 크기가 8MB 를 넘으면 자동 정지합니다.
    recorder.ondataavailable=e=>{if(e.data.size){chunks.push(e.data);size+=e.data.size;if(size>maxBytes&&recorder.state==='recording')recorder.stop();}};
    // 녹음이 끝나면(정지 버튼·60초·8MB 초과): 마이크를 끄고 시간 표시를 지운 뒤, 오류가 없었다면 조각들을 하나의 Blob 으로 합쳐 미리듣기로 보냅니다.
    recorder.onstop=()=>{recording=false;stopTracks();$('record-time').textContent='';if(!failed)preview(new Blob(chunks,{type:activeRecorder.mimeType}),'녹음한 음성');controls();};
    // 녹음 도중 오류: failed 표시를 해 onstop 이 깨진 녹음을 미리듣기에 올리지 않게 합니다.
    recorder.onerror=()=>{failed=true;recording=false;stopTracks();status('녹음 중 오류가 발생했습니다. 파일 선택으로도 보낼 수 있습니다.');controls();};
    // start(1000): 1000ms(1초)마다 ondataavailable 이 호출되게 녹음을 시작합니다.
    recorder.start(1000);controls();status('녹음 중입니다. 최대 60초 후 자동으로 중지합니다.');
    // 250ms 마다 '경과 초 / 60초' 를 갱신(Math.floor 로 소수 버림, Math.min 으로 60 초과 표시 방지). 60000ms 뒤에는 자동 정지합니다.
    timer=setInterval(()=>$('record-time').textContent=`${Math.min(60,Math.floor((Date.now()-started)/1000))} / 60초`,250);
    stopTimer=setTimeout(()=>{if(recorder.state==='recording')recorder.stop();},60000);
  // 권한 거부(NotAllowedError)와 그 밖의 실패를 구분해 안내합니다. 이미 취소된 시도(attempt 불일치)면 조용히 끝냅니다.
  }catch(error){if(attempt!==recordAttempt)return;recording=false;stopTracks();status(error.name==='NotAllowedError'?'마이크 사용이 허용되지 않았습니다. 음성 파일을 선택해 보낼 수 있습니다.':'녹음을 시작하지 못했습니다. 마이크와 HTTPS 연결을 확인하거나 파일을 선택하세요.');controls();}
};
// 정지 버튼: 녹음 중이면 정상 정지(이후 onstop 이 처리). 아직 권한 대기 중이면 attempt 번호를 올려 대기 중인 시작 요청을 취소 처리합니다.
$('record-stop').onclick=()=>{if(recorder?.state==='recording'){recorder.stop();$('record-stop').disabled=true;}else{recordAttempt++;recording=false;status('녹음 요청을 취소했습니다. 파일 선택으로도 보낼 수 있습니다.');controls();}};
// 전송: 음성 원본을 POST 로 보냅니다. 실패 후 다시 눌러도 같은 requestId 라 중복 접수가 생기지 않습니다.
$('voice-form').onsubmit=async event=>{
  // preventDefault: 폼 제출 시 브라우저가 페이지를 새로 고치는 기본 동작을 막고, 아래 fetch 로 직접 보냅니다.
  event.preventDefault();if(!clip||sending||sent||recording)return;sending=true;controls();status('DJ 수신함으로 전송 중입니다…');
  try{
    // fetch: 서버에 HTTP 요청을 보내는 브라우저 기본 함수. body 에 음성 Blob 을 그대로 실어 POST 합니다.
    // 헤더의 닉네임·제목은 한글이 들어갈 수 있어 encodeURIComponent 로 인코딩합니다(HTTP 헤더는 ASCII 만 안전).
    // X-Voice-Request 는 중복 접수 방지용 id, AbortSignal.timeout(60000) 은 60초(60000ms) 안에 응답이 없으면 요청을 중단합니다.
    const form=event.currentTarget,res=await fetch(endpoint,{method:'POST',headers:{'Content-Type':clip.type||'application/octet-stream','X-Voice-Name':encodeURIComponent(form.elements.namedItem('nickname').value.trim()),'X-Voice-Title':encodeURIComponent(form.elements.namedItem('title').value.trim()),'X-Voice-Request':requestId},body:clip,signal:AbortSignal.timeout(60000)});
    // 응답을 JSON 으로 읽고, 실패 상태(res.ok 가 false)면 서버가 준 오류 문구로 예외를 던져 아래 catch 에서 보여 줍니다.
    const data=await res.json();if(!res.ok)throw Error(data.error||'전송하지 못했습니다.');sent=true;status('DJ 수신함에 도착했습니다! 스푼 앱 보이스카드함이 아닌 이 프로그램에서 DJ가 확인합니다.');
  }catch(error){status(`${error.message||'전송 중 오류가 발생했습니다.'} 다시 전송을 누르면 중복 접수를 확인합니다.`);}finally{sending=false;controls();}
};
// 페이지를 떠날 때(pagehide): 진행 중인 녹음을 멈추고 마이크·임시 주소를 정리합니다.
window.addEventListener('pagehide',()=>{recordAttempt++;if(recorder?.state==='recording')recorder.stop();stopTracks();if(clipUrl)URL.revokeObjectURL(clipUrl);});
// 접수 가능한지(DJ 이름·접수 열림 여부)를 서버에 확인해 안내 문구를 채웁니다.
async function checkIntake(){
 $('voice-retry').hidden=true;$('voice-intro').textContent='접수 상태를 확인하고 있습니다…';
try{
  // 12초(12000ms) 제한, cache:'no-store' 로 캐시를 쓰지 않아 항상 최신 접수 상태를 받습니다.
  // 응답이 JSON 이 아니면(프록시·오류 페이지 등) 연결 실패 안내 문구로 바꿔 던집니다.
  const res=await fetch(endpoint,{signal:AbortSignal.timeout(12000),cache:'no-store'});if(!res.headers.get('content-type')?.includes('application/json'))throw Error('접수 서버에 연결하지 못했습니다. Safari·Chrome에서 다시 열어주세요.');const data=await res.json();if(!res.ok)throw Error(data.error);
  // 성공: DJ 이름을 제목에 넣고 입력 폼을 보여 줍니다. 마이크를 못 쓰는 환경이면 파일 선택을 안내합니다.
  $('voice-heading').textContent=`${data.name}에게 음성 보내기`;$('voice-intro').textContent='팬 등록 없이 보낼 수 있는 별도 음성메시지 접수함입니다.';$('voice-form').hidden=false;controls();
  if(!navigator.mediaDevices?.getUserMedia||!globalThis.MediaRecorder)status('이 환경에서는 직접 녹음을 사용할 수 없습니다. 음성 파일을 선택해 보내세요.');
// 실패: 시간 초과(TimeoutError)와 그 밖의 오류를 나눠 안내하고 '다시 확인' 버튼을 보입니다.
}catch(error){$('voice-intro').textContent='접수 상태를 확인하지 못했습니다.';status(error.name==='TimeoutError'?'서버 응답이 지연됩니다. 다시 확인하거나 Safari·Chrome에서 열어주세요.':error.message||'접수 링크를 확인해 주세요.');$('voice-retry').hidden=false;}
}
// 다시 확인 버튼 연결 + 페이지가 열리자마자 한 번 확인. `void` 는 반환값(Promise)을 일부러 무시한다는 표시입니다.
$('voice-retry').onclick=()=>void checkIntake();void checkIntake();
