// [이 파일은 무엇인가요?]
// "화면 검수 스크립트"입니다. 서버를 임시 설정으로 띄우고 헤드리스 Microsoft Edge(화면 없이 도는 브라우저)를 원격 조종해,
// 관리 화면의 '설정' 페이지가 PC(1440px)와 모바일(390px) 너비에서 문제없이 그려지는지 자동으로 확인합니다.
// 확인 항목: 가로로 넘치는 부분 없음 / '전송 대기열' 문구 표시 / '아이템 일시정지(pauseItems)' 스위치 존재 / 깨진 이미지 없음 / 스위치를 눌러 저장하면 서버 설정에 반영됨.
// 결과: output/operations-review/ 폴더에 화면 캡처(settings-1440.png, settings-390.png)와 checks.json 을 쓰고, 한 가지라도 실패하면 오류를 던져 비정상 종료합니다.
// 실행: 프로젝트 루트에서 `node tools/review-operations.mjs` (윈도우의 Edge 설치 경로가 코드에 고정돼 있고, output/operations-review 폴더가 미리 있어야 파일이 써집니다). 개발·검수용이며 운영 서버와는 무관합니다.
// 용어: CDP(Chrome DevTools Protocol)는 브라우저를 코드로 조종·관찰하는 규약이고, 아래에서 WebSocket 으로 연결해 명령(JSON)을 주고받습니다.
import {createServer} from 'node:net';
import {spawn} from 'node:child_process';
import {mkdtempSync,writeFileSync,readFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
// dir: 이번 검수 전용 임시 폴더(서버 데이터와 브라우저 프로필이 여기에 생겨 운영 데이터와 섞이지 않음). sleep: 지정한 밀리초만큼 기다리는 도우미.
const dir=mkdtempSync(join(tmpdir(),'radio-ui-'));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
// 빈 포트 찾기: 포트 0 으로 잠깐 서버를 열면 운영체제가 비어 있는 번호를 주므로, 그 번호를 기억하고 닫습니다(닫은 뒤 곧바로 같은 번호를 쓰기 때문에 드물게 다른 프로그램이 가로챌 수 있음).
const reservation=createServer();await new Promise(r=>reservation.listen(0,'127.0.0.1',r));const reservedPort=reservation.address().port;await new Promise(r=>reservation.close(r));
// 검수용 서버 실행: 개발 모드, 이 PC 안(127.0.0.1)에서만 접속, 데이터는 임시 폴더, 스푼 연동 키는 비워서(연결 없이) 실행합니다. stdout/stderr 는 파이프로 받아 시작 주소를 읽는 데 씁니다.
const server=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:String(reservedPort),PUBLIC_URL:'http://127.0.0.1:'+reservedPort,HOST:'127.0.0.1',NODE_ENV:'development',DATA_DIR:join(dir,'data'),SPOON_CLIENT_ID:'',SPOON_CLIENT_SECRET:''},stdio:['ignore','pipe','pipe']});
// browser: 브라우저 프로세스, ws: 브라우저 조종용 WebSocket. 끝(finally)에서 반드시 정리하려고 바깥에 선언합니다.
let browser,ws;
try{
 // 서버가 "http://127.0.0.1:포트" 주소를 출력할 때까지 최대 10000ms(10초) 기다립니다. 출력에서 정규식으로 주소를 찾아 쓰고, 시간이 지나면 'server start timeout' 오류.
 const address=await new Promise((resolve,reject)=>{let text='';const timer=setTimeout(()=>reject(Error('server start timeout')),10000);server.stdout.on('data',c=>{text+=c;const m=text.match(/http:\/\/127\.0\.0\.1:\d+/);if(m){clearTimeout(timer);resolve(m[0]);}});});
 // 헤드리스 Edge 실행: --headless=new(화면 없음), --remote-debugging-port=0(조종용 포트를 운영체제가 정함), --user-data-dir(임시 프로필 폴더), --hide-scrollbars(스크롤바 숨김).
 const profile=join(dir,'edge');
 browser=spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',['--headless=new','--remote-debugging-port=0','--user-data-dir='+profile,'--hide-scrollbars','about:blank'],{stdio:'ignore'});
 // Edge 가 정한 조종 포트는 프로필 폴더의 DevToolsActivePort 파일 첫 줄에 적힙니다. 200ms 간격으로 최대 50번(약 10초) 파일이 생기길 기다린 뒤 읽습니다.
 const portFile=join(profile,'DevToolsActivePort');for(let i=0;i<50&&!existsSync(portFile);i++)await sleep(200);
 const port=readFileSync(portFile,'utf8').split('\n')[0];
 // 열려 있는 탭 목록(/json)에서 'page' 종류 탭을 찾아, 그 탭의 WebSocket 조종 주소로 연결합니다.
 const target=(await(await fetch(`http://127.0.0.1:${port}/json`)).json()).find(x=>x.type==='page');
 ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);
 // CDP 통신 틀: 명령마다 번호(id)를 붙여 보내고, 같은 id 의 응답이 오면 기다리던 Promise 를 해결합니다(pending 맵). 페이지에서 자바스크립트 예외(Runtime.exceptionThrown)가 나면 errors 에 모읍니다.
 let id=0;const pending=new Map(),errors=[];
 ws.onmessage=e=>{const msg=JSON.parse(e.data);if(msg.id){pending.get(msg.id)?.(msg.result);pending.delete(msg.id);}if(msg.method==='Runtime.exceptionThrown')errors.push(msg.params.exceptionDetails.text+': '+msg.params.exceptionDetails.exception?.description);};
 const send=(method,params={})=>new Promise(r=>{const n=++id;pending.set(n,r);ws.send(JSON.stringify({id:n,method,params}));});
 // ev: 브라우저 페이지 안에서 자바스크립트 식을 실행하고(Runtime.evaluate, Promise 는 기다림) 값을 돌려받습니다. 실행 중 예외가 나면 오류를 던집니다.
 const ev=async expression=>{const result=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.text);return result.result?.value;};
 // 페이지·런타임 이벤트를 켜고, 화면 크기를 1440x1000(PC)으로 에뮬레이션(흉내)한 뒤 서버 주소로 이동하고 1초 기다립니다.
 await send('Page.enable');await send('Runtime.enable');
 await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
 await send('Page.navigate',{url:address});await sleep(1000);
 // Use same-origin loopback for login and save actions.
 // 첫 화면의 연습(데모) 로그인 버튼을 누르고, 사이드 메뉴의 '설정' 페이지로 이동합니다(각 동작 뒤 화면이 바뀔 시간을 sleep 으로 줌).
 await ev("document.getElementById('demo-login').click()");await sleep(1000);
 await ev("document.querySelector('nav [data-page=settings]').click()");await sleep(700);
 // 너비 1440(PC)·390(모바일; 800 미만이면 mobile:true)에서 각각 검사합니다. 페이지 안에서 측정하는 값:
 //  overflow = 문서 전체 너비(scrollWidth)가 화면 너비(innerWidth)보다 큰가(가로 넘침) / operations = 본문에 '전송 대기열' 글자가 있나 /
 //  pauseSwitch = 일시정지 스위치 요소가 있나 / brokenImages = 로딩 실패했거나 너비 0 인 이미지의 주소 목록.
 const checks=[];
 for(const width of [1440,390]){
   await send('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width<800});await sleep(400);
   const state=await ev("({width:innerWidth,overflow:document.documentElement.scrollWidth>innerWidth,operations:document.body.innerText.includes('전송 대기열'),pauseSwitch:!!document.querySelector('[data-setting=pauseItems]'),brokenImages:[...document.images].filter(i=>!i.complete||i.naturalWidth===0).map(i=>i.src)})");
   checks.push(state);
   // 스크린샷 저장: 화면 밖 아래쪽까지(captureBeyondViewport) 길게 찍습니다. 높이는 PC 1800, 모바일 2800. base64 로 받은 PNG 를 파일로 씁니다(output/operations-review 폴더가 없으면 쓰기 오류).
   const image=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip:{x:0,y:0,width,height:width<800?2800:1800,scale:1}});
   writeFileSync(`output/operations-review/settings-${width}.png`,Buffer.from(image.data,'base64'));
 }
 // 동작 검사: 일시정지 스위치를 누르고 저장 버튼을 누른 뒤 0.6초 기다려, 서버의 /api/room 에서 pauseItems 설정 값을 다시 읽어 옵니다(저장이 실제로 반영됐는지 확인).
 const toggleResult=await ev("(async()=>{document.querySelector('[data-setting=pauseItems]').click();document.querySelector('[data-action=save]').click();await new Promise(r=>setTimeout(r,600));return (await(await fetch('/api/room')).json()).settings.pauseItems})()");
 checks.push({pauseSettingSaved:toggleResult});
 // 결과 저장·출력 후 판정: 예외 발생, 가로 넘침, 깨진 이미지, '전송 대기열' 문구 없음, 스위치 없음, 저장된 값이 거짓처럼 비어 있음 중 하나라도 있으면 실패로 오류를 던집니다.
 writeFileSync('output/operations-review/checks.json',JSON.stringify({checks,errors},null,2));console.log(JSON.stringify({checks,errors}));
 if(errors.length||checks.some(c=>c.overflow||c.brokenImages?.length||c.operations===false||c.pauseSwitch===false)||!toggleResult)throw Error('UI review failed');
// 성공하든 실패하든 마지막에 조종 연결을 닫고 브라우저와 검수용 서버 프로세스를 종료합니다.
}finally{ws?.close();browser?.kill();server.kill();}
