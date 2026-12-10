// 화면 캡처(공개 테스트 공간, 가상 데이터). 사용: node capture.mjs <서버주소=PUBLIC_URL> <출력폴더>
//
// [이 파일은 무엇인가요?]
// 제출용 문서·발표자료(docs/deliverables/20261119)에 넣을 "화면 캡처 이미지(PNG)"를 자동으로 찍는 스크립트입니다. cdp.mjs 의 Browser 클래스로 헤드리스 Edge 를 조종합니다.
// 순서: 공개 테스트 서버(LIVE)에 접속 → 연습(데모) 로그인 → 가상의 청취자·신청곡·게임 데이터를 채워(seed) → 관리 화면 15개를 PC(1440px)와 모바일(390px)로 각각 캡처
//       → 음성 접수 화면만은 이 PC 에 임시 서버(localhost:4399)를 따로 띄워 캡처. 끝나면 진행 기록(_capture-log.txt)을 저장합니다.
// 실행 순서상 위치: 이 폴더 README.md 의 "다시 만들기" 첫 단계(capture → diagrams/diag2 → docs/docs2/deck → verify).
// 인자: argv[2]=서버 주소(끝 슬래시 제거), argv[3]=출력 폴더, argv[4]=저장소 루트(생략하면 현재 폴더; 임시 서버 실행에 사용).
// 주의(부작용): 대상 서버에 연습 모드로 테스트 데이터를 만들고 설정을 바꿉니다(설정 이름 변경 등) — 운영 서버가 아니라 "공개 테스트 공간"에만 쓰세요. 출력 폴더에 파일을 씁니다.
import {Browser,sleep} from './cdp.mjs';import {spawn} from 'node:child_process';import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs';import {tmpdir} from 'node:os';import {join,resolve} from 'node:path';
// LIVE: 캡처 대상 서버 주소 / OUT: 이미지를 저장할 폴더(없으면 생성) / ROOT: 저장소 루트.
const LIVE=process.argv[2].replace(/\/$/,''),OUT=resolve(process.argv[3]),ROOT=resolve(process.argv[4]||'.');mkdirSync(OUT,{recursive:true});
// P: 이미지 파일 경로 만들기(이름 + .png). note: 콘솔에 출력하면서 같은 내용을 log 배열에도 모아 마지막에 파일로 저장합니다.
const P=n=>join(OUT,n+'.png');const log=[];const note=(...a)=>{console.log(...a);log.push(a.join(' '));};
// titles: 메뉴 페이지 id → 화면 위쪽에 표시되어야 하는 제목. 메뉴를 눌렀을 때 실제 제목이 이것과 다르면 '! 제목 불일치' 경고를 남깁니다(엉뚱한 화면을 찍는 실수 방지).
const titles={dashboard:'방송 대시보드',games:'게임 설정',shop:'아이템 상점',songs:'신청곡 관리',fans:'청취자 · 팬랭킹',notices:'공지 · 자동 안내',records:'기록 · 보상 관리',autoChat:'자동채팅',voice:'음성메시지 수신함',settings:'운영 · 백업',ai:'AI와 다정한 대화',chat:'방송 채팅방',lifestyle:'날씨 · 맛집 · 카페',test:'명령어 테스트',help:'명령어 안내'};
// nav: 왼쪽 메뉴(nav [data-page=...])를 눌러 해당 페이지로 이동하고 1.2초(1200ms) 기다린 뒤 제목을 확인합니다. b 는 cdp.mjs 의 Browser 객체입니다.
async function nav(b,page){await b.eval(`document.querySelector('nav [data-page="${page}"]').click()`);await sleep(1200);const t=await b.eval(`document.querySelector('#page-title').textContent.trim()`);if(t!==titles[page])note('! 제목 불일치',page,t);}
// login: 시작 화면을 열고 '연습 로그인(#demo-login)' 버튼을 눌러, 관리 화면(#shell)이 나타날 때까지(최대 15000ms) 기다립니다. 실패하면 오류.
async function login(b,base){await b.go(base+'/',1800);await b.waitFor('#demo-login');await sleep(500);await b.eval('document.querySelector("#demo-login").click()');if(!await b.waitFor('#shell:not([hidden])',15000))throw Error('로그인 실패');await sleep(1500);}
// H: 현재 페이지의 전체 세로 길이(스크롤 포함, 픽셀, 올림).
const H=b=>b.eval('Math.ceil(Math.max(document.documentElement.scrollHeight,document.body.scrollHeight))');
// shots: 화면을 두 장 저장합니다. ① <이름>.png = 페이지 전체가 보이도록 창 높이를 페이지 길이만큼(최대 4200px) 늘려 찍은 전체 화면
// ② crop 이 true 면 <이름>_본문.png = 일반 창 높이(PC 900 / 모바일 844)에서 재생 패널(#playback-panel)을 잠시 숨기고 맨 위부터 찍은 "본문만" 화면(문서·발표 자료에 사용).
// scale 은 화면 배율(모바일은 2 = 선명하게 2배 해상도), width 는 화면 너비(px). 끝나면 창 크기를 원래대로 돌리고 기록합니다.
async function shots(b,name,{mobile=false,scale=1,width=1440,crop=true}={}){const vh=mobile?844:900;await b.eval('window.scrollTo(0,0)');const h=await H(b);await b.viewport(width,Math.min(Math.max(h,vh),4200),{mobile,scale});await sleep(600);await b.shot(P(name));
 if(crop){await b.viewport(width,vh,{mobile,scale});await sleep(400);await b.eval(`(()=>{const p=document.querySelector('#playback-panel');if(p)p.style.display='none';window.scrollTo(0,0);})()`);await sleep(500);await b.shot(P(name+'_본문'));await b.eval(`(()=>{const p=document.querySelector('#playback-panel');if(p)p.style.display='';})()`);}
 await b.viewport(width,vh,{mobile,scale});note(name);}
