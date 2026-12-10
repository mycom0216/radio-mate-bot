// Minimal Chrome DevTools Protocol driver for headless Edge (no dependencies; uses Node's built-in WebSocket and fetch).
//
// [이 파일은 무엇인가요?]
// 직접 실행하는 파일이 아니라, capture.mjs·diagrams.mjs·diag2.mjs·verify.mjs 가 import 해서 쓰는 "브라우저 조종 도구" 모듈입니다. 헤드리스 Edge(화면 없는 브라우저)를 띄우고
// CDP(Chrome DevTools Protocol: 브라우저를 코드로 조종하는 규약)로 명령을 보냅니다. 외부 패키지 없이 Node 내장 WebSocket(실시간 양방향 통신)과 fetch 만 사용합니다.
// 주요 기능: launch(실행) / go(주소 이동) / eval(페이지에서 자바스크립트 실행) / waitFor(요소 나타날 때까지 대기) / viewport(화면 크기 흉내) / shot(PNG 캡처) / clickText / close.
// import {spawn} ...: 브라우저를 별도 프로세스로 실행하기 위함. EDGE: 윈도우에서 Edge 가 설치된 고정 경로(다른 경로에 설치돼 있으면 수정이 필요).
import {spawn} from 'node:child_process';import {mkdtempSync,writeFileSync,mkdirSync} from 'node:fs';import {tmpdir} from 'node:os';import {join,dirname} from 'node:path';
const EDGE='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
// sleep: 지정한 밀리초(ms, 1000ms = 1초)만큼 기다리는 Promise. 파일 맨 아래에서 export 해 다른 스크립트도 사용합니다.
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export class Browser{
 // 브라우저 실행: 임시 프로필 폴더(--user-data-dir: 사용자의 실제 프로필과 분리)로 Edge 를 --headless=new 로 띄우고, 원격 조종 포트(기본 9333)를 엽니다.
 // 그 포트의 /json/list 에서 'page' 탭이 보일 때까지 0.25초 x 최대 80번(약 20초) 기다렸다가 그 탭의 WebSocket 주소로 연결(attach)합니다. 안 뜨면 종료하고 오류.
 // 옵션 의미: --no-first-run/--no-default-browser-check(첫 실행 안내 없음), --disable-gpu, --hide-scrollbars, --force-color-profile=srgb(색 일관성), --window-size(창 크기).
 static async launch({port=9333,width=1440,height=900}={}){
  const dir=mkdtempSync(join(tmpdir(),'edge-cdp-'));
  const child=spawn(EDGE,['--headless=new','--remote-debugging-port='+port,'--user-data-dir='+dir,'--no-first-run','--no-default-browser-check','--disable-gpu','--hide-scrollbars','--force-color-profile=srgb','--window-size='+width+','+height,'about:blank'],{stdio:'ignore'});
  const browser=new Browser(child,port,dir);
  for(let i=0;i<80;i++){try{const list=await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();const page=list.find(t=>t.type==='page');if(page){await browser.attach(page.webSocketDebuggerUrl);return browser;}}catch{}await sleep(250);}
  child.kill();throw Error('Edge did not start');
 }
 // 상태: child=브라우저 프로세스, id=명령 번호 카운터, pending=응답 대기 중인 명령들(번호→resolve/reject), listeners=브라우저가 보내는 이벤트를 받는 함수 목록.
 constructor(child,port,dir){this.child=child;this.port=port;this.dir=dir;this.id=0;this.pending=new Map();this.listeners=[];}
 // WebSocket 연결. 수신 메시지(JSON)에 id 가 있고 대기 중인 명령이면 그 명령의 결과(또는 오류)로 Promise 를 끝내고, id 가 없는 것(이벤트)은 listeners 에 전달합니다.
 attach(url){return new Promise((resolve,reject)=>{this.ws=new WebSocket(url);this.ws.onopen=resolve;this.ws.onerror=reject;this.ws.onmessage=event=>{const msg=JSON.parse(event.data);if(msg.id&&this.pending.has(msg.id)){const {resolve,reject}=this.pending.get(msg.id);this.pending.delete(msg.id);msg.error?reject(Error(msg.error.message)):resolve(msg.result);}else for(const fn of this.listeners)fn(msg);};});}
 // CDP 명령 하나를 {id,method,params} JSON 으로 보내고, 같은 id 의 응답이 올 때까지 기다립니다(응답에 error 가 있으면 reject).
 send(method,params={}){const id=++this.id;return new Promise((resolve,reject)=>{this.pending.set(id,{resolve,reject});this.ws.send(JSON.stringify({id,method,params}));});}
 // 화면 크기 흉내(에뮬레이션): 너비·높이(px), scale=deviceScaleFactor(기기 픽셀 배율; 2 이면 2배 해상도), mobile=모바일 모드(그에 맞춰 터치 에뮬레이션도 켬/끔).
 async viewport(width,height,{mobile=false,scale=1}={}){await this.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:scale,mobile});await this.send('Emulation.setTouchEmulationEnabled',{enabled:mobile});}
 // 주소 이동: Page.loadEventFired(페이지 로드 완료 이벤트)를 기다리되 최대 15000ms(15초)만 기다린 뒤, 화면이 안정되도록 wait ms(기본 1200) 더 기다립니다.
 async go(url,wait=1200){await this.send('Page.enable');const loaded=new Promise(resolve=>{const fn=msg=>{if(msg.method==='Page.loadEventFired'){this.listeners=this.listeners.filter(x=>x!==fn);resolve();}};this.listeners.push(fn);setTimeout(resolve,15000);});await this.send('Page.navigate',{url});await loaded;await sleep(wait);}
 // 페이지 안에서 자바스크립트 식을 실행해 그 값을 돌려받습니다(awaitPromise: Promise 면 끝까지 기다림, returnByValue: 값을 복사해서 받음). 페이지에서 예외가 나면 그 설명으로 오류를 던집니다.
 async eval(expression){const result=await this.send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);return result.result.value;}
 // CSS 선택자에 맞는 요소가 나타날 때까지 0.15초(150ms)마다 확인합니다. timeout(기본 8000ms) 안에 나타나면 true, 아니면 false(오류를 던지지 않음).
 async waitFor(selector,timeout=8000){const end=Date.now()+timeout;while(Date.now()<end){if(await this.eval(`!!document.querySelector(${JSON.stringify(selector)})`))return true;await sleep(150);}return false;}
 // 보이는 요소의 텍스트(부분 일치)로 클릭합니다.
 async clickText(text,selector='button,a,summary,[role=tab],[role=button],label'){return this.eval(`(()=>{const el=[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.offsetParent!==null&&e.textContent.replace(/\\s+/g,' ').includes(${JSON.stringify(text)}));if(!el)return false;el.scrollIntoView({block:'center'});el.click();return true;})()`);}
 // 스크린샷을 PNG 로 저장하고(폴더가 없으면 생성) 경로를 돌려줍니다. full=true 면 화면 밖까지 페이지 전체(높이는 최대 6000px)를 찍고, 아니면 현재 보이는 부분만 찍습니다. 이미지는 base64 문자열로 받아 파일로 씁니다.
 async shot(path,{full=false}={}){mkdirSync(dirname(path),{recursive:true});let clip;if(full){const {contentSize}=await this.send('Page.getLayoutMetrics');clip={x:0,y:0,width:contentSize.width,height:Math.min(contentSize.height,6000),scale:1};}const {data}=await this.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:full,...(clip?{clip}:{})});writeFileSync(path,Buffer.from(data,'base64'));return path;}
 // 종료: 브라우저에 종료 명령을 보내고 WebSocket 을 닫은 뒤 프로세스도 종료합니다. 각 단계의 오류는 무시합니다(이미 닫혀 있을 수 있어서). 임시 프로필 폴더(dir)는 이 코드가 삭제하지 않습니다.
 async close(){try{await this.send('Browser.close');}catch{}try{this.ws.close();}catch{}this.child.kill();}
}
export {sleep};
