// 발표 PPTX. 사용: node deck.mjs <OUT>   (슬라이드 모델 → pptxgenjs + HTML 미리보기)
//
// [이 파일은 무엇인가요?]
// 발표자료(PowerPoint .pptx)를 만드는 "빌드 스크립트"입니다. 아래쪽에서 슬라이드 내용을 데이터(배열 S)로 먼저 정의하고,
//   ① 그 데이터를 pptxgenjs 라이브러리로 06_라디오메이트_발표자료.pptx 로 저장하고
//   ② 같은 데이터를 HTML 로도 그려 <OUT>/_build/html/deck.html 에 저장합니다(미리보기 + 글이 칸을 넘치는지 눈으로·verify.mjs 로 점검).
// 실행 순서상 위치: README.md 의 "다시 만들기"에서 docs.mjs · docs2.mjs 와 같은 단계. capture.mjs 로 만든 화면 캡처, diagrams.mjs/diag2.mjs 로 만든 순서도·ERD 이미지가 OUT 폴더에 미리 있어야 슬라이드에 들어갑니다(없으면 '이미지 없음'을 출력하고 건너뜀).
// 필요 패키지: pptxgenjs(이 폴더에 설치). 인자: argv[2]=OUT(산출물 폴더).
import PptxGenJS from 'pptxgenjs';import {readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs';import {resolve,join} from 'node:path';import {pathToFileURL} from 'node:url';
// 경로 도우미: OUT=산출물 폴더. C(n)=화면캡처 폴더의 n.png, FG(n)=순서도 폴더의 n.png, ER(n)=ERD 폴더의 n.png, FIG(폴더,n)=임의 폴더의 n.png.
const OUT=resolve(process.argv[2]),C=n=>join(OUT,'화면캡처',n+'.png'),FG=n=>join(OUT,'순서도',n+'.png'),ER=n=>join(OUT,'ERD',n+'.png'),FIG=(d,n)=>join(OUT,d,n+'.png');
// 색은 '#' 없는 6자리 16진수(RGB) — pptxgenjs 가 그 형식을 요구합니다. NAVY=짙은 남색, PINK=분홍(이 파일에서는 정의만 되어 있고 사용되지 않는 것으로 보임), FONT=맑은 고딕.
const NAVY='2F3E5C',PINK='C2417C',FONT='Malgun Gothic';
// dim: PNG 파일의 가로·세로 픽셀 크기를 읽습니다. PNG 헤더의 16~19번째 바이트가 너비, 20~23번째 바이트가 높이(빅엔디안 32비트 정수)입니다. 이미지를 비율에 맞게 넣기 위해 사용.
const dim=p=>{const b=readFileSync(p);return {w:b.readUInt32BE(16),h:b.readUInt32BE(20)};};
// 슬라이드 모델: S 는 슬라이드 배열. add(제목, 요소들, 발표자 노트, 배경색)로 한 장을 추가합니다. 요소 종류는 세 가지(k 값):
//  T(...) k:'t' 글상자 / IMG(...) k:'i' 그림(경로 p, 위치·크기, 선택적 캡션 cap) / {k:'tb'} 표(행 배열 rows, 열 너비 colW). 위치·크기 단위는 "인치"입니다(와이드 슬라이드 약 13.33 x 7.5 인치).
// BUL: 줄바꿈으로 이어 붙인 글머리 기호 목록 글상자(기본 위치 x 0.7, y 1.5 / 크기 12 x 5 / 글자 20pt).
const S=[];const add=(title,els,notes,bg)=>S.push({title,els,notes,bg});
const T=(x,y,w,h,text,o={})=>({k:'t',x,y,w,h,text,...o});
const IMG=(p,x,y,w,h,cap)=>({k:'i',p,x,y,w,h,cap});
const BUL=(items,x=0.7,y=1.5,w=12,h=5,size=20)=>T(x,y,w,h,items.join('\n'),{size,bullets:true});
// ── 슬라이드 내용(총 26장): 표지 → 목차 → 프로젝트·문제 → 시스템 구성 → 화면들 → 날씨 → 운영 자동 복구 → 데이터 모델 → 순서도 → 품질·검증 → 개발 과정 → 한계 → 마무리.
// 본문의 숫자(테스트 수·커밋 수·지역 수 등)와 날짜는 작성 당시 값을 직접 적은 것이며 코드가 자동으로 계산하지 않습니다. 세 번째 문자열은 발표자 노트입니다.
add('표지',[T(0.8,2.3,11.7,1.3,'라디오메이트',{size:48,bold:true,color:'FFFFFF'}),T(0.8,3.6,11.7,0.8,'스푼 라이브 방송 도우미 · 최종 발표',{size:24,color:'F8D7E8'}),T(0.8,5.4,11.7,0.6,'2026-11-19 · 기준 코드 7d9fe1b · 개인 프로젝트(AI 도구 보조)',{size:16,color:'D1D5DB'})],'안녕하세요. 스푼 라이브 방송 DJ를 돕는 라디오메이트를 소개합니다. 개인 프로젝트이고, 요구 정의와 운영 피드백은 제가, 구현·테스트·문서는 AI 도구의 보조로 진행했습니다.',NAVY);
add('목차',[T(0.7,0.4,12,0.8,'목차',{size:30,bold:true,color:NAVY}),BUL(['1. 프로젝트와 문제','2. 시스템 구조와 화면','3. 날씨 하위 시스템','4. 상시 운영 자동 복구','5. 데이터 모델과 순서도','6. 품질·검증과 개발 과정','7. 한계와 향후 계획'],0.9,1.5,11,5,24)],'발표 순서입니다. 앞부분은 무엇을 만들었는지, 중간은 이번에 크게 바뀐 날씨와 운영 복구, 마지막은 검증과 한계입니다.');
add('프로젝트 소개',[T(0.7,0.4,12,0.8,'프로젝트 소개',{size:30,bold:true,color:NAVY}),BUL(['스푼 라이브 방송 DJ의 반복 운영을 자동화하는 봇 + 관리 웹앱(PWA) + Android 앱','신청곡·게임·보상·음성메시지·공지·AI 대화·앱 채팅방','기상청 기반 날씨·미세먼지·기상특보와 방송 중 자동 안내','외부 npm 패키지 없는 Node.js + SQLite(WAL), 서버 PC 운영','자동 테스트 261개 · 작업 화면 15개 · 요구사항 FR47/NFR12'],0.7,1.5,12,5,22)],'핵심은 DJ가 방송에 집중하도록 운영을 맡기는 것입니다. 서버는 외부 패키지 없이 Node 내장 모듈과 SQLite로 만들었습니다.');
add('문제와 목표',[T(0.7,0.4,12,0.8,'문제와 목표',{size:30,bold:true,color:NAVY}),BUL(['방송 중 수동 운영이 진행을 방해한다 → 명령 한 줄·관리 화면으로 자동화','보상·신청 중복/누락은 신뢰를 깬다 → 이벤트 키·트랜잭션·감사 기록','서버 PC가 멈추면 방송이 곤란하다 → 관리자 감시·자동 복구','정보는 출처가 분명해야 한다 → 기상청 공식 자료와 대체 경로'],0.7,1.5,12,5,22)],'네 가지 문제를 목표로 삼았습니다. 자동화, 정합성, 복구, 공식 출처입니다.');
add('시스템 구성',[T(0.7,0.3,12,0.7,'시스템 구성',{size:28,bold:true,color:NAVY}),IMG(FIG('요구분석_그림','시스템_구성도'),0.7,1.1,11.9,5.9)],'DJ는 웹앱·Android 앱으로 접속하고, 서버는 Spoon API와 기상청·에어코리아·OpenAI·네이버·YouTube를 연동합니다. 아래의 관리자가 서버와 터널을 감시합니다.');
add('시스템 구조',[T(0.7,0.3,12,0.7,'서버 내부 구조',{size:28,bold:true,color:NAVY}),IMG(FIG('포트폴리오_그림','시스템_구조도'),0.7,1.1,11.9,5.9)],'엔진은 게임·신청곡·보상을, 서비스 계층은 날씨·AI·검색을 맡고, 모든 상태는 SQLite 13테이블에 저장합니다. 채팅 전송은 outbox를 거칩니다.');
// 화면 소개 슬라이드 7장을 반복문으로 한꺼번에 추가: [제목 t, 이미지 파일 이름 f, 발표자 노트 n, 캡션 c]. 이미지는 화면캡처 폴더의 *_본문.png 를 씁니다.
for(const [t,f,n,c] of [['방송 대시보드','D02_방송대시보드_본문','대시보드에서 등록 청취자, 대기 신청곡, 운영 체크를 한눈에 봅니다. 화면은 공개 테스트 공간의 가상 데이터입니다.','통계·빠른 설정·운영 체크'],['신청곡 관리','D05_신청곡관리_본문','신청곡 대기열, 현재곡, 재생 제어를 한곳에서 관리합니다.','대기열과 재생 제어'],['게임 설정','D03_게임설정_본문','낚시·홀짝 등 게임 사용 여부와 한도를 설정합니다.','게임 규칙과 한도'],['청취자 · 팬랭킹','D06_청취자팬랭킹_본문','청취자별 EXP·PT·복권과 순위를 관리합니다.','순위와 보상'],['공지 · 자동 안내','D07_공지자동안내_본문','방송 시작 안내와 공지에는 자리표시자를 넣어 날씨를 자동으로 안내할 수 있습니다.','안내 문구와 간격'],['AI와 대화','D12_AI와대화_본문','OpenAI와 대화하는 화면입니다. 공개 테스트 공간에서는 실제 호출을 막습니다.','AI 대화(테스트 공간은 호출 차단)'],['방송 채팅방','D13_방송채팅방_본문','DJ가 링크를 열고 손님이 참여하는 별도 채팅방입니다. 테스트 공간에서는 외부 링크를 만들지 않습니다.','앱 채팅방']]){
 add('화면 · '+t,[T(0.7,0.25,12,0.7,'화면 · '+t,{size:26,bold:true,color:NAVY}),IMG(C(f),1.9,1.05,9.5,5.9,c)],n);}
add('화면 · 모바일',[T(0.7,0.25,12,0.7,'화면 · 모바일(390px)',{size:26,bold:true,color:NAVY}),IMG(C('M02_방송대시보드_본문'),0.8,1.0,3.3,6.3,'대시보드'),IMG(C('M14_날씨맛집카페_본문'),4.9,1.0,3.3,6.3,'날씨·맛집·카페'),IMG(C('M16_명령어테스트_본문'),9.0,1.0,3.3,6.3,'명령어 테스트')],'같은 화면을 모바일 폭으로도 점검했습니다. 가로 넘침과 깨진 이미지는 없었습니다.');
add('날씨 · 수집과 대체 경로',[T(0.7,0.25,12,0.7,'날씨 · 수집과 대체 경로',{size:26,bold:true,color:NAVY}),IMG(FG('11_날씨_자료_수집과_대체_경로'),0.6,1.0,5.2,6.3),BUL(['네이버에는 날씨 공식 API가 없어 기상청 공식 자료 사용','RSS 우선 → 단기예보 API → DB 스냅샷 → Open-Meteo','중기예보 +4~10일, 초단기실황, 오늘 최저·최고 보충','RSS 종료 공지가 있어도 서비스키로 API가 대신 응답'],6.2,1.4,6.5,5.5,18)],'RSS는 종료 공지가 있지만 아직 응답합니다. 끊기면 단기예보 API로 자동 대체하고, 그것도 안 되면 저장된 스냅샷과 Open-Meteo를 씁니다.');
add('날씨 · 명령과 화면',[T(0.7,0.25,12,0.7,'날씨 · 명령과 화면',{size:26,bold:true,color:NAVY}),IMG(C('D16_명령어테스트_본문'),0.5,1.0,6.4,6.3,'날씨 명령 대화'),IMG(C('D14_날씨맛집카페_본문'),7.0,1.0,5.9,3.7,'날씨 화면(실제 기상청 응답)'),T(7.0,4.9,5.9,2.3,'!날씨 · !브리핑 · !시간별 · !우산\n!옷차림 · !미세먼지 · !특보 · !어제\n전국 17곳 + 30곳 = 47곳, 응답 200자 이내',{size:15})],'명령어 테스트 화면에서 날씨 명령을 실행한 모습입니다. 모두 실제 응답입니다. 지역은 47곳이고 응답은 200자를 넘지 않습니다.');
add('날씨 · 실측 비교',[T(0.7,0.4,12,0.8,'날씨 · 실측 비교(2026-11-19 실서버)',{size:28,bold:true,color:NAVY}),BUL(['21개 지역 격자(nx,ny)가 RSS 헤더와 전부 일치','API와 RSS를 17곳×4일(68건) 비교: 차이 25건','차이는 오늘(RSS는 남은 시간 기준 부분값)과 11-22 강수확률(10%p)뿐','내일·모레 값은 17개 지역 모두 동일','초단기실황·미세먼지(대표 측정소 원본값)·특보(전남 강풍주의보) 응답 확인','네이버 화면 수치와의 대조는 사용자 수치 필요(미수행)'],0.7,1.5,12,5.3,20)],'비교 결과 내일·모레는 완전히 같았고 차이는 오늘과 하루의 강수확률뿐이었습니다. 네이버 화면과의 대조는 아직 하지 못했습니다.');
add('운영 자동 복구',[T(0.7,0.25,12,0.7,'상시 운영 자동 복구',{size:26,bold:true,color:NAVY}),IMG(FG('14_상시_운영_자동_복구'),0.6,1.0,4.9,6.3),BUL(['문제: 봇이 두 번 한꺼번에 종료(코드 0xC000013A, 콘솔 종료)','원인(추정): 숨은 콘솔 창이 닫히며 관리자·서버·터널이 함께 종료','해결: conhost --headless 실행기 → 콘솔 없는 --daemon 관리자 → 서버·터널 분리 실행','15초 헬스체크, pid 이어받기, 고정 공용 주소 갱신'],6.0,1.4,6.9,5.5,18)],'원인은 직접 재현하지 못해 추정으로 표기합니다. 구조를 바꾼 뒤에는 관리자를 강제 종료해도 서버가 계속 살아 있었습니다.');
add('운영 자동 복구 · 검증',[T(0.7,0.4,12,0.8,'자동 복구 · 검증',{size:28,bold:true,color:NAVY}),BUL(['관리자 강제 종료 후에도 서버·터널·공용 주소 200 유지','다음 감시 틱(≤5분)에 새 관리자가 같은 PID를 이어받음','낡은 pid가 다른 프로그램을 가리켜도 건드리지 않고 31초 만에 새 서버로 복구','서버 교체 중 중단은 몇 초~40초','한계: 재부팅·장기 운영은 지표로 측정하지 않음'],0.7,1.5,12,5.3,22)],'실서버에서 시험한 결과입니다. 장기 운영 지표는 아직 없습니다.');
add('데이터 모델',[T(0.7,0.25,12,0.7,'데이터 모델 · SQLite 13테이블',{size:26,bold:true,color:NAVY}),IMG(ER('ERD_물리구조_13테이블'),0.5,1.0,12.3,5.4,'외래키는 날씨 2개만 선언, 나머지는 room 앱 참조'),T(0.7,6.5,12,0.7,'이전 9테이블 + 날씨 4테이블 · users·songs·keeps는 rooms.data JSON 내부 구조',{size:14,color:'6B7280'})],'테이블은 13개입니다. 날씨 4개는 지역, 별칭, 응답 스냅샷, 일별 기록이고 별칭과 일별 기록만 외래키가 있습니다.');
add('순서도 · 날씨와 자동 안내',[T(0.7,0.25,12,0.7,'순서도 · 날씨 명령과 자동 안내',{size:26,bold:true,color:NAVY}),IMG(FG('10_날씨_명령_처리'),0.8,1.0,5.6,6.3),IMG(FG('13_방송_자동_날씨_안내'),7.0,1.0,5.6,6.3)],'왼쪽은 날씨 명령 처리, 오른쪽은 방송 중 자동 안내입니다. 자리표시자 치환이 실패하면 그 자리는 비우고 전부 비면 건너뜁니다.');
add('순서도 · AI와 채팅방',[T(0.7,0.25,12,0.7,'순서도 · AI 대화와 채팅방',{size:26,bold:true,color:NAVY}),IMG(FG('15_AI_대화와_채팅방'),1.5,1.0,10.3,6.3)],'AI는 사용자 10초, 방송 하루 100회, 서버 동시 4건으로 제한합니다. 채팅방은 2초·400자·최근 100개·7일입니다.');
add('품질 · 검증',[T(0.7,0.4,12,0.8,'품질 · 검증',{size:30,bold:true,color:NAVY}),BUL(['자동 테스트 261개 통과(2026-11-19, 50개 파일)','실서버 확인: 기상청 4개 API·자동 날씨 안내·관리자 강제 종료','화면 점검: 15개 화면 × 데스크톱·모바일, 제목·가로 넘침·깨진 이미지 이상 없음','미검증: 실기기 전체 기능, 실방송 장기 운영, Google Play 출시','측정하지 않은 성과(시간 절감·사용자 수·만족도)는 주장하지 않음'],0.7,1.5,12,5.3,22)],'자동 테스트, 실서버 확인, 미검증을 구분해서 말씀드립니다.');
add('개발 과정',[T(0.7,0.4,12,0.8,'개발 과정(2026-11-16~19, 커밋 45개)',{size:28,bold:true,color:NAVY}),{k:'tb',x:0.7,y:1.5,w:12,colW:[2,1.2,8.8],rows:[['날짜','커밋','주요 작업'],['11-16','7','초기 봇·대시보드·Spoon 연동, 게임·자동화·음성'],['11-17','21','지역·HTTPS 배포·백업·테스트 공간·신청곡·퀴즈'],['11-18','11','웹앱·킵·Android 앱·AI·채팅방·날씨·자동 복구'],['11-19','6','기상청 전환·미세먼지·특보·자동 안내·봇 종료 대응']]},T(0.7,5.2,12,1.5,'AI 도구와 대화하며 요구를 말하고, 제안된 구현을 테스트와 실서버 시험으로 확인하는 방식. 직접 작성한 코드의 범위는 미확정.',{size:16})],'커밋은 일자별 7, 21, 11, 6개입니다. AI 보조 구현이라는 점을 분명히 합니다.');
add('한계와 향후 계획',[T(0.7,0.4,12,0.8,'한계와 향후 계획',{size:30,bold:true,color:NAVY}),BUL(['서버 PC가 꺼지면 중지(상시 클라우드 배포 아님)','에어코리아 "변경금지" 조건에 맞춰 평균 대신 대표 측정소 원본값을 표시(2026-11-20 전환)','RSS 종료 시 단기예보 API가 주 경로','향후: 사용자·신청곡 관계형 분리, 다중 인스턴스, 실기기 인수 시험'],0.7,1.5,12,5.3,22)],'한계를 숨기지 않고 정리했습니다. 가장 큰 제약은 서버 PC 의존입니다.');
add('마무리',[T(0.8,2.6,11.7,1.2,'감사합니다',{size:44,bold:true,color:'FFFFFF'}),T(0.8,3.9,11.7,0.8,'질문 환영 · 자료: 요구사항분석서·명세서·데이터정의서·순서도·포트폴리오',{size:20,color:'F8D7E8'})],'이상입니다. 질문 받겠습니다.',NAVY);
// ── PPTX
// 위에서 정의한 슬라이드 모델을 실제 pptx 로 변환합니다. LAYOUT_WIDE = 16:9 와이드 슬라이드.
const pptx=new PptxGenJS();pptx.layout='LAYOUT_WIDE';pptx.title='라디오메이트 발표자료';pptx.author='라디오메이트';
// fit: 이미지를 (x,y,w,h) 칸 안에 "비율을 유지하며 최대한 크게" 맞추고 칸 가운데에 놓을 때의 위치·크기를 계산합니다(가로·세로 배율 중 작은 쪽 사용 → 잘리거나 찌그러지지 않음).
const fit=(p,x,y,w,h)=>{const d=dim(p),r=Math.min(w/d.w,h/d.h),iw=d.w*r,ih=d.h*r;return {x:x+(w-iw)/2,y:y+(h-ih)/2,w:iw,h:ih};};
// 슬라이드마다 배경색을 정하고 요소를 종류별로 추가합니다: 글(줄 단위로 나눠 글머리 기호·줄바꿈 지정, fit:'none' = 글자 크기 자동 축소 없음) / 이미지(파일이 없으면 건너뜀, 캡션은 아래 0.35인치 영역) / 표(첫 행은 남색 머리글, 짝수·홀수 행 배경 교차). 마지막에 발표자 노트를 붙입니다.
for(const s of S){const sl=pptx.addSlide();sl.background={color:s.bg||'FFFFFF'};
 for(const e of s.els){
  if(e.k==='t'){const lines=String(e.text).split('\n');sl.addText(lines.map((l,i)=>({text:l,options:{bullet:e.bullets?{code:'2022'}:false,breakLine:i<lines.length-1,paraSpaceAfter:e.bullets?8:0}})),{x:e.x,y:e.y,w:e.w,h:e.h,fontFace:FONT,fontSize:e.size||16,bold:!!e.bold,color:e.color||'1F2937',valign:'top',margin:6,fit:'none'});}
  else if(e.k==='i'){if(!existsSync(e.p)){console.log('이미지 없음',e.p);continue;}const r=fit(e.p,e.x,e.y,e.w,e.h-(e.cap?0.35:0));sl.addImage({path:e.p,...r});if(e.cap)sl.addText(e.cap,{x:e.x,y:e.y+e.h-0.35,w:e.w,h:0.35,fontFace:FONT,fontSize:12,color:'6B7280',align:'center',margin:0});}
  else if(e.k==='tb'){sl.addTable(e.rows.map((r,ri)=>r.map(c=>({text:c,options:{bold:ri===0,color:ri===0?'FFFFFF':'1F2937',fill:{color:ri===0?NAVY:ri%2?'FAF6F9':'FFFFFF'},fontFace:FONT,fontSize:15,valign:'middle'}}))),{x:e.x,y:e.y,w:e.w,colW:e.colW,border:{type:'solid',color:'D1D5DB',pt:0.75}});}
 }
 sl.addNotes(s.notes);}
// pptx 파일 저장(OUT 폴더 안, 파일 이름은 코드에 고정).
await pptx.writeFile({fileName:join(OUT,'06_라디오메이트_발표자료.pptx')});
// ── HTML 미리보기 + 글 넘침 검사
// HTML 미리보기: 슬라이드를 1280x720px 상자로 그려 pptx 와 비슷한 배치를 만듭니다. px(): 인치 → 화면 픽셀 변환(1인치 = 96px). 글자 크기 pt 는 x96/72 로 px 로 바꿉니다(1pt = 1/72인치).
// 글상자는 overflow:hidden 이라 글이 칸을 넘치면 잘려 보이므로 "글 넘침 검사"에 쓰입니다. esc: HTML 특수문자(& < >)를 안전하게 바꿉니다.
const px=v=>(v*96).toFixed(1)+'px';const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const html=`<!doctype html><meta charset=utf-8><style>body{margin:0;background:#888}.s{position:relative;width:1280px;height:720px;overflow:hidden;margin:0 0 10px;font-family:'Malgun Gothic';line-height:1.3}.t{position:absolute;box-sizing:border-box;padding:6px;overflow:hidden}</style>`+S.map((s,n)=>`<section class=s style="background:#${s.bg||'FFFFFF'}">`+s.els.map(e=>{
 if(e.k==='t')return `<div class=t style="left:${px(e.x)};top:${px(e.y)};width:${px(e.w)};height:${px(e.h)};font-size:${(e.size||16)*96/72}px;font-weight:${e.bold?700:400};color:#${e.color||'1F2937'}">${String(e.text).split('\n').map(l=>(e.bullets?'• ':'')+esc(l)).join('<br>')}</div>`;
 if(e.k==='i'&&existsSync(e.p)){const r=fit(e.p,e.x,e.y,e.w,e.h-(e.cap?0.35:0));return `<img src="${pathToFileURL(e.p).href}" style="position:absolute;left:${px(r.x)};top:${px(r.y)};width:${px(r.w)};height:${px(r.h)}">`+(e.cap?`<div class=t style="left:${px(e.x)};top:${px(e.y+e.h-0.35)};width:${px(e.w)};text-align:center;font-size:16px;color:#6B7280">${esc(e.cap)}</div>`:'');}
 if(e.k==='tb')return `<table style="position:absolute;left:${px(e.x)};top:${px(e.y)};width:${px(e.w)};border-collapse:collapse;font-size:20px">${e.rows.map((r,ri)=>`<tr>${r.map(c=>`<td style="border:1px solid #D1D5DB;padding:4px 8px;background:${ri===0?'#2F3E5C;color:#fff':ri%2?'#FAF6F9':'#fff'}">${esc(c)}</td>`).join('')}</tr>`).join('')}</table>`;return '';}).join('')+`</section>`).join('');
// 미리보기 HTML 을 OUT/_build/html/deck.html 로 저장하고(폴더 없으면 생성) 슬라이드 수를 출력합니다.
mkdirSync(join(OUT,'_build','html'),{recursive:true});writeFileSync(join(OUT,'_build','html','deck.html'),html);
console.log('슬라이드',S.length);
