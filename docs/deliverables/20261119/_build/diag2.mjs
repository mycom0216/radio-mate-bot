// Mermaid → PNG/SVG. 사용: node diagrams.mjs <OUT>
//
// [이 파일은 무엇인가요?]
// (위 한 줄 설명의 파일 이름은 diagrams.mjs 로 적혀 있지만, 이 파일은 diag2.mjs 입니다. README 순서에서 diagrams.mjs 와 짝으로 실행되는 "추가 그림 생성기"로 보이며, 실제 사용법은 `node diag2.mjs <OUT>` 입니다.)
// 하는 일: Mermaid(글로 도형 관계를 적으면 그림으로 그려 주는 도구) 코드 3개 — 브레인스토밍 마인드맵, 시스템 구성도, 서버 내부 구조도 — 를
// 헤드리스 Edge 로 렌더링해서 <OUT>/<폴더>/<이름>.png / .svg / mmd/<이름>.mmd(원본 코드)로 저장합니다.
// 주의: 그림을 그릴 때 브라우저가 인터넷에서 Mermaid 라이브러리(cdn.jsdelivr.net, 버전 11.4.1 고정)를 내려받으므로 인터넷 연결이 필요합니다. cdp.mjs 와 Edge 가 필요합니다.
import {Browser,sleep} from './cdp.mjs';import {writeFileSync,mkdirSync,copyFileSync,readdirSync} from 'node:fs';import {tmpdir} from 'node:os';import {join,resolve} from 'node:path';import {pathToFileURL} from 'node:url';
// OUT: 산출물 폴더(인자로 받음).
const OUT=resolve(process.argv[2]);
// page(code): Mermaid 코드를 담은 간단한 HTML 문서 문자열을 만듭니다. 코드의 & 와 < 는 HTML 특수문자라 먼저 바꿔 넣고(replace), 안의 <script type="module"> 이 CDN 에서 Mermaid 를 불러와
// 색·글꼴·간격 등을 설정(initialize)한 뒤 #m 요소를 그림으로 바꿉니다(run). 성공하면 window.__d='ok', 실패하면 'err 메시지'를 남겨 바깥(render)이 결과를 확인합니다. (아래 문자열 안은 HTML/JS 라 주석을 넣지 않았습니다)
const page=code=>`<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#fff;font-family:'Malgun Gothic',sans-serif}#w{display:inline-block;padding:20px}</style><div id="w"><pre class="mermaid" id="m">${code.replace(/&/g,'&amp;').replace(/</g,'&lt;')}</pre></div><script type="module">import mermaid from 'https://cdn.jsdelivr.net/npm/mermaid@11.4.1/dist/mermaid.esm.min.mjs';mermaid.initialize({startOnLoad:false,securityLevel:'loose',theme:'base',fontFamily:"'Malgun Gothic',sans-serif",themeVariables:{fontSize:'15px',primaryColor:'#FBE7F1',primaryBorderColor:'#C2417C',primaryTextColor:'#1F2937',lineColor:'#6B7280',secondaryColor:'#EAE4F8',tertiaryColor:'#FFF8FC'},flowchart:{htmlLabels:false,curve:'basis',nodeSpacing:30,rankSpacing:40,useMaxWidth:false},er:{useMaxWidth:false}});try{await mermaid.run({querySelector:'#m'});window.__d='ok'}catch(e){window.__d='err '+e.message}</script>`;
// 브라우저를 포트 9345 로 실행합니다(다른 스크립트와 동시에 돌려도 포트가 겹치지 않게 기본값 9333 과 다르게 지정한 것으로 보임).
const b=await Browser.launch({port:9345,width:1400,height:900});
// render(이름, Mermaid 코드, 저장 폴더): ① 임시 HTML 파일 생성 후 열기 ② window.__d 가 채워질 때까지 0.2초 x 최대 100번(약 20초) 대기, 'ok' 가 아니면 FAIL 출력 후 종료
// ③ 그림 영역(#w)의 크기를 재서 그 크기에 맞춰 창 크기를 조정하고(2배 해상도) PNG 로 캡처 ④ 그림의 SVG 코드도 파일로 저장(xmlns 속성 추가: 독립 SVG 파일로 열리게) ⑤ 원본 Mermaid 코드를 mmd 폴더에 저장.
async function render(name,code,dir){const html=join(tmpdir(),'mm-'+name+'.html');writeFileSync(html,page(code));await b.viewport(1400,900,{scale:2});await b.go(pathToFileURL(html).href,300);let s;for(let i=0;i<100;i++){s=await b.eval('window.__d||""');if(s)break;await sleep(200);}
 if(s!=='ok'){console.log('FAIL',name,s);return;}const box=await b.eval(`(()=>{const r=document.querySelector('#w').getBoundingClientRect();return {w:Math.ceil(r.width),h:Math.ceil(r.height)}})()`);await b.viewport(Math.max(box.w,400),Math.max(box.h,300),{scale:2});await sleep(250);
 const {data}=await b.send('Page.captureScreenshot',{format:'png',clip:{x:0,y:0,width:box.w,height:box.h,scale:1},captureBeyondViewport:true});mkdirSync(join(OUT,dir,'mmd'),{recursive:true});writeFileSync(join(OUT,dir,name+'.png'),Buffer.from(data,'base64'));
 const svg=await b.eval(`document.querySelector('#w svg').outerHTML`);writeFileSync(join(OUT,dir,name+'.svg'),'<?xml version="1.0" encoding="UTF-8"?>\n'+svg.replace(/<svg /,'<svg xmlns="http://www.w3.org/2000/svg" '));writeFileSync(join(OUT,dir,'mmd',name+'.mmd'),code);console.log('ok',name,box.w+'x'+box.h);}
