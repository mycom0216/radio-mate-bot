// [이 파일은 무엇인가요?]
// "빌드 스크립트"(결과물을 자동으로 만들어 내는 스크립트)입니다. 프로젝트 소개용 포트폴리오를 두 가지 형태로 만듭니다:
//   (1) 편집 가능한 PowerPoint 파일  docs/RadioMate-portfolio-2026-11-17-v<번호>.pptx
//   (2) 같은 내용을 담은 인쇄·PDF 변환용 HTML  docs/05-포트폴리오.html  (그리고 docs/manifest.json 의 쪽수 갱신)
// 슬라이드 내용은 아래 data 배열 한 곳에 있고, pptx 와 HTML 이 같은 data 를 써서 내용이 어긋나지 않습니다.
// 실행 방법: 프로젝트 루트 폴더에서 `node tools/build-portfolio.mjs` — 단, 환경변수 3개가 필요합니다(없으면 오류로 종료).
//   RUNTIME_NODE_MODULES : sharp(이미지 변환)·@oai/artifact-tool(pptx 생성) 라이브러리가 설치된 node_modules 폴더
//   PRESENTATIONS_SKILL_DIR : 결과 pptx 의 무결성·레이아웃을 검사하는 도구들이 들어 있는 폴더
//   RUNTIME_PYTHON : 위 검사 도구를 돌릴 파이썬 실행 파일 경로(검사 호출에 전달됨)
// 주의(부작용): output/.portfolio-build, docs/ 아래에 파일을 만들거나 덮어씁니다. 같은 이름의 pptx 가 있으면 덮어쓰지 않고 v 번호를 올려 새로 만듭니다.
import {readFileSync} from 'node:fs';
import fs from 'node:fs/promises';import path from 'node:path';import {pathToFileURL} from 'node:url';import {createRequire} from 'node:module';
// root: 현재 작업 폴더(= 프로젝트 루트여야 상대경로가 맞음). 필수 환경변수가 없으면 즉시 중단합니다.
const root=process.cwd(),runtime=process.env.RUNTIME_NODE_MODULES;if(!runtime)throw Error('RUNTIME_NODE_MODULES is required');
// ESM(import 방식)에서 CommonJS 의 require 를 쓰기 위해 createRequire 로 만들고, 기준을 RUNTIME_NODE_MODULES 폴더로 잡아 그곳의 라이브러리를 불러옵니다.
const require=createRequire(path.join(runtime,'package.json'));const sharp=require('sharp');
// @oai/artifact-tool 은 파일 경로(file:// URL)로 바꿔 동적 import 합니다(최상위 await 사용: ESM 에서 모듈 맨 위에서 await 가능).
const {Presentation,PresentationFile}=await import(pathToFileURL(require.resolve('@oai/artifact-tool')).href);
const skill=process.env.PRESENTATIONS_SKILL_DIR;if(!skill)throw Error('PRESENTATIONS_SKILL_DIR is required');
// build: 중간 산출물 폴더(output/.portfolio-build)를 만들고(recursive: 이미 있어도 오류 없음), docs 폴더도 보장합니다.
const build=path.join(root,'output/.portfolio-build');await fs.mkdir(build,{recursive:true});await fs.mkdir(path.join(root,'docs'),{recursive:true});
// 표지에 넣을 라디오 캐릭터 그림: webp 를 sharp 로 png 로 변환해 중간 폴더에 저장(pptx 에 넣을 이미지는 png 로 지정했기 때문).
const image=path.join(build,'radio.png');await sharp('public/radio-bloom.webp').png().toFile(image);
// data: 슬라이드 한 장당 항목 하나(현재 12개). 각 항목 = title(제목, \n 은 줄바꿈) / subtitle(소제목) / type(cover·screens·architecture·verification 이면 전용 배치, 없으면 일반 목록형) /
// body(본문 줄들) / source(근거 출처: 발표자 노트와 HTML 하단 "근거:" 줄에 쓰임). 본문 숫자·날짜는 작성 시점의 값이며 이 코드가 자동 계산하지 않습니다.
const data=[
 {title:'마음이 머무는\n작은 라디오방',subtitle:'Spoon Studio · Radio Mate',type:'cover',body:['스푼 방송의 신청곡·게임·음성 접수를 관리하는 도구','저장소 이력 기준 2026.11.16–11.17 · 최신 갱신 2026.11.17','AI 보조 구현·검증 자료 | 개인 기여 범위는 본인 확인 필요'],source:'Git log 53639cc~68914d3; README.md; public/bloom.css'},
 {title:'방송 운영의 반복 작업을 한곳에',subtitle:'사용자 흐름과 구현 범위',body:['DJ: 설정·신청곡·보상·음성 수신함을 한 화면에서 관리','청취자: 출석·게임·신청곡으로 참여하고 음성 메시지를 접수','문제: 중복 지급과 전송 실패를 같은 문제로 다루면 잔액이 틀어질 수 있음','판단: 보상 정산과 메시지 전달을 분리하되 DB에는 함께 기록'],source:'core.mjs:Engine.handle; server.mjs; voice.mjs'},
 {title:'부드러운 화면, 명확한 조작',subtitle:'새 디자인 · 실제 실행 화면',type:'screens',body:['딸기우유·라벤더·크림·민트 컬러','라디오 미니미, 리본, 체크·레이스 배경','390·1024·1440px 화면 확인 · 가로 넘침 0'],source:'tools/check-bloom.cjs; output/bloom-ui-checks.json; docs/assets/'},
 {title:'공식 API와 방송별 데이터 격리',subtitle:'구성 · 연결 · 저장',type:'architecture',body:['브라우저 관리 화면 → Node.js HTTP API → SQLite','스푼 OAuth 동의 → 암호화 토큰 → SSE 이벤트 수신','방송 ID별 설정·청취자·이벤트·음성을 분리','한국·일본 지역에 맞춰 로그인 주소와 API 서버를 함께 선택'],source:'server.mjs; spoon.mjs:spoonRegion; core.mjs:Store'},
 {title:'보상은 한 번만 정산',subtitle:'핵심 설계 01 · 중복·경합 보호',body:['이벤트 ID를 확인하고 SQLite 트랜잭션 안에서 명령을 처리','보상·잔액·도감·기록과 결과 메시지를 함께 커밋','오버플로와 규칙 위반은 SAVEPOINT로 되돌림','복권 변경 버전으로 비동기 추첨 중 초기화·재지급 경합 차단'],source:'core.mjs:Engine.handle/handleAsync; test/review-regressions.test.mjs; test/lottery-batch.test.mjs'},
 {title:'전송 실패가 보상 재지급으로 이어지지 않도록',subtitle:'핵심 설계 02 · 영속 전송 대기열',body:['결과만 대기열에 보관하고 보상 명령 자체는 재실행하지 않음','429 전송 제한은 최대 5회 재시도 · 10분 지난 메시지는 만료','통신 오류·5xx·전송 중 재시작은 전송 확인 필요로 분리','운영자가 중복 가능성을 확인한 뒤 수동 재전송 또는 취소'],source:'outbox.mjs; spoon.mjs:sendDetailed; public/operations-ui.mjs; test/operations.test.mjs'},
 {title:'DB와 음성을 함께 복구',subtitle:'핵심 설계 03 · 암호화 전체 백업',body:['6시간마다 전체 백업 · 최근 7개 날짜 사본 보관','DB 스냅샷과 등록된 음성을 AES-256-GCM으로 암호화','키·DB 무결성·음성 파일 크기를 검증하고 새 폴더로만 복원','백업 실패 시 이전 사본 보존 · TOKEN_KEY는 별도 보관'],source:'backup.mjs; server.mjs:runMaintenance; test/backup-runtime.test.mjs'},
 {title:'운영자에게 데이터 관리 권한 제공',subtitle:'개인정보 · 보관 · 삭제',body:['내 방송 데이터 내려받기: 프로필·설정·최근 기록·음성','청취자 삭제와 방송 계정 삭제, 스푼 연결·토큰 폐기','음성 보관 기간 설정과 개인정보 안내 페이지 제공','이전 백업의 삭제 유예와 복원 후 삭제 요청 재적용을 안내'],source:'privacy.mjs; public/privacy.html; server.mjs:/api/export /api/account-delete'},
 {title:'작지만 실제 운영에 필요한 편의 기능',subtitle:'참여 기능 · 시간 · 읽기 흐름',body:['도감·팬랭킹·신청곡·킵: 200자 이내 한 페이지씩 조회','아이템 시간 일시정지: 게임 OFF·조용 모드·방송 미연결 대응','한글·이모지 청크 경계 보존, 큰 요청 413, 잘못된 JSON 400','설정 revision 검사로 다른 탭의 오래된 저장을 거부'],source:'pagination.mjs; core.mjs:syncBuffs; http-utils.mjs; test/http-utils.test.mjs'},
 {title:'검증한 범위를 증거로 구분',subtitle:'테스트와 실제 실행 결과',type:'verification',body:['101개 자동 테스트 통과: 보상·격리·전송·백업·권한·HTTP','GitHub Actions: Windows/Linux 테스트와 Docker 빌드·운영 모드 기동','실제 Edge: PC·모바일 화면, 설정 저장, 이미지·가로 넘침 확인','공용 임시 HTTPS: /health 응답 및 자동 암호화 백업 생성 확인'],source:'deploy/additional-tests.log; tools/check-bloom.cjs; GitHub Actions runs 44025884030; /health'},
 {title:'배포 구성과 실제 서비스 검증은 구분',subtitle:'남은 외부 의존성과 제한',body:['Caddy 자동 HTTPS와 Cloudflare 고정 터널 구성을 제공','고정 주소 운영에는 도메인·계정·터널 토큰 설정이 필요','실제 DJ OAuth·토큰 갱신·방송 채팅 송수신·마이크는 미검증','공식 API에 없는 채팅 강퇴·삭제와 월간 DJ 순위는 수동 처리'],source:'deploy/README.md; deploy/compose.https.yaml; deploy/compose.tunnel.yaml; https://developers.spooncast.net/docs/en/api-reference/endpoints'},
 {title:'면접에서 설명할 수 있는 작업으로 정리',subtitle:'기여 범위 · 근거 · 다음 검증',body:['작업 방식: AI 보조 설계·구현·문서화·자동 검증','개인 직접 기여로 제출할 항목은 본인의 코드 검토·수행 기록으로 확정','설명 포인트: 정산 트랜잭션, 불확실한 전달, 안전한 복원','다음 단계: 실제 DJ 동의로 지역별 연동과 실패 복구 검증'],source:'Git history; README.md; test/; contribution boundary based on conversation'}
];
// 프레젠테이션 만들기: 슬라이드 크기 1280x720(슬라이드 좌표 단위, 가로:세로 16:9). 기본 글꼴 맑은 고딕(Malgun Gothic, 윈도우 한글 글꼴).
const p=Presentation.create({slideSize:{width:1280,height:720}});p.theme.defaultFont='Malgun Gothic';
// 색상표(16진수 색 코드): bg 배경, ink 본문 글자, rose 강조, muted 보조 글자, line 구분선, pink/lav/mint 왼쪽 띠 장식색(슬라이드 번호에 따라 돌아가며 사용).
const colors={bg:'#FFFAFC',ink:'#633C53',rose:'#A03F6E',muted:'#856A7A',line:'#E9CADB',pink:'#F8DEEA',lav:'#ECE4F7',mint:'#E6F2EA'};
// 그리기 도우미 3개. 좌표 (x,y)는 슬라이드 왼쪽 위 기준, w/h 는 너비/높이(슬라이드 단위).
// rect: 도형(기본 사각형) 추가. line 이 'none' 이면 테두리 없음(두께 0), 아니면 두께 1.
function rect(sl,x,y,w,h,fill,line='none',geo='rect'){return sl.shapes.add({geometry:geo,position:{left:x,top:y,width:w,height:h},fill,line:{fill:line,width:line==='none'?0:1}});}
// text: 채우기 없는 도형에 글자를 넣은 글상자. size=글자 크기, wrap:'square'=상자 너비에서 줄바꿈, autoFit:'none'=글자 크기 자동 축소 안 함(그래서 길이는 직접 맞춰야 함), insets:0=안쪽 여백 없음.
function text(sl,value,x,y,w,h,size=25,bold=false,color=colors.ink){const sh=rect(sl,x,y,w,h,'none');sh.text=value;sh.text.style={fontSize:size,bold,typeface:'Malgun Gothic',color,wrap:'square',autoFit:'none',insets:0,verticalAlignment:'top'};return sh;}
// img: png 파일을 읽어 슬라이드에 넣습니다(fit:'contain' = 비율 유지하며 영역 안에 맞춤, alt = 대체 텍스트로 파일 이름 사용).
function img(sl,file,x,y,w,h){sl.images.add({blob:new Uint8Array(readFileSync(file)),contentType:'image/png',position:{left:x,top:y,width:w,height:h},fit:'contain',alt:path.basename(file)});}
// 슬라이드를 한 장씩 만듭니다. 모든 장 공통: 왼쪽 세로 띠(3색 순환), 아래 구분선, 하단 왼쪽 "RADIO MATE · 날짜", 하단 오른쪽 "NN / 전체", 발표자 노트(근거 출처 + 증거 수준 안내).
for(let i=0;i<data.length;i++){
 const d=data[i],sl=p.slides.add();sl.background.fill=colors.bg;
 rect(sl,0,0,12,720,[colors.pink,colors.lav,colors.mint][i%3]);rect(sl,64,670,1152,1,colors.line);text(sl,'RADIO MATE · 2026.11.17',64,684,850,20,13,false,colors.muted);text(sl,String(i+1).padStart(2,'0')+' / '+data.length,1130,684,100,20,13,false,colors.muted);
 sl.speakerNotes.text='근거: '+d.source+'\n구현·자동 테스트·브라우저 실행·실방송 검증은 서로 다른 증거 수준입니다. 테스트 수는 2026.11.17 로컬 101개 통과 기준입니다.';
 // type 별 전용 배치: cover(표지: 큰 제목+그림) / screens(실행 화면 캡처 2장) / architecture(상자 3개와 화살표) / verification(큰 숫자 101) / 그 외(번호 붙은 목록).
 // 전용 배치를 마치면 continue 로 다음 슬라이드로 넘어갑니다. 아래 위치·크기 숫자는 사람이 화면을 보며 맞춘 고정값입니다.
 if(d.type==='cover'){
 text(sl,'SPOON STUDIO / PROJECT PORTFOLIO',64,66,720,30,18,true,colors.rose);text(sl,d.title,64,155,680,190,62,true);text(sl,d.subtitle,66,365,650,45,29,true,colors.rose);text(sl,d.body[0],66,426,650,74,24);text(sl,d.body[1],66,550,650,33,18,false,colors.muted);text(sl,d.body[2],66,596,650,35,16,false,colors.muted);img(sl,image,735,112,480,480);continue;
 }
 // 표지가 아닌 슬라이드의 공통 머리: 위에 소제목(작게), 그 아래 제목(크게).
 text(sl,d.subtitle,64,44,1120,28,17,true,colors.rose);text(sl,d.title,64,95,1144,100,39,true);
 if(d.type==='screens'){
 img(sl,'docs/assets/bloom-dashboard-slide.png',64,195,802,450);img(sl,'docs/assets/bloom-mobile-slide.png',900,177,177,470);text(sl,d.body.join(' · '),64,636,1150,24,15,false,colors.muted);continue;
 }
 if(d.type==='architecture'){
 const labels=['브라우저\nDJ 관리 화면','Node.js\n인증·명령 처리','SQLite\n방송별 저장'];for(let j=0;j<3;j++){const x=64+j*390;rect(sl,x,215,340,105,[colors.pink,colors.lav,colors.mint][j]);text(sl,labels[j],x+22,235,300,76,26,true);if(j<2)text(sl,'→',x+350,250,36,45,30,true,colors.rose);}
 d.body.forEach((v,j)=>text(sl,v,80,365+j*62,1120,50,24));continue;
 }
 if(d.type==='verification'){
 text(sl,'101',66,210,360,155,112,true,colors.rose);text(sl,'자동 테스트 통과',72,365,310,48,26,true);text(sl,'실방송 성과·사용자 수를\n측정한 수치는 아닙니다.',72,445,330,88,22,false,colors.muted);d.body.forEach((v,j)=>text(sl,v,455,215+j*102,740,85,25));continue;
 }
 // 일반 목록형: 줄마다 "01, 02..." 번호 + 색 막대 + 본문 글. 줄 간격 98 단위.
 d.body.forEach((v,j)=>{text(sl,String(j+1).padStart(2,'0'),65,221+j*98,50,45,26,true,colors.rose);rect(sl,130,217+j*98,3,55,[colors.pink,colors.lav,colors.mint][j%3]);text(sl,v,155,218+j*98,1040,80,27,false);});
}
// 1) 후보 pptx 저장 → 2) 각 슬라이드를 png 로 내보내 중간 폴더에 slide-01.png ... 로 저장(눈으로 확인용 미리보기, scale:1 = 원래 크기).
const candidate=path.join(build,'candidate.pptx');await (await PresentationFile.exportPptx(p)).save(candidate);
for(let i=0;i<p.slides.items.length;i++){const png=await p.export({slide:p.slides.items[i],format:'png',scale:1});await fs.writeFile(path.join(build,`slide-${String(i+1).padStart(2,'0')}.png`),new Uint8Array(await png.arrayBuffer()));}
// 최종본 확정: 기존 파일을 덮어쓰지 않도록 v2 부터 시작해 이미 있는 번호는 건너뛰며(fs.access 가 성공하면 존재) 비어 있는 첫 번호를 씁니다.
const {finalizePresentation}=await import(pathToFileURL(path.join(skill,'container_tools/artifact_tool_utils.mjs')).href);
let revision=2;while(await fs.access(path.join(root,`docs/RadioMate-portfolio-2026-11-17-v${revision}.pptx`)).then(()=>true,()=>false))revision++;
const finalName=`RadioMate-portfolio-2026-11-17-v${revision}.pptx`;const final=path.join(root,'docs',finalName);
// finalizePresentation: 외부 검사 도구로 pptx 파일 구조 무결성과 레이아웃(제목이 칸에 맞는지, 슬라이드 크기 12192000x6858000 EMU = 16:9)을 검사하고 통과하면 최종 경로에 저장합니다.
// 폰트 정책은 맑은 고딕만 허용. 검사 영수증(receipt)은 중간 폴더에 validation-v<번호>.json 으로 남습니다. (상세 동작은 외부 도구 소관이라 여기서는 호출 인자만 확인했습니다)
const result=await finalizePresentation({workspaceDir:root,candidatePath:candidate,finalPath:final,pythonExecutable:process.env.RUNTIME_PYTHON,integrityValidatorPath:path.join(skill,'container_tools/inspect_presentation_package_integrity.py'),layoutValidatorPath:path.join(skill,'container_tools/inspect_presentation_layout_geometry.py'),layoutArgs:['--expected-slide-size-emu','12192000,6858000','--validate-heading-fit'],explicitTotalSlideCount:data.length,fontPolicy:{basis:'design',families:['Malgun Gothic']},verifyArtifactToolImport:true,receiptPath:path.join(build,`validation-v${revision}.json`)});
// ── 같은 data 로 HTML 쪽도 만듭니다 ──
// esc: HTML 특수문자(& < > " ')를 안전한 문자(&amp; 등)로 바꿔 본문이 HTML 구조를 깨거나 코드로 해석되지 않게 합니다.
const esc=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// html: 슬라이드 하나당 <section class="page"> 한 쪽. 첫 쪽(표지)만 제목이 h1, 나머지는 h2. 표지·화면 슬라이드에는 그림(img)을 추가합니다. 제목의 \n 은 <br> 로 바꿉니다.
const html=data.map((d,i)=>`<section class="page"><header><span>SPOON STUDIO ♡ PORTFOLIO</span><span>2026.11.17 업데이트</span></header><p class="doc-kicker">${esc(d.subtitle)}</p><h${i===0?1:2}>${esc(d.title).replaceAll('\n','<br>')}</h${i===0?1:2}>${d.type==='cover'?'<img class="cover-art" src="../public/radio-bloom.webp" alt="리본 라디오 캐릭터">':d.type==='screens'?'<img class="screen-crop" src="assets/bloom-dashboard-slide.png" alt="최신 실행 화면">':''}<div class="portfolio-points">${d.body.map(v=>`<p>${esc(v)}</p>`).join('')}</div><p class="source">근거: ${esc(d.source)}</p><footer><span>RADIO MATE · AI 보조 구현 · 실제 연동 검증 별도</span><span>${String(i+1).padStart(2,'0')} / ${data.length}</span></footer></section>`).join('');
// HTML 파일 저장(경로는 현재 폴더 기준 상대경로). @page{size:A4 landscape;margin:0} 는 인쇄/PDF 변환 시 A4 가로·여백 0 으로 만들라는 CSS 입니다. document.css 는 공용 문서 스타일이고,
// 위쪽 toolbar 의 링크로 문서 모음(index.html)과 방금 만든 pptx 를 내려받을 수 있습니다.
await fs.writeFile('docs/05-포트폴리오.html',`<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Radio Mate 최신 포트폴리오</title><link rel="stylesheet" href="document.css"><style>@page{size:A4 landscape;margin:0}.landscape .page{background:#fffafd}.landscape header{margin-bottom:20px}.portfolio-points p{font-size:18px;line-height:1.65;margin:15px 0}.landscape .screen-crop{height:320px;object-fit:contain}.landscape .cover-art{width:310px;height:310px}.landscape .source{font-size:10px;margin-top:16px}.landscape h1{font-size:48px}.landscape h2{font-size:30px}.page>.doc-kicker{margin:8px 0}.landscape .page:has(.screen-crop) .portfolio-points p{font-size:13px;display:inline;margin-right:18px}.landscape .page:has(.screen-crop) .source{margin-top:10px}</style></head><body class="landscape"><div class="toolbar"><a href="index.html">← 문서 모음</a><a href="${finalName}">편집 가능한 PPTX 내려받기</a></div>${html}</body></html>`);
// 마무리: docs/manifest.json 에서 이름이 '05-포트폴리오' 인 항목의 쪽수를 슬라이드 수로 갱신해 저장하고, 슬라이드 내용(data)을 content.json 으로 남기며, 결과 요약을 콘솔에 JSON 한 줄로 출력합니다.
// (manifest 에 해당 항목이 없으면 find 가 undefined 를 돌려줘 오류가 납니다.)
const manifest=JSON.parse(await fs.readFile('docs/manifest.json','utf8'));manifest.find(x=>x.name==='05-포트폴리오').pages=data.length;await fs.writeFile('docs/manifest.json',JSON.stringify(manifest,null,2));await fs.writeFile(path.join(build,'content.json'),JSON.stringify(data,null,2));console.log(JSON.stringify({final,slides:data.length,result}));