// shotEl: CSS 선택자(sel)로 고른 요소 하나의 영역만 잘라 path 에 저장합니다(요소의 페이지상 위치·크기를 읽어 captureScreenshot 의 clip 으로 지정). 요소가 없으면 아무것도 하지 않습니다.
async function shotEl(b,sel,path){const h=await H(b);await b.viewport(1440,Math.min(Math.max(h,900),4200),{scale:1});await sleep(500);const r=await b.eval(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;const x=e.getBoundingClientRect();return {x:x.left+scrollX,y:x.top+scrollY,w:x.width,h:x.height};})()`);if(!r)return;const {data}=await b.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip:{x:r.x,y:r.y,width:r.w,height:r.h,scale:1}});writeFileSync(path,Buffer.from(data,'base64'));await b.viewport(1440,900,{scale:1});note(path.replace(/^.*[\\/]/,''));}
// seed: 캡처 화면이 비어 보이지 않도록 가상 데이터를 만듭니다. 브라우저 페이지 안에서 서버 API 를 직접 호출하며(문자열 안의 코드는 페이지에서 실행됨), 순서는:
//  ① 세션에서 CSRF 토큰을 받아 설정 저장 요청에 사용(게임 기능 켜기, 대기시간 1초, 방송 이름 지정) ② 가상 청취자 8명이 '!내정보 생성'·'!출석' ③ 일부가 '!낚시' ④ 신청곡 4곡 ⑤ 복권·퀴즈·DJ 채팅 전송
// say(): 테스트 API(/api/test)로 채팅 명령을 보내고 1.25초(1250ms) 기다림(서버의 명령 대기시간을 지키기 위함). 마지막에 만들어진 청취자 수를 기록합니다. (CSRF: 다른 사이트가 몰래 요청을 보내는 공격을 막는 토큰)
async function seed(b){const r=await b.eval(`(async()=>{const out=[];const s=await (await fetch('/api/session')).json();const csrf=s.csrf;const post=async(p,d)=>{const r=await fetch(p,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(d)});return {status:r.status,...(await r.json().catch(()=>({})))};};
 const room=await (await fetch('/api/room')).json();out.push(['settings',(await post('/api/settings',{settings:{...room.settings,fishing:true,odd:true,rps:true,dice:true,numberGuess:true,quiz:true,cooldown:1,responseGap:1},expectedRevision:room.settingsRevision||0,name:'달빛 라디오'})).status]);
 const wait=ms=>new Promise(r=>setTimeout(r,ms));const say=async(u,n,m,dj=false)=>{const x=await post('/api/test',{user:u,name:n,message:m,dj});await wait(1250);return (x.text||x.error||'').slice(0,30)};
 await say('dj','DJ','!게임 on',true);const fans=[['u1','별빛'],['u2','하늘'],['u3','달님'],['u4','솜사탕'],['u5','바다'],['u6','구름'],['u7','새벽'],['u8','민트']];
 for(const [i,n] of fans){await say(i,n,'!내정보 생성');await say(i,n,'!출석');}for(const [i,n] of fans.slice(0,6))await say(i,n,'!낚시');for(const [i,n] of fans.slice(0,3))await say(i,n,'!낚시');
 for(const [i,n,t] of [['u1','별빛','아이유 - 밤편지'],['u2','하늘','10CM - 그라데이션'],['u3','달님','악동뮤지션 - 오랜 날 오랜 밤'],['u4','솜사탕','볼빨간사춘기 - 나만 봄']])await say(i,n,'!신청곡 '+t);
 await say('u1','별빛','!복권 자동');await say('dj','DJ','!퀴즈',true);await post('/api/chat-send',{text:'안녕하세요! 오늘도 좋은 하루 보내세요.',name:'DJ',id:crypto.randomUUID()});out.push(['users',Object.keys((await (await fetch('/api/room')).json()).users).length]);return out;})()`);note('시드',JSON.stringify(r));}
// runCmds: '명령어 테스트' 화면의 폼(사용자 id·이름·메시지)을 채워 전송하는 동작을 명령 목록 [사용자id, 이름, 메시지] 순서대로 반복하고 매번 2.8초(2800ms) 기다립니다.
async function runCmds(b,cmds){for(const [u,n,m] of cmds){await b.eval(`(()=>{document.querySelector('#test-user').value=${JSON.stringify(u)};document.querySelector('#test-name').value=${JSON.stringify(n)};const f=document.querySelector('#test-form');f.elements.message.value=${JSON.stringify(m)};f.requestSubmit();})()`);await sleep(2800);}}
// weather: '날씨·맛집·카페' 화면에서 기간(period: current/thisWeek 등)을 고르고 조회 버튼을 눌러 결과 글이 20자 넘게 채워질 때까지(0.5초 x 최대 40번 = 약 20초) 기다립니다.
// talk 가 있으면 날씨 대화 질문을, places 가 있으면 지역 검색(맛집·카페)을 이어서 실행합니다.
async function weather(b,period,{talk,places}={}){await b.eval(`(()=>{const s=document.querySelector('#weather-period');s.value=${JSON.stringify(period)};document.querySelector('#weather-load').click();})()`);for(let i=0;i<40;i++){if(await b.eval(`document.querySelector('#weather-result')&&document.querySelector('#weather-result').textContent.trim().length>20`))break;await sleep(500);}
 if(talk){await b.eval(`(()=>{const f=document.querySelector('#talk-form');f.elements.question.value=${JSON.stringify(talk)};f.requestSubmit();})()`);await sleep(3000);}
 if(places){await b.eval(`(()=>{const f=document.querySelector('#places-form');f.elements.region.value=${JSON.stringify(places)};f.requestSubmit();})()`);await sleep(4500);}await sleep(500);}
// localServer: 이 PC 에서 server.mjs 를 임시 데이터 폴더로 실행합니다(필요한 최소 환경 변수만 전달; stdio 무시). 최대 15초(0.25초 x 60번) 동안 /api/session 이 응답할 때까지 기다리고, 안 되면 종료 후 오류.
// 음성 접수 화면은 공개 테스트 서버에서는 링크를 만들지 못해 이 임시 서버로 대신 캡처합니다(아래 본문 참고).
async function localServer(port){const dir=mkdtempSync(join(tmpdir(),'rm-cap-'));const c=spawn(process.execPath,['server.mjs'],{cwd:ROOT,env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,PORT:String(port),DATA_DIR:dir,PUBLIC_URL:'http://localhost:'+port},stdio:'ignore'});for(let i=0;i<60;i++){try{if((await fetch(`http://localhost:${port}/api/session`)).ok)return c;}catch{}await sleep(250);}c.kill();throw Error('local server');}
// cmds: '명령어 테스트' 화면에 입력할 날씨 관련 채팅 명령 9개(모두 청취자 u2 '하늘'이 보냄).
const cmds=[['u2','하늘','!날씨 서울'],['u2','하늘','!브리핑 서울'],['u2','하늘','!시간별 서울'],['u2','하늘','!우산 부산'],['u2','하늘','!옷차림 서울'],['u2','하늘','!미세먼지 서울'],['u2','하늘','!특보 전남'],['u2','하늘','!날씨 서울 부산 대구'],['u2','하늘','!어제 서울']];
// 본 실행: 브라우저를 띄우고(local 은 나중에 임시 서버를 담을 변수), try/finally 로 끝에 브라우저와 임시 서버를 반드시 정리합니다.
// 파일 이름 규칙: D## = 데스크톱(PC 1440px), M## = 모바일(390px), 숫자는 화면 번호입니다(문서·발표 자료가 이 이름으로 이미지를 찾음).
const b=await Browser.launch({width:1440,height:900});let local;
try{
 // 1단계: 로그인 전 시작 화면을 모바일 → PC 순으로 캡처.
 await b.viewport(390,844,{mobile:true,scale:2});await b.go(LIVE+'/',1800);await b.waitFor('#demo-login');await sleep(700);await shots(b,'M01_시작화면',{mobile:true,scale:2,width:390});
 await b.viewport(1440,900,{scale:1});await b.go(LIVE+'/',1800);await b.waitFor('#demo-login');await sleep(700);await shots(b,'D01_시작화면');
 // 2단계: 로그인 → 가상 데이터 채우기 → 다시 불러와 대시보드 캡처 → 메뉴 8개(게임·상점·신청곡·팬랭킹·공지·기록·자동채팅·음성)를 차례로 캡처.
 await login(b,LIVE);await seed(b);await b.go(LIVE+'/',1800);await b.waitFor('#shell:not([hidden])',15000);await sleep(1000);await shots(b,'D02_방송대시보드');
 for(const [p,n] of [['games','D03_게임설정'],['shop','D04_아이템상점'],['songs','D05_신청곡관리'],['fans','D06_청취자팬랭킹'],['notices','D07_공지자동안내'],['records','D08_기록보상관리'],['autoChat','D09_자동채팅'],['voice','D10_음성메시지']]){await nav(b,p);await shots(b,n);}
 // 3단계: 운영·백업(진단 새로고침 버튼을 눌러 3초 기다린 뒤), AI 대화(질문 전송), 방송 채팅방, 날씨·맛집·카페(현재/이번 주 두 장), 명령어 테스트, 명령어 안내 화면.
 await nav(b,'settings');await b.eval(`document.querySelector('[data-action=diagnostics-refresh]')?.click()`);await sleep(3000);await shots(b,'D11_운영백업');
 await nav(b,'ai');await b.eval(`(()=>{const f=document.querySelector('#ai-form');f.elements.question.value='오늘 방송 첫인사로 쓸 따뜻한 한 줄을 추천해 줘';f.requestSubmit();})()`);await sleep(3000);await shots(b,'D12_AI와대화');
 await nav(b,'chat');await sleep(2000);await shots(b,'D13_방송채팅방');
 await nav(b,'lifestyle');await weather(b,'current',{talk:'서울 날씨 어때?',places:'광주 동명동'});await shots(b,'D14_날씨맛집카페');await weather(b,'thisWeek');await shots(b,'D15_날씨주간표');
 // 명령어 테스트 화면: 위 cmds 를 실행한 뒤, 대화창(#chat)의 높이 제한·스크롤을 풀어(maxHeight none, overflow visible) 대화 전체가 한 번에 보이게 하고 그 카드에 임시 id(cap-test)를 붙입니다.
 // 전체 캡처 후, 재생 패널을 숨기고 그 카드만 잘라 D16_명령어테스트_본문.png 로 저장합니다(shotEl).
 await nav(b,'test');await runCmds(b,cmds);await b.eval(`(()=>{const c=document.querySelector('#chat');c.style.maxHeight='none';c.style.height='auto';c.style.overflow='visible';c.closest('.card,section').id='cap-test';})()`);await sleep(400);await shots(b,'D16_명령어테스트',{crop:false});
 await b.eval(`document.querySelector('#playback-panel').style.display='none'`);await shotEl(b,'#cap-test',P('D16_명령어테스트_본문'));await b.eval(`document.querySelector('#playback-panel').style.display=''`);
 await nav(b,'help');await shots(b,'D17_명령어안내');
 // 4단계: 로그인이 필요 없는 공개 화면들(청취자 화면, 안드로이드 설치 안내, 개인정보처리방침, 오프라인 화면).
 await b.go(LIVE+'/listener/',1800);await shots(b,'D19_청취자화면');await b.go(LIVE+'/android',1800);await shots(b,'D20_안드로이드설치안내');await b.go(LIVE+'/privacy',1800);await shots(b,'D21_개인정보처리방침',{crop:false});await b.go(LIVE+'/offline.html',1500);await shots(b,'D22_오프라인화면',{crop:false});
 // 5단계: 모바일(390px, 2배 해상도) 화면: 대시보드·신청곡·날씨·명령어 테스트(M02/M05/M14/M16). 이미 로그인된 상태가 유지되는 것을 전제로 합니다(세션 쿠키는 브라우저 프로필에 남음).
 await b.viewport(390,844,{mobile:true,scale:2});await b.go(LIVE+'/',1800);await b.waitFor('#shell:not([hidden])',15000);await sleep(1000);const M={mobile:true,scale:2,width:390};
 await shots(b,'M02_방송대시보드',M);await nav(b,'songs');await shots(b,'M05_신청곡관리',M);await nav(b,'lifestyle');await weather(b,'current',{talk:'서울 날씨 어때?'});await shots(b,'M14_날씨맛집카페',M);await nav(b,'test');await runCmds(b,[['u3','달님','!날씨 서울'],['u3','달님','!우산 서울']]);await shots(b,'M16_명령어테스트',M);
 // 6단계: 음성 접수 페이지. 임시 서버(4399번 포트)에 로그인해 '음성메시지' 메뉴에서 접수 링크를 켜고(data-voice-link=enable), 입력 칸에 나타난 링크 주소(vu)를 읽어,
 // 그 주소로 이동해 PC·모바일 화면을 캡처합니다. 링크가 안 나타나면(vu 가 빈 문자열) 이 두 장은 건너뜁니다.
 local=await localServer(4399);await b.viewport(1440,900,{scale:1});await login(b,'http://localhost:4399');await nav(b,'voice');await b.eval(`document.querySelector('[data-voice-link="enable"]')?.click()`);await sleep(1500);
 const vu=await b.eval(`document.querySelector('input[aria-label="음성 접수 링크"]')?.value||''`);
 if(vu){await b.go(vu,1800);await b.waitFor('#voice-form',8000);await shots(b,'D18_음성접수페이지',{crop:false});await b.viewport(390,844,{mobile:true,scale:2});await b.go(vu,1800);await b.waitFor('#voice-form',8000);await shots(b,'M18_음성접수페이지',{...M,crop:false});}
// 정리: 브라우저를 닫고 임시 서버가 있으면 종료합니다. 그 뒤 진행 기록을 _capture-log.txt 로 저장하고 '완료'를 출력합니다.
}finally{await b.close();if(local)try{local.kill();}catch{}}
writeFileSync(join(OUT,'_capture-log.txt'),log.join('\n'));console.log('완료');