// G: 그릴 그림 목록. 키 = "저장 폴더|파일 이름", 값 = Mermaid 코드(템플릿 리터럴 안이라 주석을 넣을 수 없고, 코드의 들여쓰기·줄바꿈이 그대로 의미를 가짐).
// 아래 순서대로: 마인드맵(mindmap: 가운데 주제에서 가지가 뻗음) / 시스템 구성도(flowchart LR: 왼쪽→오른쪽 흐름도) / 서버 내부 구조도(flowchart TB: 위→아래 흐름도). 점선 화살표(-.->)는 감시·간접 관계를 뜻합니다.
const G={
'요구분석_그림|브레인스토밍_마인드맵':`mindmap
  root((라디오메이트<br/>요구 발산))
    방송 운영
      신청곡 대기열
      게임·보상
      청취자 관리
    소통
      음성메시지
      AI 대화
      앱 채팅방
    생활 정보
      기상청 날씨
      미세먼지·특보
      맛집·카페
    운영 안정
      자동 복구
      백업·진단
      외부 API 한도
    확장
      Android 앱
      자동 날씨 안내
      자동 운영 프로필`,
'요구분석_그림|시스템_구성도':`flowchart LR
 DJ([DJ 웹앱·Android 앱]) --> S[라디오메이트 서버 Node.js + SQLite]
 L([청취자 스푼 채팅]) --> SP[Spoon 방송 API]
 SP <--> S
 S --> YT[YouTube 검색]
 S --> OA[OpenAI]
 S --> NV[네이버 지역 검색]
 S --> KMA[기상청 RSS·단기·중기·특보]
 S --> AK[에어코리아]
 S --> OM[Open-Meteo]
 S --> T[Cloudflare 터널] --> G[고정 공용 주소 중계] --> DJ
 M[작업 스케줄러 관리자] -.감시·복구.-> S`,
'포트폴리오_그림|시스템_구조도':`flowchart TB
 subgraph 클라이언트
 W[DJ 웹앱 PWA]
 A[Android WebView 앱]
 V[청취자 음성·채팅 페이지]
 end
 subgraph 서버[서버 PC Windows]
 H[HTTP·SSE 서버] --> E[게임·신청곡·보상 엔진]
 H --> LF[날씨·AI·검색 서비스]
 E --> DB[(SQLite WAL 13테이블)]
 LF --> DB
 O[outbox 송신 대기열] --> DB
 end
 W --> H
 A --> H
 V --> H
 H <--> SP[Spoon API]
 LF --> EXT[기상청·에어코리아·OpenAI·네이버·YouTube]
 O --> SP
 MG[관리자 --daemon] -.감시.-> H`};
// 목록의 그림을 하나씩 그립니다(키를 '|' 로 나눠 폴더·이름을 얻음). 오류가 나도 마지막에 브라우저는 반드시 닫습니다(finally).
try{for(const [k,c] of Object.entries(G)){const [d,n]=k.split('|');await render(n,c,d);}}finally{await b.close();}
