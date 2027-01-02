// =====================================================================================
// public/app.js — RadioMate 관리 화면(DJ 대시보드) 전체를 그리는 단일 페이지 앱(SPA)
// -------------------------------------------------------------------------------------
// [역할]  index.html 이 불러오는 메인 스크립트입니다. 서버(server.mjs)가 주는 방송 상태(room)를
//         받아 HTML 문자열로 만들어 #content 에 넣고(render), 버튼·입력 이벤트를 받아 다시 서버에 보냅니다.
//         프레임워크 없이 "상태 변수 → render() → innerHTML" 방식이라 코드를 위에서 아래로 읽으면 됩니다.
//         (용량 때문에 압축 스타일의 아주 긴 한 줄이 많습니다. 줄 위의 주석을 먼저 읽으세요.)
//
// [화면(page)]  dashboard(대시보드) · games(게임) · shop(상점) · songs(신청곡) · fans(청취자·팬랭킹)
//               notices(공지) · records(기록·보상) · settings(운영·백업) · autoChat(자동채팅)
//               voice(음성메시지) · test(명령어 테스트, 데모 전용) · help(명령어 안내)
//               chat / lifestyle / ai (커뮤니티 화면 — community.mjs 가 그림)
//
// [서버 통신]  모든 호출은 api(path,data) 한 함수를 거칩니다(request-json.mjs 의 requestJSON 래퍼).
//     data 가 없으면 GET, 있으면 POST(JSON) 이며 CSRF 토큰(X-CSRF-Token)을 자동으로 붙입니다.
//     주요 엔드포인트:  /api/session(로그인·설정 여부) · /api/room(방송 전체 상태, 4초마다 갱신)
//       /api/settings(설정 저장) · /api/song(신청곡 조작) · /api/test·/api/test-like·/api/test-donation(모의 테스트)
//       /api/voice-inbox·/api/voice-action(음성메시지) · /api/screen-capture*(후원 캡처) · /api/dj-status
//       /api/donation-voice(후원 낭독) · /api/diagnostics(점검) · /api/backup·/api/logout 등
//
// [파일 구조 지도 — 위에서 아래 순서]
//   1) import                      : 화면 조각·순수 함수 모듈(.mjs)을 가져옵니다.
//   2) 헬퍼·전역 상태              : $, esc, num, session/room/page/dirty/busy …, api(), toast()
//   3) 후원 낭독(donationVoice)    : 후원 알림음·채팅 낭독 자동 켜기
//   4) 화면 부품                   : card/toggle/field/table 같은 HTML 조각 + 각종 *Panel() 카드
//   5) render()                    : page 값에 따라 html 을 만들어 #content 에 넣는 핵심 함수
//   6) collect()/reload()/bindForms(): 화면 → 설정 객체 수집, 서버에서 다시 읽기, 폼 제출 연결
//   7) 클릭 이벤트 위임            : document 'click' 한 곳에서 data-action / data-* 로 모든 버튼 처리
//   8) init()                      : 첫 로그인 확인과 화면 시작
//   9) descriptions / commandGroups: 페이지 설명 문구, 명령어 안내 데이터
//  10) 검색·변경 감지·테스트 도구  : searchBox/applyFilter, setDirty/mayLeave, sendTest/sendDonation
//  11) 재생(Playback)·음성 재생·4초 새로 고침(refreshSharedRoom)
//
// [commandGroups 와 문서·테스트의 연결]
//   commandGroups 는 "명령어 안내" 화면의 데이터이자 문서의 원본입니다.
//   docs/build-commands.mjs 가 이 파일에서 commandGroups 선언의 여는 대괄호부터 닫는 대괄호(줄 맨 앞의 닫는 대괄호+세미콜론)까지만 잘라 읽어
//   docs/COMMANDS.md 를 만들고, test/guide-commands.test.mjs 가 둘이 일치하는지 검사합니다.
//   -> 그 구간의 내용·모양(선언 시작 문자열과 끝 모양)을 바꾸면 테스트가 깨집니다.
//
// [연결 파일]  index.html(껍데기) · styles.css · bot-profile-ui/operations-ui/diagnostics-ui/extra-ui/community.mjs(화면 조각)
//              chat-levels/studio-state/studio-icons/menu-paste/affinity.mjs(순수 로직) · playback/youtube-player/
//              playback-position/song-utils.mjs(신청곡 재생) · donation-voice.mjs · request-json.mjs · 서버: server.mjs/core.mjs
// =====================================================================================
// [가져오기] 화면 조각(UI)·순수 함수 모듈입니다. 모듈별로 분리되어 있어 이름만 봐도 용도를 알 수 있습니다.
import {deskView,deskLink,deskBanner,mountDesk,collectDesk} from './live-desk.mjs';
import {botProfilePanel,botAccountPanel,profilePhoto,profileSyncText} from './bot-profile-ui.mjs';
import {mountCommunity} from './community.mjs';
import {spoonChargeUrl} from './spoon-charge.mjs';
import {parseMenuPaste,mergeMenu} from './menu-paste.mjs';
import {affinityScore} from './affinity.mjs';
import {temperatureLabel,temperatureReceivedTime,temperatureRank} from './affinity.mjs';
import {operationsPanel,runtimeSummary} from './operations-ui.mjs';
import {broadcastOverlayPanel} from './broadcast-overlay-ui.mjs';
import {levelProgress,commandWait,suppressionMessage,parseTestHistory,sharedSettingsAction} from './studio-state.mjs';
import {decorateStudio,decorateStats,studioIcon} from './studio-icons.mjs';
import {createExtraUI} from './extra-ui.mjs';
import {CHAT_LEVELS,applyLevel,chatLevelButtons,currentLevel} from './chat-levels.mjs';
import {Playback} from './playback.mjs';
import {YouTubePlayer} from './youtube-player.mjs';
import {PlaybackPosition} from './playback-position.mjs';
import {groupKeeps,songVideoId,keepExpiryLabel} from './song-utils.mjs';
import {requestJSON} from './request-json.mjs';
import {diagnosticsHTML} from './diagnostics-ui.mjs';
import {DonationVoicePlayer} from './donation-voice.mjs';
// [헬퍼]
// $(선택자)  : document.querySelector 줄임말(없으면 null)
// esc(값)    : HTML 특수문자(& < > 따옴표)를 이스케이프. 서버에서 온 글자를 innerHTML 에 넣기 전에 반드시 통과시켜 XSS 를 막습니다.
// num(값)    : 숫자를 한국식 천 단위 쉼표 문자열로(null/NaN 은 0).
const $=s=>document.querySelector(s),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),num=v=>Number(v||0).toLocaleString('ko-KR');
// [핵심 상태 변수]
// session : /api/session 결과(loggedIn, csrf, demo, configured …)
// room    : /api/room 결과. 방송 전체 상태(settings, users, songs, current …) — 화면은 전부 이 값에서 그려집니다.
// page    : 지금 보는 화면 이름(titles 의 키). /player 주소로 열면 신청곡 화면부터 시작
// chats   : 명령어 테스트 대화 기록   dirty: 저장 안 한 변경이 있는지   savedRoom: 마지막 저장본(되돌리기·충돌 비교용)
// busy    : 서버 요청 처리 중 여부(중복 클릭 방지)   toastTimer: 알림 자동 숨김 타이머
let session,room,page=location.pathname==='/player'?'songs':'dashboard',chats=[],toastTimer,dirty=false,savedRoom,busy=false;
// voiceInbox: 음성메시지 수신함 데이터 / historyRoom: 테스트 기록을 저장 중인 방 id / navigationVersion: 메뉴를 빠르게 연타할 때 늦게 도착한 응답을 버리기 위한 번호 / diagnostics: 운영 점검 결과
let voiceInbox=null,historyRoom=null,navigationVersion=0,diagnostics=null,donationInfo=null;
// 테스트 대화 기록(chats)을 새로 고침해도 남도록 sessionStorage 에 저장합니다. 방(room) id 별로 따로 저장하며, 저장 공간이 막혀도 화면이 죽지 않게 예외를 삼킵니다.
function persistHistory(){if(historyRoom)try{sessionStorage.setItem('studio-test:'+historyRoom,JSON.stringify({chats,identity:testIdentity}));}catch{}}
// 방이 바뀌었을 때 그 방의 테스트 기록을 sessionStorage 에서 복원합니다(parseTestHistory 가 깨진 값을 걸러 줌). 같은 방이면 아무것도 하지 않습니다.
function restoreHistory(id){if(historyRoom===id)return;historyRoom=id;try{const data=parseTestHistory(sessionStorage.getItem('studio-test:'+id));chats=data?.chats||[];if(data?.identity)testIdentity=data.identity;}catch{chats=[];}}
// 검색창 입력값을 화면을 다시 그려도 유지하기 위한 보관소(팬·기록·도움말 화면별).
const filters={fans:'',records:'',help:''};
// 명령어 테스트에서 '누가 말하는지'(고유 ID·닉네임·DJ 여부). 새로 고침 뒤에도 복원됩니다.
let testIdentity={user:'listener-1',name:'청취자1',dj:false};
// 페이지 이름 -> 화면 제목. 이 키 목록이 곧 page 로 쓸 수 있는 값의 전부입니다. (아래 descriptions 와 키가 같아야 합니다.)
let activeDesk,deskPane='welcome';
const titles={desk:'라이브 데스크',ai:'AI와 다정한 대화',chat:'방송 채팅방',lifestyle:'날씨 · 여행 · 교통',dashboard:'방송 대시보드',games:'게임 설정',shop:'아이템 상점',songs:'신청곡 관리',fans:'청취자 · 팬랭킹',notices:'공지 · 자동 안내',records:'기록 · 보상 관리',settings:'운영 · 백업',autoChat:'자동채팅',voice:'음성메시지 수신함',test:'명령어 테스트',help:'명령어 안내'};
// 낚시 물고기 등급 이름. 인덱스(0~4)가 서버의 rarity 숫자와 같습니다.
const rarities=['일반','고급','희귀','영웅','전설'];
// 서버 호출 공통 함수. path 만 주면 GET, data 를 주면 POST(JSON). CSRF 토큰을 자동 첨부하고, AI·테스트·생활정보처럼 느린 요청은 30초, 나머지는 15초 뒤 시간 초과 처리합니다. 로그인이 풀리면(401) 상단 세션 안내(#session-alert)를 보여 줍니다.
async function api(path,data){return requestJSON(path,data,{csrf:session?.csrf||'',timeoutMs:(path.startsWith('/api/test')||path.startsWith('/api/ai-talk')||path.startsWith('/api/lifestyle'))?30000:15000,onUnauthorized:()=>{if($('#session-alert'))$('#session-alert').hidden=false;}});}
// ── 후원 알림음·채팅 낭독 ── 10스푼 이상 후원 알림음과 채팅 낭독을 이 탭에서 재생합니다.
// 서버(/api/donation-voice)에서 새 소식을 받아 DonationVoicePlayer(donation-voice.mjs)가 읽어 줍니다. 별도 창은 voice-alert.mjs 참고.
const donationVoiceButton=$('#donation-voice');
// 낭독 버튼의 켜짐/꺼짐 표시(aria-pressed·색)를 맞춥니다.
function showDonationVoiceState(enabled){
 donationVoiceButton.setAttribute('aria-pressed',String(enabled));
 donationVoiceButton.classList.toggle('primary',enabled);
}
const donationVoice=new DonationVoicePlayer({
 read(after,roomId){
  const query=new URLSearchParams({room:roomId});
  if(after)query.set('after',after);
  return api('/api/donation-voice?'+query);
 },
 onStop:()=>showDonationVoiceState(false),
 onError:message=>toast(message),
 onUnlock:()=>{voiceUnlockedAt=Date.now();showDonationVoiceState(true);toast('후원 알림음 · 채팅 낭독이 켜졌어요.');}
});
// 후원 알림음·채팅 낭독은 DJ가 버튼을 누르지 않아도 화면을 열면 자동으로 켜지고, 꺼져 있으면 20초마다 다시 켭니다.
// DJ가 버튼으로 끄면 그 탭에서만 꺼 두고(새로고침·다시 열기 전까지), 다음에 화면을 열면 저절로 다시 켜집니다.
// 낭독 자동 시작 선호값 키. sessionStorage 에 '0' 이면 DJ가 이 탭에서 껐다는 뜻입니다.
const VOICE_PREF='donation-voice-auto';
// 브라우저 자동재생 차단이 풀린 시각(ms). 같은 클릭이 '켜기'와 '끄기'로 두 번 처리되는 것을 막는 데 씁니다.
let voiceUnlockedAt=0;
// 낭독 자동 시작 선호값 읽기/쓰기. 인자 없이 부르면 '자동으로 켜도 되나?'(true/false), 값을 주면 저장합니다.
function voicePref(value){try{if(value===undefined)return sessionStorage.getItem(VOICE_PREF)!=='0';sessionStorage.setItem(VOICE_PREF,value?'1':'0');}catch{return true;}}
// 20초마다 낭독이 꺼져 있으면 다시 켜 보는 재시도 타이머.
setInterval(()=>void autoStartDonationVoice(),20000);
// 로그인한 방이 있고 낭독이 꺼져 있으며 DJ가 끈 적이 없을 때만 자동으로 켭니다. 실패해도 조용히 넘어갑니다.
async function autoStartDonationVoice(){
 if(!session?.loggedIn||!session.room||donationVoice.enabled||!voicePref())return;
 try{
  await donationVoice.start(session.room,{auto:true});
  if(!donationVoice.enabled)return;
  showDonationVoiceState(!donationVoice.locked);
  if(donationVoice.locked){toast('화면을 한 번 누르면 후원 알림음 · 채팅 낭독이 자동으로 켜져요.');}
 }catch{}
}
// 낭독 버튼 클릭: 켜져 있으면 끄고(이 탭에서만 꺼 둠), 꺼져 있으면 켭니다.
donationVoiceButton.onclick=()=>void run(async()=>{
 // 잠겨 있던 소리를 이 버튼 클릭으로 막 열었으면 끄지 않고 켜진 상태로 둡니다.
 if(donationVoice.enabled&&Date.now()-voiceUnlockedAt<1500)return;
 if(donationVoice.enabled&&!donationVoice.locked){donationVoice.stop();voicePref(false);toast('후원 채팅 낭독을 껐습니다. 이 탭을 새로고침하면 다시 자동으로 켜져요.');return;}
 if(donationVoice.locked)donationVoice.stop();
 donationVoiceButton.disabled=true;
 try{
  await donationVoice.start(session.room);
  if(donationVoice.enabled){
   voicePref(true);showDonationVoiceState(true);
   toast('10스푼 이상 후원 알림과 채팅 낭독을 이 탭에서 재생합니다.');
  }
 }finally{donationVoiceButton.disabled=false;}
});
addEventListener('pagehide',()=>donationVoice.stop());
// 화면 아래 알림(#toast)을 5초 동안 보여 줍니다. 저장 완료·오류 메시지에 모두 씁니다.
function toast(text){$('#toast').textContent=text;$('#toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').hidden=true,5000);}
// 인사 없이 나간 청취자 목록 (스푼 봇 API에 강퇴 기능이 없어 DJ가 스푼 앱에서 직접 강퇴합니다)
function hitRunPanel(){
  const s=room.settings,list=Array.isArray(room.hitRun?.list)?room.hitRun.list:[];
  const time=ms=>new Date(ms+9*3600000).toISOString().slice(5,16).replace('T',' ').replace('-','/');
  const body=!s.hitRunEnabled?'<p class="small">꺼져 있어요. 위 \'방송 안내\'에서 \'인사 없이 바로 나간 청취자 기록\'을 켜고 저장하면 기록을 시작합니다.</p>'
    :`${room.listeningStatus?`<p class="small">⚠️ ${esc(room.listeningStatus)}</p>`:''}${list.length?`<table><thead><tr><th>닉네임</th><th>입장</th><th>나간 것 확인</th></tr></thead><tbody>${list.map(x=>`<tr><td>${esc(x.name)}</td><td>${time(x.joinedAt)}</td><td>${time(x.checkedAt)}</td></tr>`).join('')}</tbody></table>`:'<p class="small">아직 기록이 없어요.</p>'}`;
  return card(`인사 없이 나간 청취자${s.hitRunEnabled&&list.length?` (${list.length})`:''}`,`${body}<p class="small">입장 후 ${s.hitRunMinutes||3}분 안에 채팅 없이 나간 청취자예요. 채팅으로는 알리지 않습니다. 스푼 봇 API에는 강퇴 기능이 없어 필요하면 스푼 앱에서 직접 강퇴해 주세요. 봇 매니저 지정과 청취자 목록 권한이 필요하며, 1분마다 확인합니다. 최근 7일 · 최대 100명까지 보관합니다.</p>`);
}
// [화면 부품] card(제목,본문,오른쪽추가) : 카드 한 장의 HTML 문자열. 아래 toggle/field/table/empty 도 모두 HTML 문자열을 돌려줍니다. 제목·본문은 호출하는 쪽이 esc() 처리해야 합니다.
function card(title,body,extra=''){return `<section class="card"><div class="section-head"><h2>${title}</h2>${extra}</div>${body}</section>`;}
// 스위치(체크박스) HTML. data-setting=설정키 로 collect()가 값을 거둬 갑니다. 기본값은 현재 room.settings[key].
function toggle(key,label,value=room.settings[key]){return `<label class="switch"><input type="checkbox" data-setting="${key}" ${value?'checked':''}>${label}</label>`;}
// 입력칸 HTML(숫자·글자 등). data-field=설정키 로 collect()가 거둬 갑니다. hint 는 아래 작은 안내 글.
function field(label,key,value=room.settings[key],type='number',hint=''){return `<label class="field">${label}<input data-field="${key}" type="${type}" value="${esc(value)}">${hint?`<span class="small">${hint}</span>`:''}</label>`;}
// 내용이 없을 때 보여 주는 빈 상태 안내 상자.
function empty(t){return `<div class="empty">${t}</div>`;}
// [후원 캡처 카드] 한 줄로 길게 쓰인 함수: 후원 순간을 화면 캡처로 남기는 확장 기능의 연결 상태·연결 코드 발급·서버 보관 캡처 목록 영역을 그립니다. 연결 정보는 /api/screen-capture, 목록은 loadCaptureFiles()가 채웁니다. 기록(records) 화면에 표시됩니다.
function screenCapturePanel(){const config=room.screenCapture,enabled=config&&config.expiresAt>Date.now();return card('후원 순간 실제 방송 화면 캡처',`<p>기준 스푼(기본 200스푼) 이상 후원 이벤트를 수신하면 PC Chrome·Edge 확장 기능이 선택한 스푼 방송 탭의 보이는 영역을 즉시부터 1초 간격으로 최대 5장 연속 PNG로 저장해 후원 모션 전후 화면을 담습니다. 결제 영수증이나 생성 이미지가 아닌 실제 화면입니다.</p><p class="small">1. <a href="/extensions/donation-capture.zip" download>캡처 확장 ZIP 다운로드</a> 후 압축을 풀고 브라우저 확장 관리 화면에서 개발자 모드 → 압축해제된 확장 로드로 설치하세요.<br>2. 아래에서 연결 정보를 발급·복사한 뒤, PC 스푼 방송 탭에서 확장 아이콘을 누르고 붙여넣으세요.<br>3. 대상 DJ 방송인지 확인하고 연결 → 5장 연속 테스트 캡처를 누른 뒤 방송 탭을 활성 상태로 유지하세요.</p><p>대상 DJ: <strong>${esc(room.name)}</strong> · ${enabled?'후원 감지 연결 발급됨 · '+new Date(config.expiresAt).toLocaleString('ko-KR')+'까지':'연결 정보 미발급 또는 만료'}</p>${captureStatusHtml(room.captureStatus,Date.now())}${field('캡처할 후원 기준 (스푼 이상, 한 번에)','screenCaptureMin')}<p class="small">후원 한 건이 이 스푼 이상일 때만 캡처합니다. 기본 300스푼이며, 더 작은 후원은 캡처하지 않습니다. 값을 바꾼 뒤 아래 저장을 눌러 주세요.</p>${saveButton()}<div class="actions"><button data-action="capture-issue" ${room.id==='demo'?'disabled':''}>캡처 연결 정보 발급</button><button data-action="capture-revoke" ${room.id==='demo'?'disabled':''}>서버 연결 해제</button></div><label class="field">확장 기능에 붙여넣을 연결 정보<textarea id="capture-setup" rows="4" readonly placeholder="연결 정보를 발급하면 표시됩니다. 다른 사람에게 공유하지 마세요."></textarea></label><button data-action="capture-copy">연결 정보 복사</button><p class="small">12시간 유효하며 발급할 때 이전 연결은 해제됩니다. 확장 기능이 찍은 PNG는 그 PC의 다운로드/RadioMate-Captures에 저장하고, 서버 업로드가 켜져 있으면 이 서버에도 보관합니다(확장 버전 1.2.0 이상, 영상 녹화는 1.3.0 이상). 서버에 보관된 캡처는 아래에서 태블릿·폰을 포함한 어떤 기기에서든 내려받을 수 있습니다. 다른 탭·최소화·10초 지난 후원은 건너뜁니다. 브라우저·탭을 닫으면 캡처가 중지됩니다. 후원 모션을 인식하는 방식이 아닌 약 4초간 연속 화면 저장입니다. 모션이 늦거나 꺼져 있으면 포함되지 않을 수 있습니다. 기존 확장은 ZIP을 다시 받아 교체하고 확장 관리 화면에서 새로고침 후 방송 탭에 재연결하세요(버전 1.3.0). 모바일 스푼 앱의 자동 화면 캡처는 지원하지 않습니다(태블릿·폰의 스푼 앱 화면은 직접 찍을 수 없고, 방송을 PC 브라우저로 보고 있는 곳에 확장 기능을 설치해야 합니다). 충전·결제 정보는 수집하지 않고 DJ에게 전달된 후원을 감지합니다.</p>`)+card('서버에 보관된 후원 캡처',`<p class="small">확장 기능이 올린 캡처를 이 서버가 돌아가는 PC에 보관합니다(방마다 최근 30일·1000장). 사진 아래 <b>저장</b>을 누르면 지금 보고 있는 기기(태블릿·폰은 갤러리/다운로드)에 내려받습니다. 후원 한 건의 사진 5장(영상 녹화를 켰다면 영상 포함)은 <b>ZIP</b>으로 한 번에 받을 수 있어요.</p><div class="actions"><button data-action="capture-files-refresh">상태·목록 새로고침</button><button data-action="capture-files-clear">서버 캡처 모두 지우기</button></div><div id="capture-files" class="capture-files" aria-live="polite"><p class="small">불러오는 중…</p></div>`);}
// 캡처가 안 될 때 어디서 막혔는지 보여 주는 진단: 확장이 서버에 마지막으로 접속한 때와, 마지막으로 받은 후원이 캡처 대상이 되었는지(아니면 이유)를 표시합니다.
// (서버를 다시 시작하면 초기화되는 값입니다)
function captureStatusHtml(status,now){
  if(!status)return '';
  const ago=ms=>{const sec=Math.max(0,Math.round((now-ms)/1000));return sec<10?'방금':sec<60?sec+'초 전':sec<3600?Math.floor(sec/60)+'분 전':Math.floor(sec/3600)+'시간 전';};
  const connection=!status.enabled?'캡처 연결이 없거나 만료되었습니다. 아래에서 연결 정보를 발급해 확장 프로그램에 붙여넣으세요.':status.lastPollAt?(now-status.lastPollAt<=15000?`연결 중 (${ago(status.lastPollAt)} 확인)`:`${ago(status.lastPollAt)}부터 확인하지 않았습니다 — 방송 탭이 닫혔거나, 다른 탭·창에 가려졌거나, 확장이 멈췄을 수 있어요. 방송 탭을 화면에 보이게 하고, 그래도 안 되면 방송 탭에서 다시 연결하세요.`):'확장 프로그램이 아직 서버에 접속하지 않았습니다.';
  // 접속 기록이 한 번도 없는 경우: 원인을 차례로 확인하도록 안내합니다. (서버를 다시 시작하면 접속 기록이 지워지므로, 방송 탭이 가려져 있으면 연결돼 있어도 이 상태로 보일 수 있음)
  const help=status.enabled&&!status.lastPollAt?'<p class="small">아래를 차례로 확인하세요.</p><ol class="small"><li>휴대폰이 아니라 <b>PC의 Chrome</b>(Edge도 가능)인지 (휴대폰 스푼 앱 화면은 캡처할 수 없습니다)</li><li>확장 프로그램(<b>1.3.0</b>)을 설치했는지 (<code>chrome://extensions</code>에서 버전 확인)</li><li><b>스푼 방송 탭</b>에서 확장 아이콘을 누르고, 위 연결 정보를 붙여넣어 <b>「현재 방송 탭 연결」</b>까지 눌렀는지</li><li>방송 탭이 <b>다른 탭·창에 가려지지 않고 화면에 보이는지</b> — 보이지 않으면 확인을 멈춥니다. 이 관리 화면은 <b>다른 창</b>에 띄워 두세요.</li></ol><p class="small">서버를 다시 시작하면 접속 기록이 지워져 이 문구가 다시 나옵니다. 방송 탭을 화면에 보이게 한 채 몇 초 뒤 「상태·목록 새로고침」을 누르면 바뀝니다.</p>':'';
  const last=status.lastDonation,reasons={recorded:'캡처 대상으로 기록됨 — 연결된 확장이 곧바로 가져가 5장을 찍습니다','below-min':`기준(${num(last?.min)}스푼)에 못 미쳐 캡처하지 않음`,'not-connected':'캡처 연결이 없거나 만료되어 기록하지 않음 — 연결 정보를 다시 발급하세요','bad-user':'후원 알림에 후원자 정보가 없어 기록하지 못함','bad-amount':'후원 알림의 스푼 수를 읽지 못해 기록하지 못함',stale:'후원 시각이 2분 넘게 어긋나 기록하지 않음',duplicate:'이미 기록된 후원이라 다시 기록하지 않음'};
  const donation=last?`${ago(last.at)} · ${esc(last.nickname)} · ${last.amount===null?'?':num(last.amount)}스푼 → ${reasons[last.result]||esc(last.result)}`:'서버를 다시 시작한 뒤 받은 후원이 없습니다.';
  return `<div class="capture-status" role="status"><p><strong>확장 연결</strong>: ${connection}</p>${help}<p><strong>마지막 후원</strong>: ${donation}</p>${status.stored?`<p class="small">서버에 보관된 캡처 ${num(status.stored.count)}장</p>`:''}</div>`;
}
// 서버에 보관된 캡처 목록을 후원 한 건씩 묶어 보여 줍니다. 이미지는 로그인 쿠키로만 열리는 주소를 쓰고, 저장 버튼은 download 속성으로 기기에 내려받습니다.
function captureFilesHtml(data){
  const files=data?.files||[];if(!files.length)return '<p class="small">아직 서버에 보관된 캡처가 없습니다. 확장 기능을 연결하고 기준 스푼 이상 후원이 오면 여기에 나타납니다.</p>';
  const groups=new Map();for(const file of files){if(!groups.has(file.eventId))groups.set(file.eventId,[]);groups.get(file.eventId).push(file);}
  for(const frames of groups.values())frames.sort((x,y)=>x.frame-y.frame); // 한 후원의 장은 번호 순서로
  const mb=bytes=>(bytes/1048576).toFixed(1)+'MB',time=ms=>new Date(ms).toLocaleString('ko-KR',{hour12:false});
  const usage=data.usage?`<p class="small">보관 중 ${num(data.usage.count)}장 · ${mb(data.usage.bytes)}</p>`:'';
  return usage+[...groups.entries()].map(([eventId,frames])=>{
    const first=frames[0],images=frames.filter(file=>file.kind!=='video'),videos=frames.filter(file=>file.kind==='video');
    const actions=file=>`<a class="button" href="/api/screen-capture/files/${file.id}?download=1" download>저장</a> <button data-action="capture-file-delete" data-id="${file.id}">삭제</button>`;
    // 영상은 브라우저 재생기로 바로 볼 수 있고(태블릿·폰 포함), 사진은 확대해서 볼 수 있습니다.
    const videoHtml=videos.map(file=>`<figure class="capture-video"><video controls preload="metadata" playsinline src="/api/screen-capture/files/${file.id}"></video><figcaption>영상 · ${mb(file.size)}<br>${actions(file)}</figcaption></figure>`).join('');
    const imageHtml=images.map(file=>`<figure><a href="/api/screen-capture/files/${file.id}" target="_blank" rel="noopener"><img src="/api/screen-capture/files/${file.id}" alt="${esc(first.nickname)} ${num(first.amount)}스푼 후원 ${file.frame}번째 화면" loading="lazy" width="160"></a><figcaption>${file.frame}번째 · ${mb(file.size)}<br>${actions(file)}</figcaption></figure>`).join('');
    const zipText=videos.length?`영상${images.length?'+사진 '+images.length+'장':''} ZIP으로 저장`:`${images.length}장 ZIP으로 저장`;
    return `<article class="capture-event"><h3>${esc(first.nickname)} · ${num(first.amount)}스푼${first.amount===0?' (테스트)':''}</h3><p class="small">${esc(time(first.time))} · ${videos.length?'영상 '+videos.length+'개 · ':''}사진 ${images.length}장</p><div class="capture-grid">${videoHtml}${imageHtml}</div><div class="actions"><a class="button" href="/api/screen-capture/zip/${encodeURIComponent(eventId)}" download>${zipText}</a></div></article>`;}).join('');
}
// 서버에 보관된 캡처 목록(/api/screen-capture/files)을 받아 #capture-files 에 captureFilesHtml 결과를 넣습니다. 데모 방에서는 건너뜁니다.
async function loadCaptureFiles(){const box=$('#capture-files');if(!box||room.id==='demo')return;try{const data=await requestJSON('/api/screen-capture/files',undefined,{csrf:session?.csrf||'',timeoutMs:15000});if($('#capture-files'))$('#capture-files').innerHTML=captureFilesHtml(data);}catch(error){if($('#capture-files'))$('#capture-files').innerHTML='<p class="small">캡처 목록을 불러오지 못했습니다: '+esc(error.message)+'</p>';}}

// 운영 체크: 봇이 채팅에서 대화하지 않는 설정이면 이유와 켜는 방법을 보여 줍니다.
function chatCheckRow(s){
 const why=s.botOff?['봇이 꺼져 있어요','채팅에 !봇켜기를 치거나 위 "봇 끄기" 스위치를 끄고 저장하세요.']:s.chatMode==='off'?['봇이 명령어에만 대답해요','"봇 수다"에서 조용히를 누르면 대화와 먼저 말 걸기가 켜져요.']:s.quiet?['조용 모드라 부를 때만 대답해요','먼저 말 걸기와 게임도 쉬어요. 조용 모드를 끄고 저장하면 다시 켜져요.']:null;
 return `<div class="check-row"><span class="status-dot ${why?'warning':''}"></span><div><strong>${why?why[0]:'봇이 채팅에서 대화하는 상태예요'}</strong><p class="small">${why?why[1]:'이름을 부르면 대답하고, 채팅이 조용하면 먼저 말을 걸어요. (채팅: !봇상태)'}</p></div></div>`;
}
// '설정 저장' / '변경 취소' 버튼 줄. 실제 저장은 클릭 처리기의 data-action="save" 에서 합니다.
function saveButton(){return '<div class="actions"><button class="primary" data-action="save">설정 저장</button><span class="small">저장 전 기존 설정은 자동 백업됩니다.</span></div>';}
// 표 HTML 도우미: headers(머리글 배열), rows(이미 <tr>…</tr> 로 만든 문자열 배열).
function table(headers,rows){return `<div class="table-wrap"><table><thead><tr>${headers.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;}
// ── DJ 상태 시작 ── 자리비움·화장실 등 DJ 상태를 버튼으로 정하고, 청취자 대화방·채팅 !상태에 함께 표시합니다.
const DJ_STATUS_BUTTONS=['자리비움','화장실','통화 중','일하는 중','식사 중'];
// 상태가 시작된 시각(since, ms)부터 지금까지 경과 시간을 '12분' 또는 '1시간 5분' 형태로 만듭니다. 60000ms = 1분이며 최소 1분으로 올려 보여 줍니다(0분 방지).
function djStatusAgo(since){const m=Math.max(1,Math.round((Date.now()-since)/60000));return m<60?m+'분':Math.floor(m/60)+'시간'+(m%60?' '+m%60+'분':'');}
// DJ 상태 카드(한 줄 길이 코드): DJ_STATUS_BUTTONS 버튼과 직접 입력칸을 보여 주고, 눌리면 클릭 처리기가 /api/dj-status 로 보냅니다.
// 대시보드 맨 위 "처음 시작" 카드: 메뉴판·퀴즈·게임이 준비됐는지 ✅/⬜로 보여 주고, 빠진 게 있으면 버튼 한 번으로 시작 세트를 채웁니다(서버 /api/quick-setup).
// 이미 만든 메뉴판·퀴즈는 건드리지 않습니다. 모두 준비됐으면 버튼 없이 완료 문구만 보여 줍니다. 채팅의 !빠른설정·!설정점검과 같은 기준입니다.
// 처음 시작 마법사: "한 번에"가 부담스러우면 한 단계씩 누르며 진행합니다. 각 버튼은 data-setup 에 단계 이름을 담고,
// 아래 click 핸들러가 POST /api/setup-step 으로 보냅니다(서버가 백업 후 그 단계만 적용). 값이 필요한 단계(정규시간·말수)는 입력칸/버튼의 값을 함께 보냅니다.
function setupWizard(s,menu,quiz,games){const step=(n,t,ok,body)=>`<div class="check-row"><span class="status-dot ${ok?'':'warning'}"></span><div><strong>${n}. ${t} ${ok?'✅':''}</strong><div class="actions">${body}</div></div></div>`;const level=currentLevel(s);return `<details style="margin-top:12px"><summary>한 단계씩 따라 하기</summary>${step(1,'메뉴판',menu>0,menu>0?'<span class="small">이미 있어요</span>':'<button data-setup="menu">시작용 메뉴판 넣기</button>')}${step(2,'퀴즈',quiz>0,quiz>0?'<span class="small">이미 있어요</span>':'<button data-setup="quiz">퀴즈 12문제 넣기</button>')}${step(3,'게임 켜기',games>=6,games>=6?'<span class="small">모두 켜져 있어요</span>':'<button data-setup="games">꺼진 게임 켜기</button>')}${step(4,'정규시간',!!s.regularSchedule,`<input id="wizSchedule" type="text" maxlength="100" placeholder="예) 매주 월·수·금 밤 10시" value="${esc(s.regularSchedule||'')}"><button data-setup="schedule">저장</button>`)}${step(5,'봇 말수',['조용','보통','활발'].includes(level),['조용','보통','활발'].map(l=>`<button data-setup="talk" data-value="${l}"${level===l?' class="primary"':''}>${l}</button>`).join(''))}</details>`;}
// (위 주석에서 설명한) 대시보드 '처음 시작' 카드 함수. 준비 여부 3가지(메뉴판 menu, 퀴즈 quiz, 게임 6종 games)를 세어 ready 를 정하고 setupWizard 를 안에 넣습니다.
function quickStartPanel(){const s=room.settings||{},menu=Object.keys(s.donationReactions||{}).length,quiz=(s.quizQuestions||[]).length,games=['fishing','odd','rps','dice','numberGuess','quiz'].filter(k=>s[k]).length,ready=menu>0&&quiz>0&&games>=6;const row=(ok,t)=>`<div class="check-row"><span class="status-dot ${ok?'':'warning'}"></span><div><strong>${ok?'✅':'⬜'} ${t}</strong></div></div>`;return card('처음 시작',`<p>${ready?'기본 준비가 모두 끝났어요. 바꾸고 싶은 건 아래 메뉴에서 언제든 고칠 수 있어요.':'버튼 한 번이면 메뉴판·퀴즈·게임이 준비돼요. 이미 만든 건 그대로 두고, 비어 있는 것만 채워요.'}</p>${row(menu>0,'메뉴판 '+menu+'개')}${row(quiz>0,'퀴즈 '+quiz+'문제')}${row(games>=6,'게임 '+games+'/6개 켜짐')}${ready?'':'<div class="actions"><button data-action="quick-setup" class="primary">한 번에 시작하기</button></div>'}${setupWizard(s,menu,quiz,games)}`);}
// DJ 상태 카드 함수(앞쪽 '── DJ 상태 시작 ──' 설명 참고). room.djStatus 가 있으면 '지금 상태: …' 와 경과 시간을, 없으면 '방송 중'을 보여 줍니다.
function djStatusPanel(){const st=room.djStatus;return card('DJ 상태',`<div class="check-row"><span class="status-dot ${st?'warning':''}"></span><div><strong>${st?'지금 상태: '+esc(st.text):'방송 중'}</strong><p class="small">${st?esc(djStatusAgo(st.since))+' 전부터 · 청취자 대화방과 채팅 !상태에 표시됩니다.':'잠시 자리를 비울 때 누르면 청취자에게 알려 줍니다.'}</p></div>${st?'<button class="primary" data-action="dj-status-clear">복귀</button>':''}</div><div class="actions">${DJ_STATUS_BUTTONS.map(t=>`<button data-dj-status="${esc(t)}" ${st?.text===t?'aria-pressed="true" class="primary"':''}>${esc(t)}</button>`).join('')}</div><div class="actions"><label class="field" style="flex:1">직접 입력 (30자 이내)<input id="dj-status-text" maxlength="30" placeholder="예: 편의점 다녀올게요"></label><button data-action="dj-status-custom">상태 표시</button></div><p class="small">채팅에서도 !화장실 · !자리비움 · !통화중 · !일중 · !식사중 · !상태 문구 / !복귀 로 바꿀 수 있습니다. 해제하지 않으면 12시간 뒤 자동으로 사라집니다.</p>`);}
// ── DJ 상태 끝 ──
// ★ 화면 그리기의 중심. room·page 를 읽어 html 문자열을 만들고 마지막에 #content.innerHTML 에 한 번에 넣습니다.
// 페이지마다 if(page===...) 블록이 이어지며(대시보드·게임·상점·신청곡·팬·공지·기록·설정·…), 끝에서 검색 필터·변경 감지·재생 패널·폼 연결(bindForms)을 다시 적용합니다.
// 상태를 바꾼 뒤에는 항상 render()를 다시 부르면 됩니다.
function render(){
 if($('#shared-settings-status'))$('#shared-settings-status').textContent=room.name+' · 방송 설정 v'+(room.settingsRevision||0)+' · 같은 DJ 계정의 PC·모바일 공유 (약 4초마다 확인)';
 $('#page-title').textContent=titles[page];$('#connection').textContent=room.connection;$('#demo-banner').hidden=room.id!=='demo';document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('active',b.dataset.page===page));
 const users=Object.values(room.users),s=room.settings;
 let html='';
 // [dashboard] 방송 대시보드: 통계 카드, 빠른 설정, 신청곡 대기열, 운영 체크, 처음 사용 안내.
 if(page==='dashboard'){
  const stats=[['등록 청취자',users.length,'방송별 독립 프로필'],['누적 애청지수',num(users.reduce((a,u)=>a+affinityScore(u),0)),'청취 시간 + 시간별 채팅 참여'],['대기 신청곡',room.songs.length,'1인 연속 최대 2곡'],['보상 확인 대기',room.special.filter(x=>['pending','policy-pending'].includes(x.status)).length,'전설 물고기 · 황금주사위']];
  const waiting=room.special.filter(x=>['pending','policy-pending'].includes(x.status)).length;
  html=`<div class="dashboard-intro"><div><span class="eyebrow">MY BROADCAST</span><h2>${esc(room.name)}${room.djStatus?` <span class="pill" data-dj-status-badge>DJ ${esc(room.djStatus.text)}</span>`:''}</h2>${room.spoonHandle?`<p class="small">입력한 스푼 아이디 · @${esc(room.spoonHandle)}</p>`:''}<p>${room.id==='demo'?'테스트 공간입니다. 실제 방송에는 전송되지 않아요.':'방송 상태와 자주 쓰는 기능을 한곳에서 관리하세요.'}</p></div><button data-page="${room.id==='demo'?'test':'settings'}" class="primary">${room.id==='demo'?'명령어 테스트하기 →':'방송 연결 관리 →'}</button></div>
  ${card('방송 중에도 봇 호출',`<p>이 DJ 방송에 봇을 연결하거나 다른 DJ에게 호출 링크를 보내세요. 처음 연결하는 DJ는 본인 계정으로 동의해야 합니다.</p><div class="actions"><button data-action="reconnect" class="primary">내 방송에 봇 호출</button><button data-action="copy-invite">다른 DJ 호출 링크 복사</button><button data-action="copy-bot-call">로그인 없는 내 방송 호출 링크</button><a href="/mobile">휴대폰 연결 →</a><a href="/invite" target="_blank" rel="noopener">호출 안내 열기 ↗</a></div>`)}
  ${deskBanner()}
  ${quickStartPanel()}
  <div class="grid stats">${stats.map(([l,v,n],i)=>`<button class="card stat-card" data-page="${['fans','fans','songs','records'][i]}"><span class="small">${l}</span><div class="stat-value">${v}</div><span class="stat-note">${n} <span aria-hidden="true">↗</span></span></button>`).join('')}</div>
  ${djStatusPanel()}
  <div class="grid two"><div class="stack">${card('방송 빠른 설정',`<p class="small">스위치를 바꾼 후 저장해 주세요.</p><label class="field">정규 방송 시간 (청취자가 !정규시간 · "정규시간"이라고 물으면 알려 줘요 · 비워 두면 최근 4주 방송 시간으로 자동)<input data-field="regularSchedule" maxlength="100" value="${esc(s.regularSchedule||'')}" placeholder="예: 매주 월·수·금 밤 10시~12시" aria-label="정규 방송 시간"></label><div class="line"><div><strong>봇 끄기</strong><div class="small">켜면 봇이 방송에서 아무 말도 하지 않아요. 후원·복권 기록은 계속되고, 채팅에 !봇켜기로 다시 켤 수 있어요.</div></div>${toggle('botOff','봇 끄기')}</div><div class="line"><div><strong>조용 모드</strong><div class="small">게임 명령과 자동 안내 응답을 잠시 멈춥니다. 봇을 이름으로 부르면 대답은 해요.</div></div>${toggle('quiet','조용 모드')}</div>${chatLevelButtons(s)}<div class="line"><strong>낚시 게임</strong>${toggle('fishing','낚시')}</div><div class="line"><strong>홀짝 게임</strong>${toggle('odd','홀짝')}</div><div class="line"><strong>신청곡 접수</strong>${toggle('requests','신청곡 접수')}</div>${saveButton()}`)}
  ${card('신청곡 대기열',(room.current?`<span class="pill">현재곡</span><h3 class="current-song">${esc(room.current.title)}</h3><p class="small">${esc(room.current.name)}님의 신청곡</p>`:empty('현재 재생 중인 곡이 없습니다.'))+(room.songs.length?`<p>다음 곡: <strong>${esc(room.songs[0].title)}</strong></p>`:''),'<button data-page="songs">대기열 관리 →</button>')}</div>
  <div class="stack">${card('운영 체크',`<div class="check-row"><span class="status-dot ${s.quiet?'warning':''}"></span><div><strong>${s.quiet?'조용 모드가 켜져 있어요':'게임 응답이 가능한 상태예요'}</strong><p class="small">${s.quiet?'게임과 자동 안내를 다시 시작하려면 조용 모드를 꺼 주세요.':'각 게임을 켜고 저장하면 청취자가 이용할 수 있어요.'}</p></div></div>${chatCheckRow(s)}<div class="check-row"><span class="status-dot ${waiting?'warning':''}"></span><div><strong>확인 대기 보상 ${waiting}건</strong><p class="small">전설 물고기와 황금주사위 보상을 확인하세요.</p></div><button data-page="records">확인</button></div><div class="check-row"><span class="status-dot"></span><div><strong>명령어 대기 ${s.cooldown}초</strong><p class="small">방송 전체 응답 간격은 ${s.responseGap}초입니다.</p></div><button data-page="settings">변경</button></div>`)}
  ${card('처음 사용하는 분께',`<ol class="steps"><li><span>1</span><div><strong>명령어를 먼저 확인하세요</strong><p>청취자가 쓰는 명령과 DJ 전용 명령을 모았습니다.</p><button data-page="help">명령어 안내 →</button></div></li><li><span>2</span><div><strong>게임과 보상 정책을 정하세요</strong><p>게임은 기본 OFF입니다. 물고기와 황금주사위 정책을 확인하세요.</p><button data-page="games">게임 설정 →</button></div></li></ol>`)}
  <details class="card"><summary>일일 한도와 미확정 정책</summary><p class="small">낚시 20만 EXP·20만 PT / 홀짝·주사위 대결·슬롯 합산 이익 50만 PT / 전체 게임 보상 100만 PT</p><ul class="list">${s.pending.map(p=>`<li>${esc(p)}</li>`).join('')}</ul></details></div></div>`;

 }
 // [games] 게임 설정: 낚시·룰렛·채팅왕·대결·복권 등. 아래 긴 줄은 card()/toggle()/field() 호출의 연속입니다.
 if(page==='games')html=`<div class="grid two">${card('낚시',`${toggle('fishing','낚시 사용')}${fishingWhoField()}<p class="small">1회 60 EXP · 2배 적용 시 120 EXP / 하루 최대 20만 EXP</p><p class="small">낚시 행운 보너스는 고급 이상 물고기(황금주사위 제외)의 확률을 (1 + 보너스%)배로 늘려 PT를 더 많이 주는 물고기가 자주 나오게 합니다. 0이면 보너스 없음. ${fishOddsLine()}</p><div class="fields">${field('꽝 확률 (%)','miss')}${field('낚시 행운 보너스 (%)','fishingLuck')}${field('명령어 대기시간 (초)','cooldown')}</div><label class="field">물고기 보상 방식<select data-field="payout"><option value="random" ${s.payout==='random'?'selected':''}>범위 내 무작위 (임시 기본값)</option><option value="fixed" ${s.payout==='fixed'?'selected':''}>물고기 최소 PT를 고정 단가로 사용</option></select></label><label class="field">황금주사위 한도 정책<select data-field="goldenPolicy"><option value="pending" ${s.goldenPolicy==='pending'?'selected':''}>미정 — 자동으로 굴리고 보상은 보류</option><option value="fishing" ${s.goldenPolicy==='fishing'?'selected':''}>낚시 20만 + 전체 100만 한도 적용</option><option value="special" ${s.goldenPolicy==='special'?'selected':''}>전체 100만 한도만 적용</option></select></label><div class="note">꽝은 현재 EXP만 지급합니다. 확률 UP 사용 시 낚시 성공 중 희귀 이상 70%·미만 30%로 배분합니다.</div>`)}${card('홀짝',`${toggle('odd','홀짝 사용')}<p class="small">!홀 20000 / !짝 20000 · 성공 시 원금 포함 2배 반환</p><div class="fields">${field('최소 베팅 PT (임시)','betMin')}${field('최대 베팅 PT (임시)','betMax')}</div><div class="line"><span>기본 확률</span><strong>홀 50% · 짝 50%</strong></div><div class="line"><span>아이템 적용</span><strong>홀 65% · 짝 35%</strong></div><div class="note">일일 한도는 원금 제외 당첨 이익의 합계입니다. 패배해도 누적 이익은 줄지 않습니다. 남은 한도보다 큰 베팅은 차단합니다.</div><p class="small">미니게임 주사위는 별도로 켤 수 있으며 PT·EXP 정산은 없습니다. 황금주사위를 낚으면 보상 주사위가 자동으로 굴러갑니다.</p>`)}</div><div class="card" style="margin-top:20px"><div class="section-head"><h2>물고기 도감 설정</h2><button data-action="add-fish">+ 물고기 추가</button></div><p class="small">기본 목록·가중치는 예시입니다. 일반/고급/희귀/영웅/전설 PT 범위는 합의한 범위로 검증됩니다.</p>${fishTable()}${saveButton()}</div>`;
 if(page==='games')html+=roulettePanel()+chatRacePanel()+battlePanel()+lotteryRewardPanel()+card('청취 시간 · 복권 자동 지급',`${toggle('listenRewards','청취 자동 보상 사용')}${toggle('affinityNotices','자체 애청지수 상승 안내 (5분 간격)')}${field('복권 지급 간격 (분)','listenMinutes')}${field('매회 지급 복권 (장)','listenTickets')}${field('하루 지급 한도 (장)','listenDailyCap')}<p class="small">5분마다 증가분과 누적 자체 지수를 점수로 안내합니다. 공식 온도는 !애청온도 또는 !온도로 조회합니다. 복권 일일 한도 도달 후에도 상승 안내는 계속합니다. 1분 간격 청취자 목록으로 접속 시간을 추정합니다. 확인된 청취 1분마다 애청지수 1점, 매시간 첫 채팅에 5점이 쌓이며 스푼 공식 애청온도와는 별개입니다. 서버 중단·목록 확인 실패 시간은 적립하지 않습니다.</p><p class="small">${esc(room.listeningStatus||'listeners.read 권한으로 스푼 연결이 필요합니다.')}</p>${saveButton()}`);
 if(page==='games')html=deskBanner()+extraUI.miniGames(s)+html;
 if(page==='desk')html=deskView(room);
 // [shop] 아이템 상점: 상품 가격·재고·판매 여부. (그린 뒤 아래쪽에서 상품 카드마다 표시 이름 입력칸을 추가로 끼워 넣음)
 if(page==='shop')html=`<p class="muted">경험치는 쌓이고, 포인트는 즐거움이 됩니다. 모든 효과는 20분간 개인에게 적용돼요.</p><div class="grid three">${s.items.map((i,index)=>card(i.name,`<div class="item-icon">${['♧','×2','◐'][index]}</div><p class="small">${['낚시 성공 시 희귀 등급 이상 70%. 꽝 확률 유지.','낚싯대 던지기 60 → 120 EXP. 일일 한도 유지.','홀짝 결과를 홀 65% · 짝 35%로 적용.'][index]}</p>${field('가격 (PT)',`item-${i.id}`,i.price)}<label class="switch"><input data-item-enabled="${i.id}" type="checkbox" ${i.enabled?'checked':''}>판매 중</label><div class="line"><span>지속시간</span><strong>20분</strong></div>`)).join('')}</div><div class="note">같은 효과 재사용 시 배율 대신 시간이 연장됩니다. ${s.pauseItems?'관련 게임 OFF·조용 모드·방송 미연결 동안 아이템 시간이 일시정지됩니다.':'현재 설정에서는 게임 OFF·방송 종료 중에도 시간이 흐릅니다. 운영 설정에서 일시정지를 켤 수 있습니다.'} 홀짝 EXP 2배는 EXP 획득 경로와 맞지 않아 미제공 상태입니다.</div>${saveButton()}`;
 // [songs] 신청곡 관리: 접수 설정, 현재곡, 대기열, 완료된 곡.
 if(page==='songs')html=`<div class="grid two">${card('신청곡 접수',`${toggle('requests','신청곡 받기')}<div class="line"><strong>연속 신청</strong><span>같은 청취자 최대 2곡</span></div><p class="small">다른 청취자의 신청이 들어오면 다시 신청할 수 있습니다.</p>${toggle('duplicateSongs','같은 곡 중복 허용')}${field('1인당 대기열 보유 한도 (임시)','requestMax')}${saveButton()}`)}${card('현재 재생 중',room.current?`<h2>${esc(room.current.title)}</h2><p class="small">신청: ${esc(room.current.name)}</p><button data-link-song="${esc(room.current.id)}">영상 연결·변경</button> <a href="https://www.youtube.com/results?search_query=${encodeURIComponent(room.current.title)}" target="_blank" rel="noopener noreferrer">YouTube 검색 ↗</a>`:empty('현재곡이 없습니다.'),`<button data-action="song-finish" ${room.current?'':'disabled'}>완료</button>`)}</div><div class="card" style="margin-top:20px"><div class="section-head"><h2>신청곡 대기열 <span class="count">${room.songs.length}</span></h2><button class="primary" data-action="song-next" ${room.songs.length?'':'disabled'}>다음 곡을 현재곡으로 →</button></div>${room.songs.length?table(['순서','곡명','신청자','관리'],room.songs.map((x,i)=>`<tr><td>${i+1}</td><td>${esc(x.title)}<br><span class="small">${songVideoId(x)?'YouTube 재생 가능':'제목 검색 또는 영상 링크 연결 필요'}</span></td><td>${esc(x.name)}</td><td><div class="queue-actions"><button class="primary" data-play-song="${esc(x.id)}">이 곡 재생</button><button data-link-song="${esc(x.id)}">영상 연결</button><a href="https://www.youtube.com/results?search_query=${encodeURIComponent(x.title)}" target="_blank" rel="noopener noreferrer">YouTube 검색 ↗</a><button data-move-song="${esc(x.id)}" data-direction="-1" aria-label="${esc(x.title)} 위로" ${i===0?'disabled':''}>↑</button><button data-move-song="${esc(x.id)}" data-direction="1" aria-label="${esc(x.title)} 아래로" ${i===room.songs.length-1?'disabled':''}>↓</button><button data-remove-song="${esc(x.id)}">삭제</button></div></td></tr>`)):empty('신청곡이 들어오면 여기에 표시됩니다.')}${room.songUndo&&room.songUndo.expires>Date.now()?'<div class="note">마지막으로 삭제한 곡을 5분 이내에 복원할 수 있습니다. 대기열이 바뀌면 취소됩니다. <button data-action="song-undo">삭제 되돌리기</button></div>':''}<p class="small">이전곡: ${esc(room.previous?.title||'이전에 재생한 곡이 없습니다.')} </p><p class="small">DJ의 !이전곡·!다음곡은 재생할 곡을 선택합니다. !재생으로 시작하고 !멈춤으로 정지합니다. !삭제 → 번호 입력 또는 !삭제 2로 삭제합니다. !이전곡 삭제·!다음곡 삭제 뒤에는 가수·곡명을 입력하세요. 청취자는 곡 정보만 조회합니다. YouTube 링크는 !신청곡 https://youtu.be/영상ID 형식으로 신청할 수 있습니다. 멜론·스포티파이·애플뮤직·지니·벅스 곡 링크로 신청하면 곡 정보를 읽어 YouTube에서 같은 곡을 찾아 재생합니다. 재생 시작은 상단 플레이어를 사용하세요. 제목만 신청한 곡은 영상 연결 버튼으로 링크를 붙여넣으세요. 서버에 YouTube 검색 키가 있으면 제목을 자동 검색합니다.</p></div>`;
 if(page==='songs')html+=card('완료된 신청곡',room.songHistory?.length?table(['곡명','신청자','완료 시각','관리'],room.songHistory.map(song=>`<tr><td>${esc(song.title)}</td><td>${esc(song.name)}</td><td>${new Date(song.completedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})}</td><td><button data-remove-song="${esc(song.id)}">삭제</button></td></tr>`)):empty('재생이 끝나거나 다른 곡으로 넘어가면 완료 목록에 남습니다.'));
 // [fans] 청취자·팬랭킹: 온도 순위, 수동 지급·회수, 청취자 표, 킵(보관) 기록.
 if(page==='fans'){
  const sorted=temperatureRank(room.users);
  html=djRankPanel()+card('공식 온도 수신 안내','<p>스푼이 입장 이벤트로 제공한 애청온도를 그대로 표시합니다. 입장 후 변동이 계속 갱신되는 값은 아니며, 수신한 온도가 높은 순서로 표시합니다(스푼 공식 랭킹 아님). 미수신·미제공은 0도로 간주하지 않습니다. events.presence 권한과 봇 매니저 지정이 필요합니다. !애청온도 · !온도로 본인 값을 확인할 수 있습니다.</p>')+searchBox('fans','닉네임 또는 고유 ID 검색')+card('청취자 · 스푼 애청온도',sorted.length?table(['표시 순서','청취자 / ID','스푼 애청온도 · 마지막 입장값','자체 애청지수','레벨','EXP','PT','복권'],sorted.map((u,i)=>`<tr data-search="${esc(u.name+' '+u.id)}"><td>${i+1}</td><td>${esc(u.name)}<br><span class="small mono">${esc(u.id)}</span></td><td>${esc(temperatureLabel(u))}<br><span class="small">${temperatureReceivedTime(u)?'수신 '+esc(temperatureReceivedTime(u)):'입장 이벤트 미수신'}</span></td><td>${num(affinityScore(u))}점<br><span class="small">청취 ${Math.floor((u.listeningMs||0)/60000)}분 · 채팅 ${u.chatAffinityPoints||0}점</span></td><td><strong>Lv.${Math.floor(u.exp/s.levelStep)+1}</strong><progress class="exp-progress compact" value="${u.exp%s.levelStep}" max="${s.levelStep}" aria-label="${esc(u.name)} 레벨 진행도"></progress></td><td>${num(u.exp)}</td><td>${num(u.pt)}</td><td>${num(u.tickets)}</td></tr>`)):empty('!내정보를 입력하면 청취자 프로필이 자동으로 만들어집니다.'));
  html+=`<div class="grid two" style="margin-top:20px">${card('DJ 수동 지급 · 회수',`<p class="small">수동 PT 지급은 일일 획득 한도 집계에서 제외됩니다. 복권은 양수로 지급, 음수로 회수하며 0은 변경하지 않습니다. 정수로 입력하세요. 전체 지급은 복권만, 1~1,000장 범위의 양수만 가능합니다.</p><form id="grant-form"><label class="field">닉네임·ID·연결한 @스푼아이디·이메일 (입력 시 우선 사용)<input name="target" maxlength="254" autocomplete="off" placeholder="@닉네임 일부 또는 연결한 @스푼아이디·이메일"></label>${userSelect(users)}<label class="field">종류<select name="kind"><option value="pt">PT</option><option value="tickets">복권</option></select></label><label class="field">수량<input name="amount" type="number" required></label><label class="field">사유<input name="reason" required maxlength="200"></label><label class="switch"><input type="checkbox" name="all">등록된 청취자 전체에게 복권 지급 (체크하면 위의 청취자 선택은 무시됩니다)</label><button class="primary" ${users.length?'':'disabled'}>지급 / 회수</button></form>`)}${card('보유 킵 관리',`<p class="small">유효기간: ${keepExpiryLabel()} · 다음 달 1일 00:00 초기화. 같은 보상은 수량으로 정리하며 사용 완료·취소 내역은 아래에 보관합니다. 청취자도 !킵 사용 번호 / !킵 취소로 이용할 수 있습니다.</p><form id="keep-form">${userSelect(users)}<label class="field">보상 이름<input name="text" required maxlength="100"></label><button ${users.length?'':'disabled'}>킵 등록</button></form><div style="margin-top:15px">${users.flatMap(u=>groupKeeps(u.keeps).map(k=>`<div class="line"><span>${esc(u.name)} · ${esc(k.name)} <strong>×${k.count}</strong></span><button data-keep-user="${esc(u.id)}" data-keep-name="${esc(k.name)}" data-keep-count="${k.count}">1개 사용</button></div>`)).join('')||empty('보유 중인 킵이 없습니다.')}</div>`)}</div>`;
 }
 if(page==='fans')html+=card('계정 ID·이메일 비공개 연결',`<p class="small">스푼 공식 API는 이메일·계정 태그를 제공하지 않습니다. DJ가 확인한 정보를 한 번 연결하면 닉네임·ID·등록한 이메일로 지급할 수 있습니다. 이메일은 원문을 저장하거나 표시하지 않습니다. 채팅에 개인정보를 입력하기보다는 이 관리 화면에서 지급하세요.</p><form id="identity-form">${userSelect(users)}<label class="field">추가 계정 ID<input name="alias" maxlength="100" autocomplete="off"></label><label class="field">연결할 이메일<input name="email" type="email" maxlength="254" autocomplete="off"></label><div class="actions"><button class="primary" type="submit" value="set">비공개 연결 저장</button><button type="submit" value="clear">선택 청취자 연결 해제</button></div></form><p class="small">${users.map(user=>`${esc(user.name)}: ${user.accountAlias?'ID 연결 ':''}${user.emailAlias?'이메일 연결됨':''}`).filter(line=>/연결/.test(line)).join(' / ')||'아직 연결한 정보가 없습니다.'}</p>`)+keepHistoryPanel(users);
 // [notices] 공지·자동 안내: 충전 안내 문구, 공지 표, 후원 메뉴판 등.
 if(page==='notices')html=card('스푼 충전 안내 · !스푼',`${field('충전 안내 문구 (최종 응답 200자 이내)','spoonNotice',s.spoonNotice,'text')}<p><a href="${spoonChargeUrl(session.chargeRegion||'kr')}" target="_blank" rel="noopener noreferrer" class="charge-link">공식 스푼 충전창 열기 ↗</a></p><p class="small">!스푼 입력 시 안내와 공식 충전 링크를 함께 보냅니다. 청취자·DJ 모두 링크를 눌러 이동할 수 있습니다. 봇이 모바일 앱이나 웹 화면을 자동으로 열거나 /스푼을 대신 실행하지는 않습니다. 할인 조건·최종 결제 금액은 공식 화면에서 확인하세요.</p>${saveButton()}`)+card('프로그램 소개 · 10분 자동 안내',`${toggle('introEnabled','프로그램 소개 안내 사용')}${field('소개 멘트 (200자 이내)','introText',s.introText,'text')}<p class="small">방송 연결 후 10분부터 전송합니다. 조용 모드·방송 종료 시 보내지 않으며, 전송 성공 시점부터 다음 10분을 계산합니다.</p>${saveButton()}`)+card('좋아요 자동 인사',`${toggle('likeGreetingEnabled','무료 좋아요 인사 사용')}${field('인사 문구 — {name}, {amount} 사용 가능','likeGreeting',s.likeGreeting,'text')}<p class="small">같은 청취자에게 10분에 한 번 인사합니다. 조용 모드와 전체 응답 간격을 지키며, 실제 연동에는 events.like 권한으로 스푼 계정 재연결이 필요합니다.</p>${saveButton()}`)+`<div class="grid two">${card('방송 안내',`${field('!공지 문구','notice',s.notice,'text')}${field('입장 인사 — {name} 사용 가능','welcome',s.welcome,'text')}${toggle('smartWelcome','상황에 맞는 입장 인사 (첫 방문 · 오랜만 · 10/30/50/100번째 방문)')}${toggle('hitRunEnabled','인사 없이 바로 나간 청취자 기록 (대시보드에만 표시)')}${field('입장 후 몇 분 안에 나가면 기록 (1~30분)','hitRunMinutes')}${field('후원 반응 — {name}, {amount} 사용 가능','donation',s.donation,'text')}<p class="small">입장 인사는 봇 매니저 지정이 필요합니다. 방송 연결 중 같은 청취자의 재입장은 중복 환영하지 않습니다.</p>`)}${card('플레이리스트 공지 초안',`${toggle('playlistMode','플레이리스트 모드')}${field('방송 제목','playlistTitle',s.playlistTitle,'text')}<button data-action="draft">현재 설정으로 공지 초안 만들기</button><label class="field" style="margin-top:15px">생성된 초안<textarea id="draft" rows="4" placeholder="제목과 신청곡 접수 여부로 안내 문구를 만듭니다."></textarea></label><button data-action="add-draft">초안을 10분 자동 안내로 추가</button>`)}</div>${menuBoardPanel()}${donationDonorTicketPanel()}${donationTicketPanel()}${donationExpPanel()}<div class="card" style="margin-top:20px"><div class="section-head"><h2>자동 안내</h2><button data-action="add-notice">+ 안내 추가</button></div>${noticeTable()}${saveButton()}</div>`+hitRunPanel();
 // [records] 기록·보상 관리: 오늘의 기록, 특별 보상 대기, 캡처·운영 로그.
 if(page==='records'){
  const today=new Date(Date.now()+9*3600000).toISOString().slice(0,10),ach=room.achievers.filter(a=>a.day===today);
  html=searchBox('records','청취자, 기록 종류, 내역 검색')+`<div class="grid two">${card('오늘의 100만 PT 달성자',ach.length?ach.map((a,i)=>`<div class="line"><span>${i+1}. ${esc(a.name)}</span><span class="small">${new Date(a.time).toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul'})}</span></div>`).join(''):empty('아직 달성자가 없습니다.'))}${card('전설 특별 보상 · 확인 대기',room.special.filter(x=>['pending','policy-pending'].includes(x.status)).map(x=>`<div class="line"><div><strong>${esc(x.name)} (@${esc(x.user)}) · ${esc(x.fish)}</strong><div class="small">${esc(x.day)} ${x.die?`/ ${num(x.base)} × ${x.die} = ${num(x.amount)} PT`:''}</div></div><div class="inline"><button data-special="${esc(x.id)}" data-amount="${x.amount}">지급</button><button data-reject="${esc(x.id)}">제외</button></div></div>`).join('')||empty('확인할 보상이 없습니다.'))}</div><div class="card" style="margin-top:20px"><div class="section-head"><h2>지급 · 구매 · 사용 기록</h2></div>${table(['시간 (한국)','청취자','종류','내역'],room.logs.map(l=>`<tr data-search="${esc((room.users[l.user]?.name||l.user)+' '+l.user+' '+(logNames[l.type]||l.type)+' '+JSON.stringify(l.data))}"><td>${new Date(l.time).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})}</td><td>${esc(room.users[l.user]?.name||l.user)}${room.users[l.user]?`<div class="small mono">@${esc(l.user)}</div>`:''}</td><td>${esc(logNames[l.type]||l.type)}</td><td>${logDetail(l)}</td></tr>`))}</div>`;
 }
 if(page==='records')html=screenCapturePanel()+botVolumePanel()+donationPanel()+commandUsagePanel()+opsLogPanel()+html;
 // [settings] 운영·백업: 운영 설정, 봇 프로필·계정, 운영 점검(diagnostics), 백업·복원.
 if(page==='settings')html=`<div class="grid two">${card('운영 설정',`${field('방송 표시 이름','roomName',room.name,'text')}${field('개인별 명령어 대기시간 (초)','cooldown')}${field('방송 전체 응답 최소 간격 (초)','responseGap')}${field('레벨당 필요 EXP (임시)','levelStep')}${toggle('attendance','출석 ON — 하루 복권 20장')}${toggle('pauseItems','아이템 시간 일시정지 — 게임 OFF·방송 종료·조용 모드')}<p class="small">이 설정을 켜면 관련 게임을 쓸 수 있는 동안만 효과 시간이 줄어듭니다. 기존 운영과의 호환을 위해 기본 OFF입니다.</p><label class="field" style="margin-top:15px">금칙어 — 한 줄에 하나<textarea id="banned" rows="3">${esc(s.bannedWords.join('\n'))}</textarea></label><p class="small">금칙어는 감지·기록하며 해당 명령은 처리하지 않습니다. 공식 봇 API에 채팅 삭제·강퇴 기능이 없어 스푼에서 직접 조치해야 합니다. 기록 메뉴에서 banned-word로 검색하세요.</p>${saveButton()}`)}${card('백업 · 복원',`<p class="small">물고기·상점·방송 설정만 복원합니다. 청취자의 잔액이나 EXP는 변경하지 않습니다.</p><button data-action="backup">지금 설정 백업</button><div style="margin-top:18px">${room.backups.map(b=>`<div class="line"><span class="small">${new Date(b.time).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})} · <strong>${esc(b.reason||'자동 백업')}</strong></span><button data-restore="${esc(b.id)}">복원</button></div>`).join('')||empty('설정을 저장하면 자동 백업됩니다.')}</div>`)}</div><div class="card" style="margin-top:20px"><h2>스푼 연결 · 월간 순위</h2><p class="small">넥스트초이스 월 순위 API는 확인되지 않아 DJ가 직접 등록합니다. 지난달 순위는 이번 달에 표시하지 않습니다.</p><div class="fields">${field('이번 달 순위','monthlyRank',s.monthlyRank,'text')}${field('순위 기준 월','monthlyRankMonth',s.monthlyRankMonth||new Date(Date.now()+9*3600000).toISOString().slice(0,7),'month')}</div><div class="actions"><button data-action="save" class="primary">설정 저장</button><button data-action="reconnect">내 방송에 봇 호출</button><a href="/invite" target="_blank" rel="noopener">다른 DJ 호출 안내 ↗</a></div><form class="actions" method="get" action="/oauth/start"><label>스푼 @아이디 (선택) <input name="handle" value="${esc(room.spoonHandle||'')}" placeholder="@spoon_id" maxlength="101" autocomplete="username" spellcheck="false"></label><button type="submit">스푼 계정 연결 ↗</button></form></div>`;
 if(page==='settings')html=botProfilePanel(room,esc)+(room.id==='demo'?'':botAccountPanel(room,esc,location.origin))+speechPanel()+planPanel()+html+operationsPanel(room,esc);
 if(page==='settings')html=card('방송 운영 준비 점검',`<div id="diagnostics-panel">${diagnosticsHTML(diagnostics,esc)}</div>`)+html;
 // 방송 오버레이는 OBS 브라우저 소스에 붙일 비밀 링크를 관리합니다. 입력한 링크는 발급 직후에만 이 화면에 표시합니다.
 if(page==='settings')html+=broadcastOverlayPanel(room);
 // 나머지 화면은 extra-ui.mjs(자동채팅·음성), 아래 workspace 함수(테스트·도움말), community.mjs(채팅·생활·AI)가 그립니다.
 if(page==='autoChat')html=extraUI.autoChat(room.settings);
 if(page==='voice')html=extraUI.voice(voiceInbox);
 if(page==='test')html=testWorkspace();
 if(page==='help')html=helpWorkspace();
 if(page==='fans'||page==='records')html='<div class="actions">'+deskLink('give','복권·후원 룰렛권 지급')+'</div>'+html;
 if(page==='notices'||page==='autoChat')html='<div class="actions">'+deskLink('welcome','입장·첫 채팅·퇴장·새 팬 인사')+'</div>'+html;
 if(page==='chat'||page==='lifestyle'||page==='ai')html='<section id="community-panel"></section>';
 // 완성된 html 을 한 번에 화면에 넣습니다. 이후 줄들은 제목·메뉴 표시·재생 패널·폼 이벤트를 현재 화면에 맞게 갱신합니다.
 $('#content').innerHTML=html;decorateStats(page);if(page==='records')void loadCaptureFiles();if(page==='chat'||page==='lifestyle'||page==='ai')mountCommunity($('#community-panel'),{page,api,botProfile:{name:room.settings.chatName,avatar:room.botAvatar}});
 activeDesk=page==='desk'?mountDesk($('.live-desk'),room,{api,toast,dirty:setDirty,initial:deskPane,onPane:p=>{deskPane=p;}}):null;
 $('#page-description').textContent=descriptions[page]||'';
 document.querySelector('nav [data-page="test"]').hidden=room.id!=='demo';
 document.querySelectorAll('nav button').forEach(b=>{if(b.dataset.page===page)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
 updateDirty();applyFilter();
 if(page==='shop')document.querySelectorAll('.grid.three .card').forEach((card,index)=>{
  const item=s.items[index];
  card.querySelector('.item-icon').insertAdjacentHTML('afterend',field('상품 표시 이름',`name-${item.id}`,item.name,'text')+field('남은 재고 — 비우면 무제한',`stock-${item.id}`,item.stock??'','number'));
 });
 $('#playback-panel').hidden=page!=='songs'&&!playback.running&&!youtube.player&&!room.current&&!room.songs.length&&!room.songSelection;$('#playback-song').textContent=room.songSelection?`선택한 곡: ${room.songSelection.title} · 재생 시작을 누르세요.`:room.current?`현재곡: ${room.current.title}`:'현재곡이 없습니다.';
 $('#playback-setup').textContent=(!playback.running?'자동재생 설정을 켜두면 새 신청곡의 재생을 시도합니다. 최초 재생이 차단되거나 일시정지한 경우 재생 시작을 눌러 주세요. ':'')+(session.youtubeSearchConfigured?'곡 제목 자동 검색이 설정되어 있습니다. 재생할 곡을 선택하세요.':'영상 링크 신청은 바로 재생할 수 있습니다. 제목만 입력한 새 곡은 YouTube 검색 후 영상 연결을 눌러 주세요. 한 번 연결한 제목은 기억합니다. 모든 제목 자동 검색에는 서버 검색 키가 필요합니다.');
 const watchId=songVideoId(room.current||room.songs[0]);$('#playback-watch').hidden=!watchId;if(watchId)$('#playback-watch').href='https://www.youtube.com/watch?v='+watchId;
 bindForms();if(page==='test'){renderChats();$('#test-dj').checked=testIdentity.dj;updateTestReadiness();}
}
// 낚시 물고기 목록 표(이름·등급·가중치·cm·PT 범위). 줄마다 data-fish-row 로 collect()가 거둡니다.
function fishTable(){return table(['이름','등급','가중치','최소 cm','최대 cm','최소 PT','최대 PT','황금주사위',''],room.settings.fish.map((f,i)=>`<tr data-fish-row="${i}"><td><input class="name-input" data-fish="name" value="${esc(f.name)}" aria-label="물고기 이름"></td><td><select data-fish="rarity">${rarities.map((r,j)=>`<option value="${j}" ${f.rarity===j?'selected':''}>${r}</option>`).join('')}</select></td>${['weight','minSize','maxSize','minPt','maxPt'].map(k=>`<td><input type="number" data-fish="${k}" value="${f[k]}" aria-label="${k}"></td>`).join('')}<td><input type="checkbox" data-fish="golden" ${f.golden?'checked':''} aria-label="황금주사위 자동 굴리기"></td><td><button data-delete-fish="${i}">삭제</button></td></tr>`));}
// 자동 공지 표(사용·간격·문구 200자 이내). data-notice-row 로 거둡니다.
function noticeTable(){return table(['사용','간격 (분)','문구 (200자 이내)',''],room.settings.announcements.map((a,i)=>`<tr data-notice-row="${i}"><td><input type="checkbox" data-notice="enabled" ${a.enabled?'checked':''} aria-label="안내 사용"></td><td><input data-notice="minutes" type="number" value="${a.minutes}" aria-label="간격"></td><td><input data-notice="text" value="${esc(a.text)}" maxlength="200" style="max-width:none;width:100%;min-width:240px" aria-label="안내 문구"></td><td><button data-delete-notice="${i}">삭제</button></td></tr>`));}
// 청취자 선택 상자 HTML(수동 지급·킵 등 폼에서 사용).
function userSelect(users){return `<label class="field">청취자<select name="user">${users.map(u=>`<option value="${esc(u.id)}">${esc(u.name)} (${esc(u.id)})</option>`).join('')}</select></label>`;}
// 명령어 테스트 입력 카드(고유 ID·닉네임·DJ 여부·메시지·예시 버튼). 보내기는 sendTest()가 합니다. 데모 방에서만 보입니다.
function testPanel(){return card('명령어 테스트',`<div class="fields"><label class="field">고유 ID<input id="test-user" maxlength="100" value="${esc(testIdentity.user)}"></label><label class="field">닉네임<input id="test-name" maxlength="40" value="${esc(testIdentity.name)}"></label></div><label class="switch"><input id="test-dj" type="checkbox">DJ 권한으로 테스트</label><p class="small">${room.settings.gameControlDjOnly?'게임 켜기와 끄기는 DJ 전용입니다.':'기본 게임은 청취자도 !게임 on으로 켤 수 있어요. 끄기는 DJ 전용입니다.'}</p><div id="command-feedback" class="command-feedback" role="status"></div><div class="test-history-head"><span class="small">이 탭의 테스트 대화는 새로고침해도 유지돼요.</span><button type="button" data-action="clear-test">대화 비우기</button></div><div id="chat" class="test-chat"></div><form id="test-form" class="chat-form"><input name="message" placeholder="!내정보 생성" autocomplete="off" required aria-label="테스트 명령어"><button class="primary">전송</button></form>`);}
// 테스트 대화 기록(chats)을 #chat 에 그리고 persistHistory()로 저장합니다.
function renderChats(){persistHistory();const c=$('#chat');if(c){c.innerHTML=chats.map(x=>`<div class="message-row ${x.bot?'bot-row':'user-row'}"><span class="chat-avatar" aria-hidden="true">${x.bot&&room.botAvatar?`<img src="${esc(room.botAvatar)}" alt="" width="28" height="28">`:studioIcon(x.bot?'wave':'fans')}</span><p class="chat-msg ${x.bot?'bot':''}">${x.bot?`<strong>${esc(room.settings.chatName)}</strong><br>`:''}${x.bot?esc(x.text).replace(/https:\/\/billing\.spooncast\.net\/payment\/spoon\?country=(?:kr|jp)(?![a-z])/g,url=>`<a href="${url}" target="_blank" rel="noopener noreferrer" class="charge-link">공식 스푼 충전창 열기 ↗</a>`):esc(x.text)}</p></div>`).join('');c.scrollTop=c.scrollHeight;}}
// ── 후원 메뉴판 시작: 스푼 금액별 리액션 문구를 웹 화면에서 입력합니다 ──
// 입력칸의 스푼 금액을 저장용 이름표(키)로 바꿉니다.
// "010"처럼 앞에 0이 붙은 숫자는 "10"으로 맞추고, 숫자가 아니거나 비어 있으면 입력한 글자를 그대로 둡니다.
// (잘못된 값은 저장하기 전에 menuProblem()이 안내 문구로 알려 줍니다.)
function menuAmountKey(value){
  const text=String(value).trim();
  return /^\d+$/.test(text)?String(Number(text)):text;
}
// 화면에 보이는 메뉴판 줄들을 위에서 아래 순서대로 읽어 [{amount,text}] 목록으로 만듭니다.
function menuRows(){
  return [...document.querySelectorAll('[data-menu-row]')].map(row=>({
    amount:menuAmountKey(row.querySelector('[data-menu=amount]').value),
    text:row.querySelector('[data-menu=text]').value.trim()
  }));
}
// 저장하기 전에 메뉴판 입력값을 검사합니다. 문제가 없으면 빈 문자열, 있으면 사용자에게 보여 줄 안내 문구를 돌려줍니다.
// 서버(core.mjs)도 같은 규칙(최대 50개, 양의 정수 스푼, 1~100자 한 줄)으로 다시 검사합니다.
function menuProblem(){
  // 메뉴판 화면이 열려 있지 않으면 검사할 것이 없습니다.
  if(!$('[data-menu-board]'))return '';
  const rows=menuRows(),seen=new Set();
  if(rows.length>50)return '메뉴판에는 최대 50개까지 등록할 수 있습니다.';
  for(const {amount,text} of rows){
    if(!/^[1-9]\d*$/.test(amount)||!Number.isSafeInteger(Number(amount)))return '스푼 금액은 1 이상의 정수로 입력해 주세요.';
    // 같은 금액이 두 줄이면 하나가 덮어써져 사라지므로 저장 전에 막습니다.
    if(seen.has(amount))return `${amount}스푼이 두 번 이상 입력되어 있습니다. 같은 금액은 한 줄만 남겨 주세요.`;
    seen.add(amount);
    if(!text)return `${amount}스푼의 리액션 문구를 입력해 주세요.`;
    if(text.length>100)return `${amount}스푼의 리액션 문구는 100자 이내로 입력해 주세요.`;
  }
  return '';
}
// "안내" 화면에 보여 줄 메뉴판 카드입니다. 금액이 작은 순서로 한 줄씩 보여 줍니다.
function menuBoardPanel(){
  const entries=Object.entries(room.settings.donationReactions||{}).sort((a,b)=>Number(a[0])-Number(b[0]));
  const rows=entries.map(([amount,text],i)=>`<tr data-menu-row="${i}"><td><input data-menu="amount" type="number" min="1" step="1" value="${esc(amount)}" aria-label="스푼 금액"></td><td><input data-menu="text" value="${esc(text)}" maxlength="100" style="max-width:none;width:100%;min-width:240px" aria-label="리액션 문구"></td><td><button data-delete-menu="${i}">삭제</button></td></tr>`);
  return card('후원 메뉴판 · !메뉴판',`<p>후원받은 스푼 금액별로 채팅에 보낼 리액션 문구를 등록합니다. 후원 금액과 같은 줄이 있으면 그 문구를 보내고, 없으면 위 방송 안내의 &quot;후원 반응&quot; 문구를 보냅니다. 문구에는 {name}(후원자 이름)과 {amount}(스푼 금액)를 쓸 수 있습니다.</p><div data-menu-board>${rows.length?table(['스푼 금액','리액션 문구 (100자 이내)',''],rows):'<p class="small">등록된 메뉴가 없습니다. 아래 &quot;메뉴 추가&quot;를 눌러 시작하세요.</p>'}</div><div class="actions"><button data-action="add-menu">+ 메뉴 추가</button></div><p class="small">최대 50개까지 등록할 수 있고, 같은 금액은 한 번만 쓸 수 있습니다. 채팅의 !메뉴판 명령으로 등록한 항목도 여기에 함께 보입니다.</p><label class="field">메뉴판 제목 (비우면 &quot;후원 메뉴판&quot; · 채팅: !메뉴판 제목 ...)<input data-field="donationMenuTitle" maxlength="40" value="${esc(room.settings.donationMenuTitle||'')}" placeholder="예: 🩷 Spoon Reaction 🩷" aria-label="메뉴판 제목"></label><details class="menu-paste"><summary><strong>한 번에 붙여넣기</strong></summary><p class="small">메뉴판 글을 통째로 붙여 넣으세요. <b>10─ 하트</b>, <b>100 - 노래 1절</b>처럼 금액으로 시작하는 줄은 메뉴가 되고, 맨 위 첫 줄(금액 없는 줄)은 제목이 됩니다.</p><textarea id="menu-paste" rows="8" aria-label="붙여 넣을 메뉴판" placeholder="🩷 Spoon Reaction 🩷&#10;10─ 오이데 오이데🩷&#10;15 ─ 힝구 😭"></textarea><label class="switch"><input type="checkbox" id="menu-paste-replace">기존 메뉴를 지우고 이걸로 바꾸기 (끄면 같은 금액만 바꾸고 나머지는 유지)</label><div class="actions"><button data-action="paste-menu">붙여넣은 내용 적용</button></div></details>${saveButton()}`);
}
// ── 후원 메뉴판 끝 ──
// 낚시 결과에 누가 잡았는지 표시하는 방식을 고르는 선택 상자입니다. (게임 설정의 낚시 카드에 들어갑니다)
function fishingWhoField(){
  const options=[['both','닉네임 + 고유 ID'],['nickname','닉네임만'],['id','고유 ID만'],['off','표시 안 함']];
  return `<label class="field">낚시 결과에 표시할 청취자<select data-field="fishingWho">${options.map(([value,label])=>`<option value="${value}" ${room.settings.fishingWho===value?'selected':''}>${label}</option>`).join('')}</select><span class="small">낚시 결과 맨 앞에 누가 잡았는지 보여 줍니다. 고유 ID는 !복권지급 @고유ID처럼 지급 대상으로도 쓸 수 있습니다.</span></label>`;
}
// 낚시 카드 안에 보여 줄 '현재 등급별 확률' 한 줄입니다. 행운 보너스(고급 이상 물고기 가중치 증가)를 반영해 계산합니다.
function fishOddsLine(){
  const s=room.settings,luck=1+(Number(s.fishingLuck)||0)/100,sums=rarities.map(()=>0);
  let total=0;
  for(const f of s.fish){
    // 고급(등급 1) 이상이고 황금주사위가 아니면 행운 보너스만큼 가중치가 늘어납니다.
    const weight=Math.max(0,Number(f.weight)||0)*(f.rarity>=1&&!f.golden?luck:1);
    if(sums[f.rarity]!==undefined)sums[f.rarity]+=weight;
    total+=weight;
  }
  return `현재 등급별 확률(행운 보너스 반영, 꽝 제외): ${rarities.map((name,i)=>`${name} ${total?(sums[i]/total*100).toFixed(1):'0.0'}%`).join(' · ')}`;
}
// 후원 레벨 보상 설정 카드입니다. 기준 스푼 이상 후원한 청취자에게 EXP를 주어 레벨이 오르게 합니다.
function donationExpPanel(){
  const s=room.settings,step=Number(s.levelStep)||10000;
  return card('후원 레벨 · EXP 보상',`${toggle('donationExpEnabled','기준 스푼 이상 후원하면 후원자에게 EXP 지급 (레벨 상승)')}${field('후원 기준 (스푼 이상, 한 번에)','donationExpMin')}${field('후원 1스푼당 EXP','donationExpPerSpoon')}<p class="small">DJ에게 한 번에 기준 스푼 이상 후원하면 후원자에게 「스푼 수 × 스푼당 EXP」를 지급하고 채팅으로 레벨을 알립니다. 지금 설정: ${s.donationExpEnabled?`${num(s.donationExpMin)}스푼 이상 → ${num(s.donationExpMin*s.donationExpPerSpoon)} EXP부터 (레벨당 ${num(step)} EXP)`:'꺼짐'}. 아직 프로필이 없는 후원자는 프로필이 자동으로 만들어집니다. 같은 후원은 한 번만 지급되고 기록이 남으며, 점수는 !경험치랭킹과 !내정보의 EXP·레벨에 반영됩니다. 방송 연결이 끊긴 사이의 후원은 지급되지 않을 수 있습니다.</p>${saveButton()}`);
}
// 후원자 복권 지급 설정 카드입니다. 기준 스푼 이상 후원한 '후원자 본인'에게 복권을 줍니다.
function donationDonorTicketPanel(){
  const s=room.settings;
  return card('후원 시 복권 · 후원자',`${toggle('donationDonorTicketEnabled','DJ에게 후원하면 후원자에게 복권 지급')}${toggle('donationDonorTicketEvery','후원할 때마다 지급 (스푼 수와 상관없이, 1스푼도 지급)')}${field('후원 기준 (스푼 이상, 한 번에) — 위 「후원할 때마다」를 끄면 적용','donationDonorTicketMin')}${field('지급 복권 (장, 1~1,000)','donationDonorTicketCount')}<p class="small">DJ에게 후원할 때마다 후원자 본인에게 복권을 지급하고 채팅으로 알립니다. 별도의 명령이나 아이디(@) 입력이 필요 없고, 후원 알림의 후원자에게 바로 지급됩니다. 지금 설정: ${s.donationDonorTicketEnabled?(s.donationDonorTicketEvery?`후원할 때마다 ${num(s.donationDonorTicketCount)}장`:`${num(s.donationDonorTicketMin)}스푼 이상 → ${num(s.donationDonorTicketCount)}장`):'꺼짐'}. 아직 프로필이 없는 후원자는 프로필이 자동으로 만들어지고, 같은 후원은 한 번만 지급됩니다. 모든 청취자에게 주려면 아래 「큰 후원 · 복권 전체 지급」을 사용하세요. 방송 연결이 끊긴 사이의 후원은 지급되지 않을 수 있습니다.</p>${saveButton()}`);
}
// 후원 대결 설정 카드입니다. !대결로 참가한 사람들이 정해진 시간 동안 DJ에게 후원한 스푼 합계로 1·2·3등을 겨룹니다.
function battlePanel(){
  const s=room.settings;
  return card('후원 대결 · !대결',`${toggle('battleEnabled','후원 대결 사용')}${field('기본 대결 시간 (분, 1~120)','battleMinutes')}${field('팀 대결 목표 스푼 (먼저 모으는 팀 승리)','battleTargetSpoons')}${field('팀 대결 선물 약속 안내 (스푼, 0이면 안내 없음)','battleTeamGiftSpoons')}${field('승리 팀 후원자 보상 PT (= 1등 PT)','battleFirstPt')}${field('승리 팀 후원자 보상 EXP (= 1등 EXP)','battleFirstExp')}<p class="small">개인 대결 순위 보상: 2등과 3등 · 1등 보상은 위 승리 팀 보상과 같은 값을 씁니다.</p>${field('2등 PT','battleSecondPt')}${field('2등 EXP','battleSecondExp')}${field('3등 PT','battleThirdPt')}${field('3등 EXP','battleThirdExp')}${field('개인 대결 선물 약속 안내 (스푼, 0이면 안내 없음)','battleGiftSpoons')}<p class="small"><b>팀 대결(기본)</b>: DJ가 채팅에 <b>!대결 시작 5</b>(분 생략 시 기본 시간, <b>!대결 시작 5 200</b>처럼 목표 스푼도 정할 수 있어요)를 입력하면 청팀·백팀 대결이 열리고, 청취자는 <b>!대결 청</b> 또는 <b>!대결 백</b>으로 팀을 골라 참가합니다. 참가한 뒤 DJ에게 후원한 스푼이 팀 합계에 더해지고, 목표 스푼(기본 100) 이상을 <b>먼저 모은 팀이 바로 승리</b>합니다(양 팀에 1명 이상 있어야 하고, 후원 전에는 팀을 바꿀 수 있어요). 승리 팀에서 후원한 사람에게 보상 PT·EXP를 주고, 결과에 「진 팀이 이긴 팀에 100스푼 — 직접 전달」 선물 약속이 안내됩니다. 시간이 끝날 때까지 목표에 닿은 팀이 없으면 승부 없음입니다. <b>!대결 현황</b>으로 팀별 스푼을 보고, DJ는 <b>!대결 종료</b> 또는 <b>!대결 취소</b>를 쓸 수 있습니다.</p><p class="small"><b>개인 대결</b>: <b>!대결 개인 시작 5</b>로 열고 <b>!대결</b>로 참가하면, 후원 합계가 큰 순서로 1·2·3등을 정합니다(후원한 참가자 2명 이상일 때만 보상). 지금 설정: ${s.battleEnabled?`${num(s.battleMinutes)}분 · 팀 목표 ${num(s.battleTargetSpoons)}스푼 · 승리 보상 ${num(s.battleFirstPt)}PT+${num(s.battleFirstExp)}EXP`:'꺼짐'}</p><p class="small">※ 봇은 스푼을 대신 보관하거나 사용자끼리 옮길 수 없습니다. 실제 스푼 선물은 결과 채팅의 안내를 보고 참가자끼리 직접 주고받는 약속이며, 봇이 지급을 보장하거나 확인하지 않습니다. 후원 알림을 받지 못한 시간(방송 연결 끊김)의 후원은 합산되지 않습니다.</p>${saveButton()}`);
}
// DJ 랭킹(일라디·월라디) 입력 카드입니다. 스푼이 순위를 API로 알려 주지 않아 DJ가 직접 입력하며, 넥스트초이스 등급은 월라디 순위로 자동 계산합니다.
// 청취자는 채팅에 !랭킹조회(순위·등급)와 !초이스(이번 달 방송일수·시간)를 입력해 봅니다.
function djRankPanel(){
  const s=room.settings,blank=value=>value===null||value===undefined?'':value,progress=room.choiceProgress||{days:0,minutes:0};
  // 스푼 Choice DJ 안내 기준표입니다. (코드의 CHOICE_TIERS와 같은 값이어야 하며 시험으로 확인합니다)
  const tiers=[
    ['Top Choice','1~10위','20일','45시간','70%','1일',['라이브 시 스푼이 선정한 DJ 상단 번들 노출','시그니처 스티커','최초 선정 시 순금 명함 지급','1위 선정 시 순금 숟가락 지급','랭킹 부스터 10개','방송시간 연장 10개','고정매니저+3 30일','퀵메시지+3 30일']],
    ['Star Choice','11~110위','20일','45시간','65%','2일',['라이브 시 스푼이 선정한 DJ 상단 번들 노출','방송시간 연장 5개','고정매니저+3 15일','퀵메시지+3 15일']],
    ['Normal Choice','111~410위','15일','30시간','60%','2일',['방송시간 연장 5개','고정매니저+3 7일','퀵메시지+3 7일']],
  ];
  return card('DJ 랭킹 · 넥스트초이스 등급',`<p>청취자가 채팅에 <b>!랭킹조회</b> 또는 <b>!랭크조회</b>를 입력하면 이 방송 DJ의 <b>일라디·월라디 순위</b>와 <b>이전 등급 → 현재 등급 → 다음 등급까지 남은 등수</b>를 순서대로 보여 줍니다. 스푼이 순위를 자동으로 알려 주지 않아 DJ가 직접 입력하고, 등급은 아래 스푼 공식 기준표대로 <b>월라디 순위로 자동 계산</b>합니다. 비워 두면 미등록으로 안내합니다.</p>${field('일라디 순위 (일간, 최근 24시간 기준)','djRankDaily',blank(s.djRankDaily))}${field('월라디 순위 (월간, 이번 달 1일~어제 누적) — 넥스트초이스 등급 계산에 사용','djRankMonthly',blank(s.djRankMonthly))}${field('지난달 월라디 순위 (이전 등급 표시용)','djRankPrevMonthly',blank(s.djRankPrevMonthly),'number','새 달 순위를 처음 입력하면 이전 달 순위가 자동으로 지난달 값이 됩니다.')}${table(['등급','월간 순위','방송일 수','방송 시간','정산 비율','환전 처리일','혜택'],tiers.map(([name,range,days,hours,settle,payout,benefits])=>`<tr><td>${name}</td><td>${range}</td><td>${days}</td><td>${hours}</td><td>${settle}</td><td>${payout}</td><td>${benefits.join(' · ')}</td></tr>`))}<p class="small">Choice DJ 선정 결과는 매월 1일 오후 6~7시 사이에 갱신되고, 환전 처리일은 영업일 기준입니다. 티어별 조건과 혜택은 스푼의 매월 이벤트 페이지에서 다시 확인하세요. 청취자는 채팅에 <b>!초이스안내</b>로 티어별 정산 비율을 볼 수 있습니다.</p><p class="small">선정 기준(스푼 안내): 전월 기준 라이브 활동을 충족하고 월간 순위 410위 이내이며, 최근 6개월간 제재 이력이 없어야 합니다. 순위는 라이브 중 받은 스푼과 좋아요 수의 합으로 정해집니다. 5분 이상 진행한 라이브만 집계하고, 하루 1시간 이상 방송하면 1일로 인정합니다. 방송 데이터(시간·스푼·좋아요)는 <b>방송을 시작한 날</b>의 기록으로 집계해, 전날 시작해 자정을 넘겨 끝난 방송도 전날 기록입니다.</p><p class="small">스푼의 순위 갱신 시각: 최근 7일·이번 달 순위는 매일 <b>오전 5시경</b> 갱신됩니다. 일간은 최근 24시간, 이번 달은 매월 1일부터 어제까지의 누적 기록이라 오늘 방송은 다음 날 아침에 반영됩니다. 갱신된 뒤 값을 입력하면 정확해요.</p><p class="small">이번 달 방송(봇이 연결된 동안만 집계, 공식 기록과 다를 수 있어요): <b>${num(progress.days)}일 · ${num(Math.floor(progress.minutes/6)/10)}시간</b> — 청취자는 <b>!초이스</b>로 확인합니다.</p><p class="small">방송 중에는 채팅으로도 입력할 수 있습니다(DJ 전용): <code>!랭킹등록 일 12</code> · <code>!랭킹등록 월 45</code> · <code>!랭킹등록 지난달 85</code> · <code>!랭킹등록 초기화</code>. 값을 입력한 날짜·달을 기록해 오래된 값에는 (기준일)이 붙습니다. 입력 기준일: 일라디 ${esc(s.djRankDailyDate||'-')} · 월라디 ${esc(s.djRankMonthlyMonth||'-')} · 지난달 ${esc(s.djRankPrevMonth||'-')}</p>${saveButton()}`);
}
// 지난 방송 요약(방송이 끝날 때 자동 저장)과 최근 도배 제한 기록을 보여 주는 카드입니다. (기록 화면)
// 기록 탭의 "봇 말수" 카드: 최근 1시간·24시간 동안 봇이 몇 번 말했는지 종류별로 보여 주고, 시간당 상한(채팅 !봇상한)을 함께 표시합니다.
// 데이터: GET /api/room 의 botStats({hour,day} 각 {total,reply,opener,notice})와 botCap(0이면 상한 없음).
// 기록 탭 "명령어 사용 현황" 카드: 서버가 저장한 날짜별 집계(room.cmdUsage)를 최근 7일로 합산해 인기 TOP10과 아직 안 쓰인 기능을 보여 줍니다. (집계 규칙은 command-usage.mjs 와 같음)
// 설정 탭 "내 플랜" 카드: 지금 플랜과 프로 전용 기능 목록(잠겨 있으면 🔒). 잠금이 꺼져 있으면(기본) "지금은 모두 무료"라고 알려 줍니다. 값은 서버(plans.mjs planSummary)가 계산해 room.plan 으로 줌.
// 설정 탭 "봇 말씨" 카드: 존댓말·반말·반항·섞기·친해지기 버튼. 누르면 바로 적용(POST /api/speech-style). 지금 말씨는 room.speechStyle(없으면 존댓말).
function speechPanel(){const now=room.speechStyle||'존댓말',items=[['존댓말','기본'],['반말','말끝을 반말로'],['반항','퉁명스러운 귀여운 반항'],['섞기','존댓말하다 가끔 반말'],['친해지기','처음엔 존댓말, 1시간 동안 점점 반말']];return card('봇 말씨',`<div class="actions">${items.map(([name])=>`<button type="button" data-speech="${name}" aria-pressed="${now===name}"${now===name?' class="primary"':''}>${name}</button>`).join('')}</div><p class="small">${esc(items.find(x=>x[0]===now)[1])} · 귀여운 말투(!귀염)와 함께 쓸 수 있어요. 채팅에서는 !말씨 (DJ 전용)</p>`);}
// (위 '내 플랜' 설명에 해당하는 함수) 플랜 정보가 없으면 빈 문자열을 돌려줘 카드를 그리지 않습니다. 만료일은 한국 시간대(Asia/Seoul)로 표시하고 7일 이하로 남으면 ⏰ 로 알립니다.
function planPanel(){const p=room.plan;if(!p)return '';const until=p.until?new Date(p.until).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul'})+'까지':'';return card('내 플랜',`<p><strong>${esc(p.name)}</strong>${p.plan==='pro'&&until?' · '+until:''}${p.daysLeft!==null&&p.daysLeft<=7?' · ⏰ '+p.daysLeft+'일 남았어요':''}${p.enforced?'':' · 지금은 모든 기능을 무료로 쓸 수 있어요'}</p>${p.canTrial?'<p class="small">🎁 채팅에서 !플랜 체험 을 치면 프로를 7일 무료로 써 볼 수 있어요 (방마다 1회).</p>':''}<ul>${p.features.map(f=>`<li>${f.locked?'🔒':'✅'} ${esc(f.name)} <span class="small">(프로)</span></li>`).join('')}</ul><p class="small">채팅에서는 !플랜 (DJ 전용). <a href="/studio-guide#reviews">이용 후기와 연장 가능일 보기 →</a></p>`);}
// 기록 탭 "이번 방송 후원" 카드: 스푼 공식 후원 API(donations.read 권한) 결과를 버튼으로 불러와 합계·상위 후원자·스티커별로 보여 줍니다. donationInfo = null(아직 안 불러옴) | {error} | {live:false} | 요약.
function donationPanel(){if(room.id==='demo')return '';const d=donationInfo,rows=list=>list.map(x=>`<tr><td>${esc(x.name)}</td><td>${num(x.amount)} 스푼</td><td>${num(x.count)}회</td></tr>`).join('');let body='<p class="small">스푼 공식 API로 "지금 방송"의 후원을 읽어요(지난 방송은 볼 수 없어요). 읽기만 하고 아무것도 바꾸지 않아요.</p>';if(d?.error)body+=`<p class="small">⚠️ ${esc(d.error)}</p>`;else if(d&&d.live===false)body+='<p>지금 방송 중이 아니에요.</p>';else if(d)body+=`<p><strong>${num(d.total)} 스푼</strong> · ${num(d.count)}회${d.truncated?' · 너무 많아 일부만 집계했어요':''}</p>${d.count?`<h3>상위 후원자</h3><table>${rows(d.donors)}</table><h3>스티커별</h3><table>${rows(d.stickers)}</table>`:''}`;return card('이번 방송 후원',body+'<div class="actions"><button data-action="donation-summary">후원 불러오기</button></div>');}
// (위 '명령어 사용 현황' 설명에 해당) 먼저 프로 전용 잠금 여부를 보고, 아니면 최근 7일 날짜 키(오늘 기준 6일 전부터, 한국 시간 = UTC+9)만 골라 합산합니다. 86400000ms = 1일.
function commandUsagePanel(){if(room.plan?.features.find(f=>f.key==='usage')?.locked)return card('명령어 사용 현황','<p>🔒 프로 플랜 기능이에요. 설정 탭 "내 플랜"에서 확인하세요.</p>');const usage=room.cmdUsage||{},first=new Date(Date.now()+9*3600000-6*86400000).toISOString().slice(0,10),sums={};for(const [day,cmds] of Object.entries(usage)){if(day<first)continue;for(const [c,n] of Object.entries(cmds))sums[c]=(sums[c]||0)+n;}const list=Object.entries(sums).sort((a,b)=>b[1]-a[1]).slice(0,10),total=Object.values(sums).reduce((a,b)=>a+b,0),unused=[['출석','출석'],['신청곡','신청곡'],['퀴즈','퀴즈'],['초성','초성 퀴즈'],['낚시','낚시'],['복권','복권'],['메뉴판','메뉴판'],['운세','운세'],['끝말잇기','끝말잇기']].filter(([c])=>!sums[c]).map(x=>x[1]);return card('명령어 사용 현황',`<p class="small">최근 7일 · 청취자 개인 정보는 저장하지 않고 "어떤 명령이 몇 번"만 셉니다. 채팅에서는 !사용현황 (DJ 전용)</p>${list.length?`<table><tr><th>명령어</th><th>횟수</th></tr>${list.map(([c,n])=>`<tr><td>!${esc(c)}</td><td>${num(n)}회</td></tr>`).join('')}</table><p class="small">총 ${num(total)}회${unused.length?' · 아직 안 쓰인 기능: '+esc(unused.join(', ')):''}</p>`:empty('아직 기록이 없어요. 청취자가 명령어를 쓰면 쌓여요.')}`);}
// '봇 말수' 카드: 서버가 센 봇 발언 통계(room.botStats)를 표로 보여 주고, 시간당 발언 상한(room.botCap, 0 이면 제한 없음)을 안내합니다. 통계가 없으면 카드를 그리지 않습니다.
function botVolumePanel(){const st=room.botStats;if(!st)return '';const cap=Number(room.botCap)||0,row=(label,x)=>`<tr><td>${label}</td><td>${num(x.total)}개</td><td>${num(x.reply)}</td><td>${num(x.opener)}</td><td>${num(x.notice)}</td></tr>`;
return card('봇 말수',`<p class="small">봇이 너무 말이 많다면 채팅에서 DJ가 <strong>!봇상한 20</strong>(한 시간에 20개까지)처럼 정할 수 있어요. 상한이 차면 먼저 말 걸기·끼어들기만 쉬고, 명령어 답과 봇을 부른 말에는 계속 답해요. 지금 상한: <strong>${cap>0?cap+'개/시간':'없음'}</strong></p>${table(['기간','전체','답변','먼저 말 걸기','안내'],[row('최근 1시간',st.hour),row('최근 24시간',st.day)])}`);}
// 운영 로그 화면 조각: '지난 방송 요약'과 도배 기록 등 서버가 남긴 로그(room.broadcastLogs, room.spamLog)를 표로 그립니다. 시각은 한국 시간(UTC+9)으로 'MM/DD HH:mm' 로 맞춥니다.
function opsLogPanel(){
  // stamp: ms -> 'MM/DD HH:mm'. 9시간(9*3600000ms)을 더한 뒤 UTC getter 로 읽어 어느 PC 의 시간대든 한국 시간으로 보이게 합니다. padStart(2,'0') 은 한 자리 숫자 앞에 0 을 채웁니다.
  const stamp=ms=>{const d=new Date(ms+9*3600000),p=v=>String(v).padStart(2,'0');return `${p(d.getUTCMonth()+1)}/${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;};
  const logs=room.broadcastLogs||[],spam=room.spamLog||[];
  return `<div class="grid two">${card('지난 방송 요약',logs.length?table(['방송 시작','시간','신청 · 재생','후원','인기곡 · 출석','마무리 인사'],logs.map(l=>`<tr><td>${esc(stamp(l.start))}</td><td>${num(l.minutes)}분</td><td>${num(l.requests)}곡 · ${num(l.played)}곡</td><td>${num(l.donations)}건 · ${num(l.spoons)}스푼</td><td>${esc(l.topSong||'-')} · ${num(l.attended)}명</td><td class="small">${esc(l.text)}</td></tr>`)):empty('방송이 끝나면 요약이 자동으로 남아요. 채팅에서는 !지난방송 으로도 볼 수 있어요.'))}${card('최근 도배 제한',spam.length?table(['시각','청취자','이유'],spam.map(x=>`<tr><td>${esc(stamp(x.at))}</td><td>${esc(x.name)}<br><span class="small mono">${esc(x.id)}</span></td><td>${esc(x.reason)}</td></tr>`))+'<p class="small">풀어 주려면 채팅에서 !도배해제 닉네임 (또는 !도배해제 전체)을 입력하세요.</p>':empty('도배로 제한된 청취자가 없어요. (기준: 같은 말 5번 또는 5초에 8번)'))}</div>`;
}
// 복권 등수별 보상(EXP·PT)을 정하는 설정 카드입니다. 게임 설정 화면에 보입니다.
function lotteryRewardPanel(){
  return card('복권 등수 · 보상',`<p>복권은 숫자 3개를 고르는 게임입니다. 맞힌 개수에 따라 3개 일치 1등, 2개 일치 2등, 1개 일치 3등, 0개는 꽝입니다. 등수별 EXP·PT를 정하세요. 0으로 두면 그 보상은 지급하지 않습니다.</p>${field('1등 EXP (3개 일치)','lotteryFirstExp')}${field('1등 PT','lotteryFirstPt')}${field('2등 EXP (2개 일치)','lotterySecondExp')}${field('2등 PT','lotterySecondPt')}${field('3등 EXP (1개 일치)','lotteryThirdExp')}${field('3등 PT','lotteryThirdPt')}<p class="small">1장당 확률: 1등 약 1.2% · 2등 약 21.4% · 3등 약 53.6% · 꽝 약 23.8% (숫자 3개를 고르고 당첨 숫자 3개와 비교). 각 값은 0~1,000,000 사이 정수입니다. 복권으로 받는 PT는 일일 PT 획득 한도에 포함하지 않습니다. 변경한 보상은 저장한 뒤 추첨하는 복권부터 적용됩니다.</p>${saveButton()}`);
}
// 큰 후원이 들어오면 등록된 모든 청취자에게 복권을 지급하는 설정 카드입니다. (기본은 꺼짐)
function donationTicketPanel(){
  const s=room.settings;
  return card('큰 후원 · 복권 전체 지급',`${toggle('donationTicketEnabled','큰 후원이 들어오면 모든 청취자에게 복권 지급')}${field('후원 기준 (스푼 이상)','donationTicketMin')}${field('청취자 1명당 지급 복권 (장, 1~1,000)','donationTicketCount')}<p class="small">DJ에게 한 번에 기준 스푼 이상 후원하면, 그때 봇에 등록된 모든 청취자(후원자 포함)에게 복권을 지급하고 채팅으로 알립니다. 같은 후원은 한 번만 지급되며 지급 기록이 남습니다. 방송 중 연결이 끊긴 사이의 후원은 알림을 받지 못해 지급되지 않을 수 있습니다. 지금 설정: ${s.donationTicketEnabled?`${num(s.donationTicketMin)}스푼 이상 → 1명당 ${num(s.donationTicketCount)}장`:'꺼짐'}</p>${saveButton()}`);
}
// ★ 화면의 모든 입력(data-setting/data-field/data-*-row 등)을 읽어 room.settings 의 복사본으로 만들어 돌려줍니다. '설정 저장'과 행 추가·삭제 때 쓰입니다. 화면에 없는 입력은 건드리지 않고 기존 값을 유지합니다.
function collect(){
 const s=structuredClone(room.settings);
 collectDesk($('.live-desk'),s);
 document.querySelectorAll('[data-setting]').forEach(el=>s[el.dataset.setting]=el.checked);
 document.querySelectorAll('[data-field]').forEach(el=>{const k=el.dataset.field;if(k==='roomName'){}else if(k.startsWith('item-'))s.items.find(i=>i.id===k.slice(5)).price=Number(el.value);else if(k.startsWith('name-'))s.items.find(i=>i.id===k.slice(5)).name=el.value;else if(k.startsWith('stock-'))s.items.find(i=>i.id===k.slice(6)).stock=el.value===''?null:Number(el.value);else s[k]=el.type==='number'?Number(el.value):el.value;});
 document.querySelectorAll('[data-item-enabled]').forEach(el=>s.items.find(i=>i.id===el.dataset.itemEnabled).enabled=el.checked);
 document.querySelectorAll('[data-fish-row]').forEach(row=>{const f=s.fish[Number(row.dataset.fishRow)];row.querySelectorAll('[data-fish]').forEach(el=>f[el.dataset.fish]=el.type==='checkbox'?el.checked:el.dataset.fish==='name'?el.value:Number(el.value));});
 document.querySelectorAll('[data-notice-row]').forEach(row=>{const a=s.announcements[Number(row.dataset.noticeRow)];row.querySelectorAll('[data-notice]').forEach(el=>a[el.dataset.notice]=el.type==='checkbox'?el.checked:el.type==='number'?Number(el.value):el.value);});
 document.querySelectorAll('[data-roulette-row]').forEach(row=>{const r=s.rouletteRewards[Number(row.dataset.rouletteRow)];row.querySelectorAll('[data-roulette]').forEach(el=>r[el.dataset.roulette]=el.type==='checkbox'?el.checked:el.type==='number'?Number(el.value):el.value);});
 document.querySelectorAll('[data-reply-row]').forEach(row=>{const rule=s.autoReplies[Number(row.dataset.replyRow)];row.querySelectorAll('[data-reply]').forEach(el=>rule[el.dataset.reply]=el.type==='checkbox'?el.checked:el.type==='number'?Number(el.value):el.value);});
 document.querySelectorAll('[data-quiz-row]').forEach(row=>{const q=s.quizQuestions[Number(row.dataset.quizRow)];q.question=row.querySelector('[data-quiz=question]').value;q.answers=row.querySelector('[data-quiz=answers]').value.split(',').map(a=>a.trim()).filter(Boolean);q.category=row.querySelector('[data-quiz=category]')?.value.trim()||'';q.meaning=row.querySelector('[data-quiz=meaning]')?.value.trim()||'';});
 if($('#auto-chat-messages'))s.autoChatMessages=$('#auto-chat-messages').value.split('\n').map(t=>t.trim()).filter(Boolean);
 if($('#banned'))s.bannedWords=$('#banned').value.split('\n').map(x=>x.trim()).filter(Boolean);
 // 말투 훈련: "청취자 말 => 봇 대답" 한 줄에 하나 (화살표가 없는 줄은 서버가 알려 줌)
 if($('#tone-examples'))s.chatToneExamples=$('#tone-examples').value.split('\n').map(t=>t.trim()).filter(Boolean).map(t=>{const m=/^(.+?)\s*(?:=>|->|→)\s*(.+)$/u.exec(t);return m?{q:m[1],a:m[2]}:{q:t,a:''};});
 if($('#tone-avoid'))s.chatToneAvoid=$('#tone-avoid').value.split('\n').map(t=>t.trim()).filter(Boolean);
 // 메뉴판 화면이 열려 있을 때만, 화면의 줄들로 메뉴판을 다시 만듭니다. 다른 화면에서는 기존 값을 그대로 둡니다.
 if($('[data-menu-board]')){
  s.donationReactions={};
  for(const {amount,text} of menuRows())s.donationReactions[amount]=text;
 }
 return s;
}
// 서버에서 /api/room 을 다시 읽어 room·savedRoom 을 갱신하고(저장 안 한 변경 표시 해제) render()합니다. 저장·삭제·지급 같은 작업 뒤에 호출합니다.
async function reload(){const nextRoom=await api('/api/room');if(page==='voice')voiceInbox=await api('/api/voice-inbox');room=nextRoom;restoreHistory(room.id);savedRoom=structuredClone(room);setDirty(false);if($('#settings-sync-alert'))$('#settings-sync-alert').hidden=true;render();void playback.sync(room).then(()=>requestAutoplay&&playback.receive(room));}
// render() 직후마다 호출되어, 새로 그려진 폼(봇 프로필·봇 앱·청취자 ID·테스트·지급/킵)에 제출 이벤트를 연결합니다. innerHTML 로 폼이 통째로 바뀌므로 매번 다시 연결해야 합니다.
function bindForms(){
 const profileForm=$('#bot-profile-form');
 if(profileForm){
  let avatar=room.botAvatar||'',converting=false;
  profileForm.elements.photo.onchange=async()=>{
   if(converting)return;
   const file=profileForm.elements.photo.files[0];if(!file)return;
   converting=true;profileForm.querySelector('button').disabled=true;
   try{const next=await profilePhoto(file);avatar=next;profileForm.elements.removePhoto.checked=false;$('#bot-profile-preview').src=next;setDirty(true);}catch(error){profileForm.elements.photo.value='';toast(error.message);}finally{converting=false;profileForm.querySelector('button').disabled=false;}
  };
  profileForm.oninput=()=>setDirty(true);
  // 이름을 바꾸면 이 방송 채팅 앞 [이름] 표시를 자동으로 켭니다. (스푼 닉네임은 공유 봇 계정이라 그대로)
  profileForm.elements.name.addEventListener('input',()=>{const tag=profileForm.querySelector('[data-setting="botNameTag"]');if(tag&&profileForm.elements.name.value.trim()!==room.settings.chatName)tag.checked=true;});
  profileForm.elements.removePhoto.onchange=()=>{$('#bot-profile-preview').src=profileForm.elements.removePhoto.checked?'/radio-bloom-mini.webp':avatar||'/radio-bloom-mini.webp';};
  profileForm.onsubmit=async event=>{event.preventDefault();if(busy||converting)return;const menuError=menuProblem();if(menuError){toast(menuError);return;}busy=true;profileForm.querySelector('button').disabled=true;
   try{await run(async()=>{await api('/api/settings',{settings:collect(),name:$('[data-field="roomName"]')?.value||room.name,botProfile:{name:profileForm.elements.name.value,avatar:profileForm.elements.removePhoto.checked?'':avatar},expectedRevision:savedRoom.settingsRevision||0});await reload();toast(room.settings.botNameTag?`저장했어요. 내 방송 채팅 앞에 [${room.settings.chatName}]이 붙어요.`:'봇 프로필과 운영 설정을 저장했습니다.');});}finally{busy=false;if(profileForm.isConnected)profileForm.querySelector('button').disabled=false;}
  };
 }

 // 내 봇 계정 앱 정보 저장 (Secret은 저장 후 입력란을 비움)
 $('#bot-app-form')?.addEventListener('submit',async event=>{event.preventDefault();const f=event.currentTarget;await run(async()=>{const r=await api('/api/bot-app',{clientId:f.clientId.value,clientSecret:f.clientSecret.value});f.clientSecret.value='';await reload();toast(r.disconnected?'저장했어요. 연결이 끊겼으니 「내 봇 계정으로 연결」을 눌러 다시 연결해 주세요.':'저장했어요. 이제 「내 봇 계정으로 연결」을 눌러 주세요.');});});
 $('#identity-form')?.addEventListener('submit',async event=>{event.preventDefault();const data=Object.fromEntries(new FormData(event.currentTarget));data.action=event.submitter?.value||'set';await run(async()=>{await api('/api/identity-alias',data);await reload();toast('계정 연결 정보를 저장했습니다.');});});
 $('#test-form')?.addEventListener('submit',async e=>{e.preventDefault();await sendTest(e.currentTarget.message.value);});
 for(const id of ['grant','keep'])$(`#${id}-form`)?.addEventListener('submit',async e=>{e.preventDefault();if(!mayLeave())return;const b=Object.fromEntries(new FormData(e.currentTarget));if(id==='grant'){
  b.amount=Number(b.amount);
  // 체크박스는 체크했을 때만 'on'이 들어오므로 참/거짓으로 바꿔 서버에 보냅니다.
  b.all=b.all==='on';
  if(b.all){
   if(b.kind!=='tickets'){toast('전체 지급은 복권만 가능합니다. 종류를 복권으로 바꿔 주세요.');return;}
   // 많은 사람에게 한꺼번에 지급하므로 실행 전에 한 번 더 확인합니다.
   if(!confirm(`등록된 청취자 전체에게 복권을 ${b.amount.toLocaleString('ko-KR')}장씩 지급할까요? 되돌리려면 한 명씩 회수해야 합니다.`))return;
  }
 }else b.action='add';
 if(busy)return;busy=true;const submit=e.currentTarget.querySelector('button');submit.disabled=true;try{await run(async()=>{const result=await api(`/api/${id}`,b);await reload();toast(result?.people?`복권을 ${result.people.toLocaleString('ko-KR')}명에게 지급했습니다.`:'반영했습니다.');});}finally{busy=false;if(submit.isConnected)submit.disabled=false;}});
}
// 비동기 작업을 실행하고 오류가 나면 toast 로 알려 주는 공통 감싸개.
async function run(fn){try{await fn();}catch(e){toast(e.message);}}
// ★ 클릭 이벤트 위임: 화면의 모든 <button> 클릭을 여기 한 곳에서 처리합니다.
// - data-page=화면 이동(저장 안 한 변경이 있으면 확인)  - data-action=동작 이름  - 그 외 data-xxx=대상 id 로 구분
// 동작은 if(a===동작이름) 블록이 이어지며, 대부분 api(...) 호출 -> reload() -> toast() 순서입니다.
document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;void run(async()=>{
 // 메뉴 이동: 최신 room 을 받아 page 를 바꾸고 render(). navigationVersion 으로 늦게 온 응답은 무시합니다.
 if(b.dataset.page){if(busy){toast('처리 중입니다. 완료된 뒤 메뉴를 이동해 주세요.');return;}if(!mayLeave())return;const version=++navigationVersion,nextRoom=await api('/api/room'),nextVoice=b.dataset.page==='voice'?await api('/api/voice-inbox'):voiceInbox;if(version!==navigationVersion)return;voiceInbox=nextVoice;page=b.dataset.page;if(page==='desk'&&b.dataset.deskTarget)deskPane=b.dataset.deskTarget;room=nextRoom;savedRoom=structuredClone(room);setDirty(false);render();void playback.sync(room);if(b.dataset.testCommand&&$('#test-form'))$('#test-form').message.value=b.dataset.testCommand;window.scrollTo({top:0,behavior:'instant'});return;}
 // a = 버튼의 data-action 값. 아래 if(a===...) 블록들이 동작별 처리기입니다.
 const a=b.dataset.action;
 // OBS 오버레이 링크 발급: 서버는 원문 토큰을 한 번만 돌려주므로 복사할 때까지 입력칸에 유지합니다.
 if(a==='broadcast-overlay-issue'){
  if(!mayLeave())return;b.disabled=true;
  try{const result=await api('/api/broadcast-overlay',{action:'issue'});const input=$('#broadcast-overlay-url'),copy=$('#broadcast-overlay-copy');input.value=result.url;input.hidden=false;copy.hidden=false;$('#broadcast-overlay-status').textContent='새 링크를 발급했습니다. OBS에 붙여 넣어 사용하세요. 이전 링크는 즉시 만료됩니다.';toast('OBS 방송 오버레이 링크를 발급했습니다.');}
  finally{if(b.isConnected)b.disabled=false;}return;
 }
 // 링크 복사: clipboard API가 차단된 브라우저에서는 주소 입력칸을 선택해 수동 복사를 안내합니다.
 if(a==='broadcast-overlay-copy'){
  const input=$('#broadcast-overlay-url');if(!input?.value)return;
  try{await navigator.clipboard.writeText(input.value);toast('OBS 링크를 복사했습니다.');}
  catch{input.focus();input.select();toast('주소를 선택했습니다. Ctrl+C로 복사하세요.');}return;
 }
 // OBS 링크 해지: 공개 URL을 즉시 끊고 현재 페이지에 남아 있는 원문도 지웁니다.
 if(a==='broadcast-overlay-revoke'){
  if(!confirm('현재 OBS 링크를 끊을까요? 연결된 방송 화면은 바로 갱신을 멈춥니다.'))return;
  await api('/api/broadcast-overlay',{action:'revoke'});const input=$('#broadcast-overlay-url'),copy=$('#broadcast-overlay-copy');input.value='';input.hidden=true;copy.hidden=true;$('#broadcast-overlay-status').textContent='기존 링크를 끊었습니다. 필요하면 새 링크를 발급하세요.';toast('OBS 방송 오버레이 링크를 끊었습니다.');return;
 }
 // 자동 운영 켜기/끄기: 저장본의 설정 버전(settingsRevision)을 함께 보내 다른 기기에서 먼저 바뀐 경우 서버가 충돌로 거절하게 합니다(낙관적 잠금). finally 는 성공·실패와 상관없이 버튼을 다시 누를 수 있게 되돌립니다.
 // b.isConnected 는 버튼이 아직 화면(DOM)에 붙어 있는지 확인합니다(render() 로 지워졌다면 건드리지 않음).
 if(a==='automation-enable'||a==='automation-disable'){if(!mayLeave())return;b.disabled=true;try{await api('/api/automation',{enabled:a==='automation-enable',expectedRevision:savedRoom.settingsRevision||0});await reload();toast('자동 운영 설정을 반영했습니다.');}finally{if(b.isConnected)b.disabled=false;}return;}
 // 운영 점검 새로 고침: 서버 점검 결과를 받아 #diagnostics-panel 안만 innerHTML 로 바꿉니다(전체 render 를 하지 않아 입력 중인 값이 유지됨).
 if(a==='diagnostics-refresh'){b.disabled=true;try{diagnostics=await api('/api/diagnostics');const host=$('#diagnostics-panel');if(host)host.innerHTML=diagnosticsHTML(diagnostics,esc);}finally{if(b.isConnected)b.disabled=false;}return;}
 // 아래 동작들은 현재 화면의 입력을 덮어쓰거나 서버 데이터를 바꾸므로, 저장 안 한 변경이 있으면 먼저 사용자에게 확인합니다(취소하면 즉시 중단).
 if((['song-next','song-finish','song-undo','backup','reconnect'].includes(a)||b.dataset.removeSong||b.dataset.moveSong||b.dataset.restore||b.dataset.special||b.dataset.reject||b.dataset.keepUser)&&!mayLeave())return;
 // 말씨 버튼(data-speech=존댓말 등): 즉시 /api/speech-style 로 저장하고 다시 읽습니다. busy 로 중복 클릭을 막고 finally 에서 해제합니다.
 if(b.dataset.speech){if(!mayLeave()||busy)return;busy=true;b.disabled=true;try{await api('/api/speech-style',{style:b.dataset.speech});await reload();toast(`봇 말씨를 '${b.dataset.speech}'(으)로 바꿨어요.`);}finally{busy=false;}return;}
 // 처음 시작 마법사 단계 버튼(data-setup=단계 이름): 'schedule' 단계는 입력칸(#wizSchedule)의 글자를, 나머지는 버튼의 data-value 를 값으로 보냅니다.
 if(b.dataset.setup){if(!mayLeave()||busy)return;busy=true;b.disabled=true;try{const step=b.dataset.setup,value=step==='schedule'?$('#wizSchedule').value:b.dataset.value;const result=await api('/api/setup-step',{step,value});await reload();toast(result.text);}finally{busy=false;}return;}
 if(b.dataset.chatLevel){
  const level=b.dataset.chatLevel;if(!Object.hasOwn(CHAT_LEVELS,level)||busy||!mayLeave())return;
  busy=true;b.disabled=true;try{await api('/api/settings',{settings:applyLevel(structuredClone(savedRoom.settings),level),expectedRevision:savedRoom.settingsRevision||0,name:savedRoom.name});await reload();toast(`봇 수다를 '${level==='조용'?'조용히':level}'(으)로 바꿨어요.`);}finally{busy=false;if(b.isConnected)b.disabled=false;}return;
 }
 if(b.dataset.djStatus||a==='dj-status-custom'||a==='dj-status-clear'){
  if(!mayLeave())return;const text=a==='dj-status-clear'?null:b.dataset.djStatus||$('#dj-status-text')?.value.trim();
  if(a==='dj-status-custom'&&!text){toast('표시할 상태 문구를 입력하세요.');return;}
  b.disabled=true;try{await api('/api/dj-status',{status:text});await reload();toast(text?`DJ 상태를 '${text}'(으)로 표시합니다.`:'복귀했습니다. 방송 중으로 표시합니다.');}finally{if(b.isConnected)b.disabled=false;}return;
 }
 // 로그인이 풀렸을 때 '다시 연결' 버튼: 테스트(데모) 모드면 바로 데모 세션을 다시 만들고, 실제 모드면 스푼 로그인(/oauth/start)으로 이동합니다(location.assign 은 주소를 바꿔 이동).
 if(a==='reauth'){if(session.testing){await api('/api/demo',{});session=await api('/api/session');$('#session-alert').hidden=true;toast('다시 연결했습니다. 입력한 내용을 확인한 뒤 작업을 다시 실행해 주세요.');}else location.assign('/oauth/start');return;}
 if(a==='clear-test'){chats=[];renderChats();return;}
 if(a==='sync-settings'){if(busy)return;if(mayLeave())await reload();return;}
 // 설정 저장: collect() 결과를 /api/settings 로 보냅니다. (봇 프로필 화면이면 그 폼을 대신 제출)
 if(a==='save'){if($('#bot-profile-form')){$('#bot-profile-form').requestSubmit();return;}if(busy)return;const menuError=menuProblem();if(menuError)throw Error(menuError);busy=true;b.disabled=true;try{await api('/api/settings',{settings:collect(),expectedRevision:savedRoom.settingsRevision||0,name:$('[data-field="roomName"]')?.value||room.name});await reload();toast('설정을 저장했습니다. PC·모바일에서 같은 DJ 설정을 사용합니다.');}finally{busy=false;if(b.isConnected)b.disabled=false;}return;}
 // 변경 취소: 확인 후 마지막 저장본(savedRoom)의 복사본으로 room 을 되돌리고 dirty 를 해제한 뒤 화면을 다시 그립니다.
 if(a==='discard'){if(confirm('저장하지 않은 변경사항을 취소할까요?')){room=structuredClone(savedRoom);setDirty(false);render();}return;}
 if(b.dataset.testCommand){$('#test-form').message.value=b.dataset.testCommand;$('#test-form').message.focus();return;}
 if(a==='test-like'){await sendTest('좋아요 이벤트',true);return;}
  if(a==='test-donation'){await sendDonation(Number(b.dataset.amount??$('#test-donation-amount').value));return;}
 // 초성퀴즈·자동응답·룰렛·낚시·공지 줄 추가/삭제: collect()로 현재 입력을 먼저 보존한 뒤 배열을 고치고 setDirty(true)+render() 합니다(저장은 따로).
 if(a==='add-quiz'){room.settings=collect();if(room.settings.quizQuestions.length>=100)throw Error('최대 100문제까지 등록할 수 있습니다.');room.settings.quizQuestions.push({id:crypto.randomUUID(),question:'',answers:[]});setDirty(true);render();$('#quiz-bank').open=true;return;}
 if(b.dataset.deleteQuiz!==undefined){room.settings=collect();room.settings.quizQuestions.splice(Number(b.dataset.deleteQuiz),1);setDirty(true);render();$('#quiz-bank').open=true;return;}
 if(a==='add-reply'){room.settings=collect();room.settings.autoReplies.push({id:crypto.randomUUID(),keyword:'안녕',match:'contains',text:'{name}님, 반갑습니다!',enabled:false,cooldown:60});setDirty(true);render();return;}
 if(b.dataset.deleteReply!==undefined){room.settings=collect();room.settings.autoReplies.splice(Number(b.dataset.deleteReply),1);setDirty(true);render();return;}
 // 음성메시지 접수 링크·수신함 조작.
 if(b.dataset.voiceLink){if(!mayLeave())return;if(b.dataset.voiceLink==='rotate'&&!confirm('기존 접수 링크를 중지하고 새 링크를 만들까요?'))return;await api('/api/voice-link',{action:b.dataset.voiceLink});await reload();toast('음성메시지 접수 상태를 변경했습니다.');return;}
 // 신청곡 재생·링크 지정 등 곡 조작(/api/song).
 if(b.dataset.playSong){if(!mayLeave())return;await api('/api/song',{action:'select',id:b.dataset.playSong,expectedQueueRevision:room.queueRevision||0,expectedCurrentId:room.current?.id||null});await reload();await playback.start(room);return;}
 if(b.dataset.linkSong){if(!mayLeave())return;const url=prompt('재생할 YouTube 영상 링크나 멜론·스포티파이·애플뮤직 곡 링크를 붙여넣으세요.');if(!url)return;await api('/api/song-resolve',{id:b.dataset.linkSong,url});await reload();toast('YouTube 영상을 연결했습니다. 재생 시작을 누르세요.');return;}
 if(a==='voice-refresh'){if(mayLeave())await reload();return;}
 if(a==='copy-voice'){await navigator.clipboard.writeText(voiceInbox.url);toast('청취자용 접수 링크를 복사했습니다.');return;}
 if(b.dataset.voiceAction){if(b.dataset.voiceAction==='delete'&&!confirm('음성 파일과 메시지를 영구 삭제할까요?'))return;await api('/api/voice-action',{id:b.dataset.voiceId,action:b.dataset.voiceAction});await reload();toast('메시지를 처리했습니다.');return;}
 if(a==='add-roulette'){room.settings=collect();room.settings.rouletteRewards.push({id:crypto.randomUUID(),name:'새 보상',weight:1,miss:false});setDirty(true);render();return;}
 if(b.dataset.deleteRoulette!==undefined){room.settings=collect();room.settings.rouletteRewards.splice(Number(b.dataset.deleteRoulette),1);setDirty(true);render();return;}
 if(a==='add-fish'){room.settings=collect();setDirty(true);room.settings.fish.push({id:crypto.randomUUID(),name:'새 물고기',rarity:0,weight:1,minSize:10,maxSize:30,minPt:50,maxPt:2000,golden:false});render();}
 if(b.dataset.deleteFish!==undefined){room.settings=collect();setDirty(true);room.settings.fish.splice(Number(b.dataset.deleteFish),1);render();}
 if(a==='add-notice'){room.settings=collect();setDirty(true);room.settings.announcements.push({id:crypto.randomUUID(),enabled:false,minutes:10,text:'하트를 눌러주세요 ♥'});render();}
 if(b.dataset.deleteNotice!==undefined){room.settings=collect();setDirty(true);room.settings.announcements.splice(Number(b.dataset.deleteNotice),1);render();}
 // 메뉴 추가: 아직 쓰지 않은 가장 작은 10단위 금액(10, 20, 30...)으로 새 줄을 만듭니다.
 if(a==='add-menu'){
  room.settings=collect();
  room.settings.donationReactions??={};
  const menu=room.settings.donationReactions;
  if(Object.keys(menu).length>=50)throw Error('메뉴판에는 최대 50개까지 등록할 수 있습니다.');
  let amount=10;
  while(Object.hasOwn(menu,String(amount)))amount+=10;
  menu[String(amount)]='{name}님, {amount}스푼 감사합니다 💖';
  setDirty(true);render();return;
 }
 // 한 번에 붙여넣기: 붙여 넣은 글을 금액별 줄로 나눠 메뉴판에 넣고, 첫 줄(금액 없는 줄)은 제목으로 씁니다. 저장 버튼을 눌러야 반영됩니다.
 if(a==='paste-menu'){
  const {title,items,skipped}=parseMenuPaste($('#menu-paste')?.value);
  if(!items.length)throw Error('"10─ 문구"처럼 금액으로 시작하는 줄을 찾지 못했어요.');
  const replace=!!$('#menu-paste-replace')?.checked;
  room.settings=collect();
  const menu=mergeMenu(room.settings.donationReactions,items,{replace});
  if(Object.keys(menu).length>50)throw Error('메뉴판에는 최대 50개까지 등록할 수 있습니다. "기존 메뉴를 지우고 바꾸기"를 켜거나 줄을 줄여 주세요.');
  room.settings.donationReactions=menu;if(title)room.settings.donationMenuTitle=title;
  setDirty(true);render();
  toast(`${title?`메뉴 ${items.length}개와 제목을`:`메뉴 ${items.length}개를`}넣었어요. 아래 저장을 눌러 주세요.${skipped.length?` (건너뛴 줄 ${skipped.length}개: ${skipped.slice(0,2).map(x=>x.line.slice(0,15)+'… '+x.reason).join(' / ')})`:''}`);
  return;
 }
 // 메뉴 삭제: 누른 줄만 빼고 나머지 줄로 메뉴판을 다시 만듭니다.
 if(b.dataset.deleteMenu!==undefined){
  const keep=menuRows().filter((_,i)=>i!==Number(b.dataset.deleteMenu));
  room.settings=collect();
  room.settings.donationReactions=Object.fromEntries(keep.map(r=>[r.amount,r.text]));
  setDirty(true);render();return;
 }
 if(a==='song-next'||a==='song-finish'||a==='song-undo'||b.dataset.removeSong||b.dataset.moveSong){
   if(b.dataset.removeSong&&!confirm('이 곡을 대기·이전곡·완료 기록에서 삭제할까요? 같은 곡의 기록과 선택 상태도 제거됩니다.'))return;
   await api('/api/song',{action:b.dataset.moveSong?'move':b.dataset.removeSong?'purge':a==='song-next'?'next':a==='song-undo'?'undo':'finish',id:b.dataset.moveSong||b.dataset.removeSong,direction:b.dataset.moveSong?Number(b.dataset.direction):undefined,expectedQueueRevision:room.queueRevision||0,expectedCurrentId:room.current?.id||null});await reload();return;
 }

 // 공지 초안 만들기(/api/notice-draft)와 목록에 추가.
 if(a==='draft'){const out=await api('/api/notice-draft',{settings:collect()});$('#draft').value=out.text;toast('초안을 만들었습니다. 설정은 저장하지 않았습니다.');}
 if(a==='add-draft'){const text=$('#draft').value.trim();if(!text)throw Error('먼저 공지 초안을 만들어주세요.');room.settings=collect();setDirty(true);room.settings.announcements.push({id:crypto.randomUUID(),enabled:false,minutes:10,text});render();toast('안내를 추가했어요. 확인 후 설정 저장을 눌러주세요.');}
 if(a==='operations-refresh'){if(mayLeave())await reload();return;}
 if(b.dataset.outboxCancel){await api('/api/outbox-cancel',{id:b.dataset.outboxCancel});await reload();return;}
 if(b.dataset.outboxRetry){if(!confirm('이미 채팅이 전달되었는지 확인했나요? 재전송하면 같은 메시지가 두 번 표시될 수 있습니다. 보상은 다시 지급하지 않습니다.'))return;await api('/api/outbox-retry',{id:b.dataset.outboxRetry,confirm:'중복 가능성 확인'});await reload();return;}
 // 위험한 동작(연결 해제·봇 앱 제거·청취자/계정 삭제): 모두 confirm()/prompt() 로 사용자에게 한 번 더 확인합니다. 계정 삭제는 확인 문구를 정확히 입력해야 진행됩니다.
 if(a==='disconnect'){if(!confirm('스푼 자동 연결과 대기 중인 메시지를 중지할까요?'))return;const result=await api('/api/disconnect',{});await reload();toast(result.revoked?'스푼 연결을 해제했습니다.':'로컬 연결을 해제했습니다. 스푼 계정에서도 앱 동의를 해제하세요.');return;}
 if(a==='bot-app-remove'){if(!confirm('공용 봇 계정으로 되돌릴까요? 내 봇 계정으로 연결돼 있으면 연결이 끊겨서 다시 연결해야 해요.'))return;await run(async()=>{const r=await api('/api/bot-app',{remove:true});await reload();toast(r.disconnected?'되돌렸어요. 연결이 끊겼으니 다시 연결해 주세요.':'되돌렸어요.');});return;}
 if(a==='listener-delete'){if(!mayLeave())return;const user=prompt('삭제할 청취자의 고유 ID를 입력하세요.');if(!user)return;if(!confirm('청취자 프로필·보상·신청곡과 방송의 활동 기록·대기 메시지를 삭제합니다. 기존 백업은 보관 기간까지 남습니다. 계속할까요?'))return;await api('/api/listener-delete',{user,confirm:'청취자 삭제'});await reload();toast('청취자 데이터를 삭제했습니다.');return;}
 if(a==='account-delete'){if(!mayLeave())return;const phrase=prompt('현재 방송의 계정·청취자·음성·설정을 삭제합니다. 백업은 보관 기간까지 남을 수 있습니다. 계속하려면 방송 데이터 영구 삭제 를 입력하세요.');if(phrase!=='방송 데이터 영구 삭제')return;const result=await api('/api/account-delete',{confirm:phrase});if(!result.revoked)alert('로컬 데이터는 삭제되었습니다. 스푼 계정에서도 앱 동의를 해제하세요.');location.assign('/');return;}
 // 후원 캡처 확장 연결 코드 발급·복사·파일 삭제·연결 해제(/api/screen-capture*).
 if(a==='capture-issue'){if(busy)return;busy=true;b.disabled=true;try{const setup=await api('/api/screen-capture',{action:'issue'});await reload();$('#capture-setup').value=JSON.stringify(setup);toast('현재 DJ의 후원 감지 연결을 발급했습니다. PC 스푼 방송 탭의 확장 기능에 붙여넣으세요.');}finally{busy=false;if(b.isConnected)b.disabled=false;}return;}
 if(a==='capture-copy'){const value=$('#capture-setup')?.value;if(!value){toast('먼저 캡처 연결 정보를 발급해주세요.');return;}try{await navigator.clipboard.writeText(value);toast('캡처 연결 정보를 복사했습니다.');}catch{$('#capture-setup').focus();$('#capture-setup').select();toast('선택된 연결 정보를 직접 복사해주세요.');}return;}
 if(a==='capture-files-refresh'){await reload();toast('캡처 연결 상태와 서버 캡처 목록을 새로 불러왔습니다.');return;}
  if(a==='capture-file-delete'){if(!confirm('이 캡처 1장을 서버에서 지울까요? 이미 내려받은 파일은 지워지지 않습니다.'))return;const out=await api('/api/screen-capture/files/delete',{ids:[b.dataset.id]});await loadCaptureFiles();toast(out.removed+'장을 서버에서 지웠습니다.');return;}
  if(a==='capture-files-clear'){if(!confirm('서버에 보관된 후원 캡처를 모두 지울까요? 이미 내려받은 파일은 지워지지 않고, 되돌릴 수 없습니다.'))return;const out=await api('/api/screen-capture/files/delete',{all:true});await loadCaptureFiles();toast(out.removed+'장을 서버에서 지웠습니다.');return;}
  if(a==='capture-revoke'){await api('/api/screen-capture',{action:'revoke'});await reload();toast('후원 감지 연결을 해제했습니다. 이미 저장한 PNG(이 PC·서버)는 그대로이니 필요 없으면 직접 지워주세요.');return;}
 // 백업 만들기 / 백업 시점으로 복원(복원 전 미리보기 문구를 보여 주고 확인받음) / 특별 보상 지급·제외 / 킵 1개 사용 처리.
 if(a==='backup'){
await api('/api/backup',{});await reload();toast('백업했습니다.');}
 if(b.dataset.restore){const preview=await api('/api/restore-preview',{id:b.dataset.restore});if(!confirm(preview.label+' 시점으로 복원할까요?'+'\n'+preview.message+'\n'+'(복원 전 현재 설정도 자동 백업돼요)'))return;await api('/api/restore',{id:b.dataset.restore,expectedRevision:savedRoom.settingsRevision||0});await reload();toast('복원했습니다.');}
 if(b.dataset.special){const amount=prompt('지급 PT (전체 일일 100만 한도에 포함)',b.dataset.amount==='0'?'50000':b.dataset.amount);if(amount!==null){await api('/api/special',{id:b.dataset.special,amount:Number(amount)});await reload();}}
 if(b.dataset.reject&&confirm('이 보상을 지급 대상에서 제외할까요?')){await api('/api/special',{id:b.dataset.reject,action:'reject'});await reload();}
 if(b.dataset.keepUser){if(busy)return;busy=true;b.disabled=true;try{await api('/api/keep',{user:b.dataset.keepUser,action:'use',text:b.dataset.keepName,expectedCount:Number(b.dataset.keepCount)});await reload();toast('킵 1개를 사용내역으로 이동했습니다.');}finally{busy=false;if(b.isConnected)b.disabled=false;}}
 if(a==='copy-bot-call'){const result=await api('/api/bot-call-link',{});try{await navigator.clipboard.writeText(result.url);toast('로그인 없이 내 방송만 호출할 링크를 복사했습니다.');}catch{toast('내 방송 호출 링크: '+result.url);}return;}
 if(a==='copy-invite'){const link=new URL('/invite',location.origin).href;try{await navigator.clipboard.writeText(link);toast('다른 DJ에게 보낼 호출 링크를 복사했습니다.');}catch{toast('호출 링크: '+link);}return;}
 // 한 번에 시작하기: 서버가 비어 있는 메뉴판·퀴즈를 채우고 꺼진 게임을 켠 뒤 화면을 새로 읽습니다. 저장 안 한 변경이 있으면 먼저 물어봅니다.
 if(a==='quick-setup'){if(!mayLeave())return;const result=await api('/api/quick-setup',{});await reload();toast(result.changed.length?'시작 세트를 적용했어요: '+result.changed.join(' · '):'이미 다 준비돼 있어요.');return;}
 // 이번 방송 후원 불러오기(실패하면 오류 문구를 donationInfo 에 담아 카드에 표시) / 봇 재연결 요청(서버가 돌려준 상태에 따라 안내 문구를 고름).
 if(a==='donation-summary'){try{donationInfo=await api('/api/donation-summary');}catch(error){donationInfo={error:error.message};}render();return;}
 if(a==='reconnect'){const result=await api('/api/reconnect',{});toast(result.preview?'테스트 공간입니다. 실제 방송에는 호출되지 않습니다.':result.connected?'이미 방송에 연결되어 있습니다.':'봇 연결을 요청했습니다. 방송 중이면 연결을 시도합니다.');}
});});
// 상단 고정 버튼들: 데모 시작, 새로 고침, 로그아웃.
// 'onclick = 함수' 는 요소 하나에 클릭 처리기를 직접 지정하는 방식입니다(addEventListener 와 달리 하나만 지정 가능). run() 은 busy 표시·오류 알림을 대신 처리하는 공용 실행기입니다.
// 데모 시작은 /api/demo 를 부른 뒤 init() 으로 화면을 다시 시작하고, 새로 고침은 저장 안 한 변경을 확인(mayLeave)한 뒤 reload 합니다.
$('#demo-login').onclick=()=>void run(async()=>{welcomeGuide?.stop();await api('/api/demo',{});await init();});
$('#refresh').onclick=()=>{if(mayLeave())void run(reload);};
// 로그아웃: 변경 확인 -> 낭독·재생 정지 -> 저장해 둔 재생 위치 삭제 -> 서버 로그아웃 -> location.reload()(페이지 전체를 새로 읽어 메모리의 상태를 비움). `a&&b` 는 a 가 true 일 때만 b 를 실행하는 단축 표기입니다.
$('#logout').onclick=()=>mayLeave()&&void run(async()=>{donationVoice.stop();playback.stop();checkpoint.clear();await api('/api/logout',{});location.reload();});
// 최초 연결에는 기존 스푼 OAuth를 그대로 사용합니다. 앱 내 브라우저이면
// 로그인 전에 먼저 /start의 외부 브라우저 안내를 거칩니다.
import {mountGuide} from './dj-guide.mjs';
import {connectStartUrl,inAppBrowser,inviteLink} from './connect-ui.mjs';
let welcomeGuide;
$('#spoon-connect').onsubmit=event=>{
  event.preventDefault();
  if(!session?.configured)return;
  const handle=event.currentTarget.elements.handle;
  try{
    const target=connectStartUrl(handle.value);
    welcomeGuide?.stop();
    location.assign(inAppBrowser(navigator.userAgent)?inviteLink(location.origin,handle.value):target);
  }catch(error){
    $('#login-note').textContent=error.message;
    handle.closest('details').open=true;
    handle.focus();
  }
};
async function init(){
  session=await api('/api/session');
  $('#login').hidden=session.loggedIn;
  $('#shell').hidden=!session.loggedIn;
  if(session.loggedIn){
    welcomeGuide?.stop();
    await reload();
    void autoStartDonationVoice();
    return;
  }
  welcomeGuide??=mountGuide($('#login'));
  welcomeGuide.update({signedIn:false,phase:session.configured?'signed-out':'unconfigured'});
  $('#demo-login').hidden=!session.demo;
  $('#connect-login').disabled=!session.configured;
  $('#spoon-connect').elements.handle.disabled=!session.configured;
  $('#demo-login').classList.toggle('primary',!session.configured);
  $('#connect-login').classList.toggle('primary',session.configured);
  $('#login-note').textContent=session.publicDemo?'테스트는 실제 방송과 분리되며 1시간 후 또는 서버 재시작 시 초기화돼요.':
    session.configured?'스푼 가입 때와 같은 방법으로 로그인하세요. 별도 가입은 필요 없어요.':
    session.demo?'테스트 화면에서 실제 방송에 보내지 않고 연습할 수 있어요.':'스푼 계정 연결은 서버 설정 후 사용할 수 있어요.';
}


// 페이지 이름 -> 제목 아래 설명 문구(titles 와 같은 키).
const descriptions={desk:'방송 인사부터 게임 설정, 청취자 보상까지 한곳에서 관리하세요.',ai:'OpenAI와 자유롭게 대화하고 앞선 이야기를 이어가세요.',chat:'우리 방송의 별도 채팅방을 열고 메시지를 관리하세요.',lifestyle:'전국 시·군·구 주간 날씨, 관광·숙박·교통과 계절별 옷차림을 확인하세요.',autoChat:'키워드 자동응답과 순차·무작위 주기 채팅을 설정하세요.',voice:'팬 관계 없이 접수한 음성메시지를 듣고 관리하세요. 스푼 앱 보이스카드와 별개입니다.',dashboard:'방송 상태를 확인하고 자주 쓰는 기능을 빠르게 조작하세요.',games:'게임 사용 여부와 보상 규칙을 설정하세요. 변경 후 저장이 필요합니다.',shop:'상품 가격, 재고, 판매 여부를 관리하세요.',songs:'접수 설정과 현재곡, 다음 곡을 한곳에서 관리하세요.',fans:'청취자를 찾고 포인트·복권과 킵을 관리하세요.',notices:'방송 안내 문구를 작성하고 자동 안내 간격을 설정하세요.',records:'보상 대기 목록과 최근 200건의 활동 기록을 확인하세요.',settings:'방송 연결과 기본 설정, 설정 백업을 관리하세요.',test:'실제 방송에 전송하지 않고 청취자 명령을 확인하세요.',help:'명령을 확인한 뒤 테스트 공간에서 직접 사용해 보세요.'};
// ★ 명령어 안내 데이터: [그룹 제목, [[명령어, 설명], …]] 의 배열. '명령어 안내(help)' 화면과 docs/COMMANDS.md 의 원본입니다.
// - docs/build-commands.mjs 가 이 구간(선언 시작부터 줄 맨 앞의 닫는 대괄호까지)을 잘라 COMMANDS.md 를 생성하고, test/guide-commands.test.mjs 가 일치를 검사합니다.
// - 그래서 이 배열 안에는 주석을 넣지 말고, 내용을 바꾸면 docs/build-commands.mjs 로 문서도 다시 만드세요.
// [배열 모양 읽는 법] 바깥 배열 = 그룹들의 목록. 그룹 하나는 ['그룹 제목', [ ['명령어 모양','설명'], ['명령어 모양','설명'], … ]] 입니다.
//   즉 [제목, 항목배열] 두 칸짜리 배열이고, 항목 하나는 [명령어, 설명] 두 칸짜리 배열입니다(JS 배열 안에 배열이 두 겹 들어간 구조).
//   명령어 글자의 '|' 는 "또는"(예: 신청곡|게임), [대괄호] 는 생략 가능한 값이라는 안내용 표기이며 코드가 해석하는 문법이 아닙니다.
// [페이지가 쓰는 방법] 아래 helpWorkspace() 가 이 배열을 commandGroups.map(([title,commands]) => …) 로 돌며 그룹마다 카드 한 장을 그리고,
//   항목마다 한 줄(.command-entry)을 만듭니다. 각 줄의 data-search 속성에 '명령어 + 설명' 글자를 넣어 두면 검색창(applyFilter)이 그 속성만 비교해 줄을 숨기고 보입니다.
//   화면에 넣는 글자는 esc() 로 이스케이프하므로 설명 문구에 < > & 가 들어 있어도 HTML 로 해석되지 않습니다.
// [수정할 때 주의] 따옴표는 홑따옴표(')로 감싼 문자열이므로 글자 안에 ' 가 필요하면 \' 로 쓰거나 다른 따옴표를 쓰세요. 항목 끝의 쉼표를 빠뜨리면 문법 오류로 앱 전체가 멈춥니다.
const commandGroups=[
 ['라이브 데스크 · 게임 보상과 대기 시간',[
  ['!보상함','이 방송의 PT(코인)·복권·후원 룰렛권·보유 킵을 한 번에 확인해요. !코인, !룰렛권, !후원룰렛권도 같아요.'],
  ['!후원룰렛 3','보유한 후원 룰렛권 3장 사용. 한 번에 1~10장, 생략하면 1장. 당첨은 킵으로 옮겨요. !후원돌림판도 같아요.'],
  ['!후원확률','DJ가 설정한 당첨·꽝 항목과 비율을 봐요. 목록이 길면 뒤에 쪽 번호를 붙이세요.'],
  ['!룰렛권지급 닉네임 3','DJ 전용 · 한 명에게 1~1,000장 지급. 음수로 회수할 수 있어요. 웹에서는 라이브 데스크 → 보상 지급을 열어 주세요.'],
  ['!킵 꽝','이번 달 룰렛 꽝 기록을 최신순으로 보여 줘요. 보유 킵과 따로 보관해요.'],
  ['!주사위 100','100 PT로 봇과 주사위 대결. 1~6은 기존 숫자 맞히기이고, 대결은 7 이상이면서 홀짝 설정 범위 안에서 가능해요.'],
  ['!슬롯','점수 변동 없이 슬롯을 연습해요. DJ는 !슬롯 on 또는 !슬롯 off 로 전환할 수 있어요.'],
  ['!슬롯 100','4가지 그림 중 3개 일치 시 +600 PT, 2개 일치 시 무승부, 모두 다르면 −100 PT. 게임용 점수만 사용해요.'],
  ['!게임전적','오늘의 주사위 대결·점수 슬롯 승무패와 순변동을 봐요.'],
  ['!게임대기','각 게임의 개인 대기 시간 확인. !쿨타임도 같아요.'],
  ['!쿨타임 낚시 5','DJ 전용 · 0~3,600초, 0이나 끄기는 개인 대기 해제. 기본을 입력하면 공통 설정을 따라요. 방송 간격과 도배 방지는 그대로예요.'],
  ['!주사위 on','DJ 전용 · 주사위만 켜요. 끌 때는 !주사위 off.']
 ]],
 ['쉬운 시작 · 도움말 (처음이면 여기부터)',[['!시작','처음 온 사람용 3단계 안내 (출석 → 내정보 → 신청곡) · 느낌표 없이 "도움말"만 쳐도 같은 안내'],['!도움말 신청곡|게임|정보|DJ','주제별 한 줄 안내 (!도움말, !도움말 2 는 그대로)'],['!DJ도움말','DJ 필수 명령 한 줄 요약 · 점검·조용·말 줄이기·말투·자리비움'],['!빠른설정','메뉴판·퀴즈·게임을 시작 세트로 한 번에 준비 (이미 만든 건 그대로, 빈 것만 채움) · DJ 전용 · 관리 화면 대시보드 "처음 시작" 카드의 버튼과 같음'],['!설정점검','메뉴판·퀴즈·게임·신청곡·정규시간이 준비됐는지 한 줄 점검 · DJ 전용'],['!봇통계','봇이 최근 1시간·24시간에 몇 번 말했는지 종류별로(답변·먼저 말 걸기·안내) · DJ 전용 · 관리 화면 기록 탭 "봇 말수" 카드와 같음'],['!봇상한 [숫자|추천|끄기|상태]','봇이 한 시간에 말할 수 있는 양의 상한 (5~500). 추천은 지난 24시간 기록으로 알맞은 값을 알려 줘요. 차면 먼저 말 걸기·끼어들기만 쉬고 명령어 답과 봇을 부른 말에는 계속 답해요 · DJ 전용'],['!사용현황','최근 7일 많이 쓰인 명령어 TOP5와 아직 안 쓰인 기능 · DJ 전용 · 관리 화면 기록 탭 "명령어 사용 현황" 카드와 같음'],['!신규안내 [켜기|끄기|상태]','처음 채팅한 청취자에게 !시작 안내를 딱 한 번 자동으로 보내요 (기본 꺼짐, 봇 말수 상한에 포함) · DJ 전용'],['!플랜 [체험]','내 플랜(무료·프로)과 프로 전용 기능 목록, 만료가 7일 이내면 남은 일수 · 체험은 프로 7일 무료 (방마다 1회) · DJ 전용 · 관리 화면 설정 탭 "내 플랜" 카드와 같음'],['!설정이력','최근 설정 변경(직전 상태 백업) 5개를 시각·이유와 함께 · DJ 전용'],['!설정되돌리기 [확인]','마지막 변경 직전 설정으로 되돌리기. 먼저 바뀌는 내용을 보여 주고 "확인"을 붙이면 실제로 복원 (한 번 더 하면 다시 앞으로) · DJ 전용'],['!출선 처럼 틀리게 입력','비슷한 명령어가 있으면 "혹시 !출석 인가요?"로 알려 줘요']]],
 ['지난 방송 · 도배 기록 · 초성 문제 관리',[['!지난방송 [번호]','방송이 끝날 때 자동으로 남긴 요약 목록·자세히 보기 · DJ 전용'],['!도배기록','최근 도배로 제한된 청취자 · DJ 전용'],['!도배해제 닉네임|전체','도배 제한 풀어 주기 · DJ 전용'],['!초성등록 단어 분류','방 전용 초성 문제 더하기 (최대 30개) · DJ 전용'],['!초성삭제 단어','방 전용 초성 문제 빼기 · DJ 전용'],['!초성목록','방 전용 초성 문제 보기 · 누구나']]],
 ['가볍게 즐기기 (삼행시 · 오늘의 컬러 · 소라고둥)',[['!삼행시 단어','단어(2~5글자)의 글자마다 한 줄씩 짧은 시를 지어 줘요 · 누구나'],['!오늘의컬러','나만의 오늘의 색과 한마디 · 같은 날은 몇 번 물어도 같은 색 · 누구나'],['!소라고둥 질문','예/아니오 질문에 소라고둥이 재미로 답해요 · 진지한 결정에는 쓰지 마세요 · 누구나']]],
 ['가볍게 즐기기 2 (별자리 · 닮은 동물 · 오늘의 속담)',[['!별자리 양자리|3/21','별자리 이름이나 생일(월/일)로 오늘의 운세 한 줄과 행운 숫자 · 같은 날은 같은 운세 · 누구나'],['!닮은동물 [이름]','오늘 닮은 동물과 한마디 · 이름을 안 쓰면 나 · 같은 날은 같은 동물 · 누구나'],['!오늘의속담','오늘의 속담과 뜻 · 방 전체가 같은 속담 · 누구나']]],
 ['가볍게 즐기기 3 (MBTI · 사자성어 · 영어 한마디)',[['!mbti ENFP','MBTI 유형의 별명·분위기·잘 맞는 유형(재미용) · 유형을 안 쓰면 오늘의 내 유형 · !엠비티아이 도 같아요 · 누구나'],['!사자성어','오늘의 사자성어와 뜻 · 방 전체가 같은 것 · 누구나'],['!영어한마디','오늘의 짧은 영어 표현과 뜻 · 방 전체가 같은 것 · 누구나']]],
 ['가볍게 즐기기 4 (혈액형 · 우리말 · 감성 한 줄)',[['!혈액형 A','혈액형(A·B·O·AB)의 분위기와 오늘의 한 줄(재미용) · 안 쓰면 오늘의 내 혈액형 · 누구나'],['!우리말','오늘의 순우리말 낱말과 뜻 · 방 전체가 같은 것 · 누구나'],['!감성한줄','나를 위한 오늘의 따뜻한 한 줄 · 사람과 날짜별로 달라요 · 누구나']]],
 ['가볍게 즐기기 5 (칭호 · 도전 · 행운의 장소)',[['!오늘의칭호','이름·날짜로 정해지는 재미있는 칭호 · 이름을 쓰면 그 사람 것 · 누구나'],['!오늘의도전','오늘의 작은 생활 도전 한 가지 · 방 전체가 같은 것 · 누구나'],['!행운의장소','나를 위한 오늘의 행운 장소와 한마디 · 사람과 날짜별로 달라요 · 누구나']]],
 ['가볍게 즐기기 6 (운동 · 간식 · 노래 분위기)',[['!오늘의운동','오늘의 가벼운 운동 한 가지와 횟수 · 방 전체가 같은 것 · 누구나'],['!오늘의간식','이름·날짜로 정해지는 오늘의 간식 · 이름을 쓰면 그 사람 것 · 누구나'],['!오늘의노래분위기','오늘 듣기 좋은 노래 분위기(신청곡 고를 때 참고) · 사람과 날짜별로 달라요 · 누구나']]],
 ['가볍게 즐기기 7 (영화 · 취미 · 꿈 풀이)',[['!오늘의영화','이름·날짜로 정해지는 오늘 보기 좋은 영화 장르 · 이름을 쓰면 그 사람 것 · 누구나'],['!오늘의취미','오늘 가볍게 해 볼 취미 한 가지 · 방 전체가 같은 것 · 누구나'],['!꿈풀이 용','꿈 소재(용·물·하늘·꽃 등)의 좋은 풀이(재미용) · 소재를 안 쓰면 오늘의 내 꿈 · 누구나']]],
 ['가볍게 즐기기 8 (이름 풀이 · 하루 점수 · 색 조합)',[['!이름풀이','이름만으로 정해지는 기분 좋은 성격 한마디(재미용) · 이름을 쓰면 그 사람 것 · 누구나'],['!하루점수','이름·날짜로 정해지는 오늘 하루 점수(60~100점)와 한마디 · 이름을 쓰면 그 사람 것 · 누구나'],['!오늘의색조합','오늘 어울리는 색 두 가지와 코디 팁 · 방 전체가 같은 것 · 누구나']]],
 ['사람처럼 말하기 (뜸 들이기 · 기억 · 공감)',[['!사람처럼 켜기','대화 답에 타자 치듯 뜸 들이고 긴 말은 두 줄로 나눠 말하기(기본 켜짐) · 끄기·상태 · DJ 전용'],['!내기억','봇이 내가 최근 한 말에서 기억해 둔 것 보기(6시간 뒤 자동 삭제) · 누구나'],['!내기억지우기','봇이 기억한 내 이야기를 모두 지우기 · 누구나']]],
 ['소스코드 공개',[['!소스','봇 소스코드가 공개된 GitHub 주소 안내 · 웹 뷰어는 봇 주소 뒤에 /source (읽기 전용, 방송 모드 지원) · 누구나']]],
 ['가볍게 즐기기 카탈로그 1 (음료 · 점심 · 저녁 등)',[['!오늘의음료','음료 · 방 전체가 같은 것 · 누구나'],['!오늘의점심','점심 · 방 전체가 같은 것 · 누구나'],['!오늘의저녁','저녁 · 방 전체가 같은 것 · 누구나'],['!오늘의야식','야식 · 사람과 날짜별로 달라요 · 누구나'],['!오늘의디저트','디저트 · 사람과 날짜별로 달라요 · 누구나'],['!오늘의국물','국물 · 방 전체가 같은 것 · 누구나'],['!오늘의면요리','면요리 · 사람과 날짜별로 달라요 · 누구나'],['!오늘의간단요리 [이름]','간단요리 · 이름을 쓰면 그 사람 것 · 누구나']]],
 ['가볍게 즐기기 카탈로그 2 (장보기 · 집안일 · 정리정돈 등)',[['!오늘의장보기','장보기 · 방 전체가 같은 것 · 누구나'],['!오늘의집안일','집안일 · 방 전체가 같은 것 · 누구나'],['!오늘의정리정돈 [이름]','정리정돈 · 이름을 쓰면 그 사람 것 · 누구나'],['!오늘의청소','청소 · 사람과 날짜별로 달라요 · 누구나'],['!오늘의빨래','빨래 · 사람과 날짜별로 달라요 · 누구나'],['!오늘의수면','수면 · 방 전체가 같은 것 · 누구나'],['!오늘의아침루틴','아침루틴 · 방 전체가 같은 것 · 누구나'],['!오늘의저녁루틴','저녁루틴 · 사람과 날짜별로 달라요 · 누구나']]],
 ['가볍게 즐기기 카탈로그 3 (건강습관 · 스트레칭 · 물마시기 등)',[['!오늘의건강습관 [이름]','건강습관 · 이름을 쓰면 그 사람 것 · 누구나'],['!오늘의스트레칭','스트레칭 · 사람과 날짜별로 달라요 · 누구나'],['!오늘의물마시기 [이름]','물마시기 · 이름을 쓰면 그 사람 것 · 누구나'],['!오늘의옷차림','옷차림 · 사람과 날짜별로 달라요 · 누구나'],['!오늘의신발 [이름]','신발 · 이름을 쓰면 그 사람 것 · 누구나'],['!오늘의향기','향기 · 사람과 날짜별로 달라요 · 누구나'],['!오늘의침실꾸미기 [이름]','침실꾸미기 · 이름을 쓰면 그 사람 것 · 누구나'],['!오늘의휴식 [이름]','휴식 · 이름을 쓰면 그 사람 것 · 누구나']]],
 ['가볍게 즐기기 카탈로그 4 (힐링 · 주말계획 · 음악 장르 등)',[['!오늘의힐링 [이름]','힐링 · 이름을 쓰면 그 사람 것 · 누구나'],['!주말계획','주말계획 · 방 전체가 같은 것 · 누구나'],['!오늘의음악장르','음악 장르 · 방 전체가 같은 것 · 누구나'],['!오늘의책장르','책 장르 · 사람과 날짜별로 달라요 · 누구나'],['!오늘의게임장르','게임 장르 · 사람과 날짜별로 달라요 · 누구나'],['!오늘의보드게임 [이름]','보드게임 · 이름을 쓰면 그 사람 것 · 누구나'],['!오늘의산책코스','산책 코스 · 방 전체가 같은 것 · 누구나'],['!오늘의여행스타일','여행 스타일 · 사람과 날짜별로 달라요 · 누구나']]],
 ['가볍게 즐기기 카탈로그 5 (여행 준비물 · 데이트 코스 · 카페 분위기 등)',[['!오늘의여행준비물','여행 준비물 · 방 전체가 같은 것 · 누구나'],['!오늘의데이트코스 [이름]','데이트 코스 · 이름을 쓰면 그 사람 것 · 누구나'],['!오늘의카페분위기','카페 분위기 · 방 전체가 같은 것 · 누구나'],['!오늘의사진주제','사진 주제 · 사람과 날짜별로 달라요 · 누구나'],['!오늘의영상분위기','영상 분위기 · 방 전체가 같은 것 · 누구나'],['!오늘의전시관람 [이름]','전시 관람 · 이름을 쓰면 그 사람 것 · 누구나'],['!오늘의공연관람','공연 관람 · 사람과 날짜별로 달라요 · 누구나'],['!오늘의캠핑스타일','캠핑 스타일 · 방 전체가 같은 것 · 누구나']]],
 ['가볍게 즐기기 카탈로그 6 (드라이브 · 계절 활동 · 주말 나들이 등)',[['!오늘의드라이브 [이름]','드라이브 · 이름을 쓰면 그 사람 것 · 누구나'],['!오늘의계절활동','계절 활동 · 사람과 날짜별로 달라요 · 누구나'],['!오늘의주말나들이','주말 나들이 · 방 전체가 같은 것 · 누구나'],['!오늘의야외활동 [이름]','야외 활동 · 이름을 쓰면 그 사람 것 · 누구나'],['!오늘의실내활동','실내 활동 · 방 전체가 같은 것 · 누구나'],['!오늘의비오는날','비 오는 날 · 사람과 날짜별로 달라요 · 누구나'],['!오늘의눈오는날','눈 오는 날 · 사람과 날짜별로 달라요 · 누구나'],['!오늘의방송주제','방송 주제 · 방 전체가 같은 것 · 누구나']]],
 ['가볍게 즐기기 카탈로그 7 (신청곡 분위기 · 팟캐스트 주제 · 퀴즈 주제 등)',[['!신청곡분위기 [이름]','신청곡 분위기 · 이름을 쓰면 그 사람 것 · 누구나'],['!오늘의팟캐스트','팟캐스트 주제 · 방 전체가 같은 것 · 누구나'],['!오늘의퀴즈주제','퀴즈 주제 · 사람과 날짜별로 달라요 · 누구나'],['!오늘의노래부를때 [이름]','노래 부를 때 · 이름을 쓰면 그 사람 것 · 누구나'],['!오늘의다짐','다짐 · 방 전체가 같은 것 · 누구나'],['!오늘의감사','감사 · 방 전체가 같은 것 · 누구나'],['!오늘의덕담','덕담 · 방 전체가 같은 것 · 누구나'],['!오늘의아침인사','아침인사 · 방 전체가 같은 것 · 누구나']]],
 ['가볍게 즐기기 카탈로그 8 (저녁인사 · 방송인사 · 마음날씨 등)',[['!오늘의저녁인사','저녁인사 · 방 전체가 같은 것 · 누구나'],['!오늘의방송인사','방송인사 · 방 전체가 같은 것 · 누구나'],['!오늘의마음기상','마음날씨 · 방 전체가 같은 것 · 누구나'],['!오늘의집중팁','집중팁 · 방 전체가 같은 것 · 누구나'],['!오늘의공부법','공부법 · 방 전체가 같은 것 · 누구나'],['!오늘의휴식팁','휴식팁 · 방 전체가 같은 것 · 누구나'],['!오늘의기분전환','기분전환 · 사람과 날짜별로 달라요 · 누구나'],['!오늘의스트레스','스트레스해소 · 사람과 날짜별로 달라요 · 누구나']]],
 ['가볍게 즐기기 카탈로그 9 (목표 · 습관 · 자존감 등)',[['!오늘의목표한줄','목표 · 사람과 날짜별로 달라요 · 누구나'],['!오늘의습관','습관 · 사람과 날짜별로 달라요 · 누구나'],['!오늘의자존감','자존감 · 사람과 날짜별로 달라요 · 누구나'],['!오늘의용기','용기 · 사람과 날짜별로 달라요 · 누구나'],['!오늘의출근한줄','출근한줄 · 사람과 날짜별로 달라요 · 누구나'],['!오늘의퇴근한줄','퇴근한줄 · 사람과 날짜별로 달라요 · 누구나'],['!오늘의칭찬 [이름]','칭찬 · 이름을 쓰면 그 사람 것 · 누구나'],['!오늘의응원 [이름]','응원 · 이름을 쓰면 그 사람 것 · 누구나']]],
 ['가볍게 즐기기 카탈로그 10 (사과인사 · 고백멘트 · 우정한줄 등)',[['!오늘의사과 [이름]','사과인사 · 이름을 쓰면 그 사람 것 · 누구나'],['!오늘의고백멘트 [이름]','고백멘트 · 이름을 쓰면 그 사람 것 · 누구나'],['!오늘의우정한줄 [이름]','우정한줄 · 이름을 쓰면 그 사람 것 · 누구나'],['!오늘의가족한줄 [이름]','가족한줄 · 이름을 쓰면 그 사람 것 · 누구나'],['!오늘의시험응원 [이름]','시험응원 · 이름을 쓰면 그 사람 것 · 누구나'],['!오늘의면접응원 [이름]','면접응원 · 이름을 쓰면 그 사람 것 · 누구나'],['!오늘의초능력','초능력 · 사람과 날짜별로 달라요 · 누구나'],['!오늘의마법주문','마법주문 · 사람과 날짜별로 달라요 · 누구나']]],
 ['가볍게 즐기기 카탈로그 11 (전생직업 · 미래직업 · 꿈의직업 등)',[['!오늘의전생직업 [이름]','전생직업 · 이름을 쓰면 그 사람 것 · 누구나'],['!오늘의미래직업 [이름]','미래직업 · 이름을 쓰면 그 사람 것 · 누구나'],['!오늘의꿈의직업','꿈의직업 · 사람과 날짜별로 달라요 · 누구나'],['!오늘의요정이름 [이름]','요정이름 · 이름을 쓰면 그 사람 것 · 누구나'],['!오늘의별명짓기 [이름]','별명 · 이름을 쓰면 그 사람 것 · 누구나'],['!오늘의방송별명 [이름]','방송별명 · 이름을 쓰면 그 사람 것 · 누구나'],['!오늘의캐릭터유형 [이름]','캐릭터 · 이름을 쓰면 그 사람 것 · 누구나'],['!오늘의마스코트','마스코트 · 방 전체가 같은 것 · 누구나']]],
 ['가볍게 즐기기 카탈로그 12 (수호동물 · 식물 · 꽃말 등)',[['!오늘의수호동물 [이름]','수호동물 · 이름을 쓰면 그 사람 것 · 누구나'],['!오늘의식물','식물 · 방 전체가 같은 것 · 누구나'],['!오늘의꽃말','꽃말 · 방 전체가 같은 것 · 누구나'],['!오늘의보석','보석 · 방 전체가 같은 것 · 누구나'],['!오늘의행운템','행운템 · 사람과 날짜별로 달라요 · 누구나'],['!오늘의행운방향','행운방향 · 사람과 날짜별로 달라요 · 누구나'],['!오늘의행운시간','행운시간 · 사람과 날짜별로 달라요 · 누구나'],['!오늘의하늘말','하늘말 · 방 전체가 같은 것 · 누구나']]],
 ['가볍게 즐기기 카탈로그 13 (구름모양 · 탈것 · 섬이름 등)',[['!오늘의구름','구름모양 · 방 전체가 같은 것 · 누구나'],['!오늘의탈것','탈것 · 사람과 날짜별로 달라요 · 누구나'],['!오늘의섬이름 [이름]','섬이름 · 이름을 쓰면 그 사람 것 · 누구나'],['!오늘의모험','모험 · 방 전체가 같은 것 · 누구나'],['!오늘의외계인인사','외계인인사 · 방 전체가 같은 것 · 누구나'],['!오늘의로봇한마디','로봇한마디 · 방 전체가 같은 것 · 누구나'],['!오늘의요일마법','요일마법 · 방 전체가 같은 것 · 누구나'],['!오늘의계절한마디','계절한마디 · 사람과 날짜별로 달라요 · 누구나']]],
 ['같이 놀기 (마니또 · 릴레이 · 이모지 퀴즈)',[['!마니또','오늘 하루 나만 아는 비밀 친구(최근 채팅한 사람 중)와 가벼운 미션을 받아요 · 같은 날은 같은 짝 · 누구나'],['!릴레이 [문장]','한 사람이 한 문장씩 이어 쓰는 릴레이 소설 · 연달아 못 써요 · !릴레이 결과 로 지금까지 보기 · DJ 전용: !릴레이 시작 제시어 / !릴레이 끝'],['!이모지퀴즈 [단어]','이모지를 보고 단어 맞히기 · 인자 없이 치면 문제 다시 보기 · !이모지퀴즈 힌트 · DJ 전용: !이모지퀴즈 시작 / 포기 (10분 뒤 자동 종료)']]],
 ['귀여운 말투 (귀염 · 애교)',[['!말씨 [존댓말|반말|반항|섞기|친해지기|상태|미리보기]','봇 말끝을 바꿔요. 반말 · 반항(퉁명스러운 귀여운 반항) · 섞기(존댓말하다 가끔 반말) · 친해지기(처음엔 존댓말, 1시간 동안 점점 반말) · 미리보기(같은 문장을 말씨별로 보여 줘요). !반말 · !존댓말 · !반항 으로 줄여 써도 돼요 · DJ 전용 · 귀염과 함께 쓸 수 있음'],['!귀염 [켜기|끄기|약하게|보통|강하게|최강|상태]','봇 답을 귀엽고 사랑스러운 해요체·"~"·이모티콘으로 다듬고, 봇이 먼저 말을 걸 때마다 애교를 더하는 말투 설정 · 최강은 이모티콘 3개·말끝 "~~" · DJ 전용 (기본 켜짐)']]],
 ['DJ 운영 도구 (점검 · 도배 방지 · 마무리 · 복귀 안내)',[['!봇점검','봇 연결·전송 대기·실패·마지막 응답을 한 줄로 점검 · DJ 전용'],['!도배방지 [켜기|끄기|상태]','같은 말 5번 또는 8번 연속이면 1분 동안 봇이 응답하지 않는 도배 방지 설정 · DJ 전용 (DJ·꺼 둔 방은 제외)'],['!마무리','방송 시간·신청곡·인기곡·후원·출석을 모은 마무리 인사 보내기 · DJ 전용 (DJ가 "오늘 방송은 여기까지"라고 채팅하면 자동으로 보냄)'],['!자리비움 10분 / !잠시 / !상태 커피 5분','자리 비움을 알리고 복귀 예정 시간까지 안내 · DJ 전용'],['!언제','DJ가 언제 돌아오는지 확인 · 누구나']]],
 ['초성 퀴즈 · 끝말잇기 순위',[['!초성','초성 퀴즈 내기 (3분) · 누구나'],['!초성 정답','초성 퀴즈 정답 맞히기 (먼저 맞힌 사람이 1승) · 누구나'],['!초성 힌트','첫 글자 힌트 · 누구나'],['!초성 포기','초성 퀴즈 끝내고 정답 보기 · DJ 전용'],['!초성순위','초성 퀴즈 누적 순위 · 누구나'],['!끝말순위','끝말잇기 누적 승수·이은 단어 순위 · 누구나']]],
 ['오늘의 연애운 · 금전운 · 건강운 · 박수 · 커피',[['!연애운','오늘의 연애운 점수 (사람마다, 하루 동안 같은 결과) · 누구나'],['!금전운','오늘의 금전운 점수 · 누구나'],['!건강운','오늘의 건강운 점수 · 누구나'],['!박수','박수 보내기 · 오늘 누적 박수 횟수 · 누구나'],['!커피','오늘의 한 잔 추천 · 누구나']]],
 ['날짜 · 새해 · 별명 · 위로',[['!날짜','오늘 날짜와 요일 (한국 시간) · 누구나'],['!새해','다가오는 새해까지 남은 날수 · 누구나'],['!별명','오늘의 재미용 별명 (사람마다, 하루 동안 같은 결과) · 누구나'],['!위로','따뜻한 위로 한마디 · 누구나']]],
 ['오늘의 럭키 · 타로 · 몇시',[['!럭키','오늘의 행운의 색·숫자·아이템 (사람마다, 하루 동안 같은 결과) · 누구나'],['!타로','오늘의 타로 카드 한 장과 한마디 (사람마다, 하루 동안 같은 결과) · 누구나'],['!몇시','지금 한국 시간 알려 주기 · 누구나']]],
 ['궁합 · 오늘의 기분 · 추천곡',[['!궁합 바다','나와 바다님의 오늘 궁합 점수 (재미용, 하루 동안 같은 값) · 누구나'],['!기분 신남','오늘 내 기분 남기기: 신남·좋음·설렘·보통·피곤·우울 (다시 고르면 바뀜) · 누구나'],['!기분','오늘 청취자들의 기분 모아 보기 (하루 단위) · 누구나'],['!추천곡','최근 재생한 곡 중 하나를 추천 · 누구나']]],
 ['신청곡 통계 · 청취자 인사 (인기곡 · 신청왕 · 하이파이브 · 축하)',[['!인기곡','최근 재생한 곡 중 많이 불린 곡 TOP 5 · 누구나'],['!신청왕','신청곡을 가장 많이 한 청취자 TOP 3 · 누구나'],['!하이파이브 바다','다른 청취자와 하이파이브 (이름만 불러 줘요) · 누구나'],['!축하 바다 생일 축하해요','다른 청취자 축하하기 (말은 40자 이내, 생략 가능) · 누구나']]],
 ['재미 명령 (로또 · 랜덤 · 건배 · 굿나잇 · 명언)',[['!로또','행운의 번호 6개 (1~45, 재미용) · 누구나'],['!랜덤 100','1~100 중 숫자 하나 (!랜덤 5 10 은 5~10) · 누구나'],['!건배','다 같이 건배 · 오늘 건배 횟수가 올라가요 (한국 시간 하루 기준) · 누구나'],['!굿나잇','잠자리 인사 (!잘자 도 같아요) · 누구나'],['!명언','힘이 되는 한마디 · 누구나']]],
 ['DJ 안내 카드 (규칙 · 소개 · 링크) · 출석 현황',[['!규칙','DJ가 적어 둔 방송 규칙 보기 · 누구나'],['!소개','DJ 소개 보기 · 누구나'],['!링크','DJ 링크(SNS·팬카페 등) 보기 · 누구나'],['!규칙 설정 욕설 금지, 서로 존중해요','DJ 전용 · 규칙 저장 (!소개 설정 …, !링크 설정 … 도 같은 방식, 150자)'],['!규칙 지우기','DJ 전용 · 규칙 삭제 (!소개 지우기, !링크 지우기)'],['!출석현황','오늘 출석한 청취자 수와 최장 연속 출석 · 누구나']]],
 ['방송 도구 (디데이 · 골라줘 · 응원 · 신청접수)',[['!디데이','등록된 디데이(기념일·정규 방송 등) 목록과 남은 날 · 누구나'],['!디데이 설정 2027-01-01 새해','DJ 전용 · 디데이 저장 (12-25처럼 월-일도 가능, 최대 5개, 같은 이름은 덮어쓰기)'],['!디데이 삭제 1','DJ 전용 · 번호나 이름으로 디데이 삭제'],['!골라줘 치킨 피자 족발','결정 못 할 때 봇이 하나 골라 줘요 (2~10개, 띄어쓰기·쉼표 구분) · 누구나'],['!동전','동전 던지기 (앞면/뒷면) · 누구나'],['!응원','DJ 응원하기 · 오늘 응원 횟수가 올라가요 (한국 시간 하루 기준) · 누구나'],['!신청접수','신청곡 접수가 열려 있는지 확인 · 누구나'],['!신청접수 on / off','DJ 전용 · 신청곡 접수 열기·닫기 (관리 화면 「신청곡 받기」와 같아요)']]],
 ['후원 순위 · 오늘의 주제',[['!후원순위','이번 방송 후원 스푼 순위 (🥇🥈🥉, 길면 !후원순위 2) · 누구나'],['!내후원','내 이번 방송 후원 스푼·순위·앞 순위까지 남은 스푼 · 누구나'],['!주제','DJ가 정한 오늘의 주제 보기 · 누구나'],['!주제 오늘은 여행 이야기','DJ 전용 · 오늘의 주제 정하기 (60자, "!주제 지우기"로 삭제)']]],
 ['후원 메뉴판 (스푼 금액별 리액션)',[['!메뉴판','DJ가 직접 입력한 스푼 금액별 리액션 목록 보기 (예: 1스푼 · 힝구 / 5스푼 · 구구까까 / 30스푼 · 토리토리도토리). 처음엔 비어 있어요'],['!메뉴판 2','목록이 길면 다음 페이지'],['!룰렛','룰렛 게임이 꺼져 있으면 !메뉴판과 같아요'],['!메뉴판 입력','DJ 전용 · 메뉴판 입력 시작 → 이어서 "1 힝구", "5 구구까까"처럼 한 줄씩 적으면 바로 추가, !메뉴판 완료 로 끝 (10분 입력 없으면 자동 종료)'],['!메뉴판 완료','DJ 전용 · 메뉴판 입력 끝내기'],['!메뉴판 추가 1 힝구','DJ 전용 · 1스푼 리액션 등록 (같은 금액이면 문구 수정, "1스푼 힝구"도 가능, !메뉴판 등록 도 같음)'],['!메뉴판 추가 1 힝구 / 5 구구까까 / 30 토리토리도토리','DJ 전용 · 여러 개를 / 로 나눠 한 번에 등록'],['!메뉴판 삭제 30','DJ 전용 · 30스푼 리액션 삭제'],['!메뉴판 초기화 확인','DJ 전용 · 메뉴판 리액션 모두 지우기 (제목은 그대로)'],['!메뉴판 제목 🩷 Spoon Reaction 🩷','DJ 전용 · 메뉴판 맨 위 제목 (40자, "!메뉴판 제목 지우기"로 기본)'],['후원 감사','후원이 들어오면 그 금액의 메뉴판 문구로 감사 인사 (없으면 기본 인사)']]],
 ['AI · 채팅 · 오늘의 추천', [['!자동운영 on / off / 상태','DJ 자동 운영 프로필'],['!채팅 질문','AI와 자유로운 대화 (질문·최근 대화를 OpenAI에 전송, 서버 키 설정 필요)'],['!채팅 초기화','내 스푼 AI 대화 문맥 삭제'],['그냥 말하기 (! 없이)','"안녕하세요", "메이트야 뭐해?", "서울 날씨 어때?", "이번주 각 지역별 전국날씨", "광주 맛집 추천해줘"처럼 명령어 없이 말해도 대답 · 자동채팅 메뉴에서 대화 방식·봇 이름 설정'],['!채팅방','DJ가 열어둔 별도 앱 채팅방 주소'],['!전국날씨 1','17개 시·도 대표 지점 · 1~3페이지'],['!날씨 서울','지역의 현재 날씨'],['!전국날씨 내일','내일 17개 시·도 예보 (페이지 지원)'],['!전국날씨 이번주','전국 시·군·구별 월~일 예보 · 페이지 지원'],['!전국날씨 다음주','전국 시·군·구별 다음 주 월~일 예보'],['!전국날씨 다음주 화요일','해당 요일의 지역별 예보'],['!날씨 서울 다음주','서울 다음 주 일별 예보'],['!이번주 대한민국 각 지역별 전국날씨','전국 전체 지역 주간 예보'],['!전국날씨 다음주 서울 2','시·도별 세부 지역 페이지'],['!여행 서울 강남구 다음주','관광·숙박·교통·날씨 종합 안내'],['!관광 부산 해운대구','관광지 실제 검색 결과'],['!숙박 제주 서귀포시','숙소·업체 지도와 원문'],['!교통 서울 강남구','기차·버스·항공·지하철 시설 검색'],['!계절옷차림 서울 강남구 겨울','계절 준비물과 실제 예보에 따른 옷차림'],['!맛집추천 전국','전국에서 날짜별 세 지역의 맛집 검색'],['!카페추천 전국','전국에서 날짜별 세 지역의 카페 검색'],['!맛집 전국 1','전국 지역 안내 · 1~5페이지'],['!맛집 부산 국밥','지역·음식으로 검색, 앱에서 최대 1000곳 탐색'],['!맛집 광주 점심','지역과 아침·점심·저녁으로 네이버 검색'],['!카페추천 광주, 동구, 동명동','시·도와 구·동을 쉼표나 공백으로 구분'],['!맛집추천 경기, 수원시, 영통구, 이의동','시·구·군·동 같은 세부 지역을 순서대로 검색'],['!맛집추천 / !추천맛집','맛집 별칭 · 지역 없이 입력 후 2분 내 지역 응답'],['!카페추천 / !추천카페','카페 별칭 · !취소로 지역 입력 취소'],['!맛집 도움말 / !카페 도움말','검색 사용법 · !카페 전국 1로 전국 지역 목록']]],
 ['시작과 프로필',[['!내정보 생성','처음 이용하는 청취자 프로필 생성'],['!내정보','내 EXP·PT·복권 확인'],['!출석','하루 한 번 출석하고 복권 받기'],['!정규시간','DJ 정규 방송 시간 확인 ("정규시간"이라고만 써도 됨)'],['!다음방송','다음 정규 방송 요일·시각과 남은 시간'],['!생일 12-25','내 생일 등록 (월·일만) · 그날 채팅하면 봇이 축하 · !생일 지우기'],['!생일 오늘','오늘 생일인 청취자 보기'],['!방문','내가 이 방송에 온 날 수와 다음 기념 방문까지 남은 날'],['!타이머','DJ가 맞춘 타이머의 남은 시간'],['!사연 오늘 시험 끝났어요!','DJ에게 사연 보내기 (5~150자, 한 사람 2개까지) · !사연 취소'],['!익명사연 내용','이름 없이 사연 보내기'],['!휴방','예정된 휴방일 보기'],['!전체 애청지수 [페이지]','이 방송 청취자의 자체 애청지수 합계와 순위'],['!랭킹 [페이지]','애청지수 순위 확인'],['!랭킹조회 / !랭크조회','이 방송 DJ의 일라디·월라디 순위와 이전·현재 넥스트초이스 등급, 다음 등급까지 남은 등수'],['!초이스','이번 달 방송일수·시간과 넥스트초이스 등급별 기준(Normal 15일·30시간, Top·Star 20일·45시간) 비교'],['!초이스안내','Choice DJ 티어별 선정 순위·정산 비율·환전 처리일 안내']]],
 ['게임',[['!게임 상태','청취자도 게임 상태 확인 가능'],['!목표','DJ가 정한 스푼 목표 진행 상황 보기'],['!채팅순위','이번 방송 채팅왕 순위 TOP 5 · !내채팅 으로 내 순위와 앞 사람까지 남은 개수'],['!칭찬 별님','봇이 칭찬 한마디 (이름 없으면 나에게)'],['!말투학습 졸려 => 노래 듣고 푹 자요~','DJ: 이 방송 봇 말투 가르치기 · !말투좋아 / !말투별로 (방금 봇 말 평가) · !말투목록 · !말투삭제 번호'],['!선물 하늘 100','내 PT를 다른 청취자에게 선물 (한 번·하루 최대 1만PT)'],['!실드','지금 실드 개수 · DJ: !실드 +3 / !실드 -1 / !실드 초기화'],['!아재개그','넌센스 문제 · !아재개그 정답 으로 답 보기'],['!끝말잇기','끝말잇기 시작·현황 · !잇기 단어 로 이어 가기 (DJ: !끝말잇기 종료)'],['!뭐먹지 야식','메뉴 하나 골라 주기 (아침·점심·저녁·야식·간식)'],['!게임 on','기본 게임 켜기 · DJ 전용 잠금이 켜지면 청취자는 변경할 수 없어요.'],['!낚시 on','청취자도 낚시 켜기 가능'],['!홀짝 on','청취자도 홀짝 켜기 가능'],['!낚시','낚시 실행 · 게임 ON 필요'],['!복권 자동','보유 복권 전부 자동 추첨 · 총 EXP와 남은 수량 표시'],['!복권 3 6 9','복권 1장 사용 · 서로 다른 숫자 3개'],['!홀 100','홀에 100 PT 베팅 · 게임 ON 필요'],['!가위바위보 바위','가위바위보 한 판 · PT·EXP 변동 없음'],['!주사위','1~6 주사위 한 번 굴리기'],['!주사위 자동','주사위 한 번 굴리기 · !주사위와 같은 동작'],['!주사위 4','1~6 주사위 숫자 맞히기'],['!숫자맞히기 50','1~100 숫자를 7번 안에 맞히기'],['!퀴즈','초성·분류 힌트 · 30분 이내 정답 시 EXP/복권 확률 보상'],['서울  /  !서울','퀴즈가 진행 중이면 !정답 없이 정답만 입력해도 정답 처리(느낌표를 붙여도 됨) · 일반 채팅의 틀린 말에는 반응하지 않고, 개인 문제 중 틀린 !낱말에는 초성 힌트 · 보상은 회차당 한 번'],['!정답 서울','예전처럼 명령어로 입력해도 같은 결과 · 틀리면 초성 힌트를 다시 알려줌'],['!포기  /  !퀴즈 포기','개인 문제 정답 확인 후 종료'],['!자동퀴즈 on 10','DJ: 10분 간격 · 무정답이면 최대 5분 뒤 힌트와 정답 공개'],['!자동퀴즈 off','DJ: 자동 출제와 진행 중인 공용 문제 종료'],['!자동퀴즈 상태','DJ: 자동 출제 상태 확인'],['!도감 [페이지]','잡은 물고기 확인'],['!룰렛','DJ 설정 확률로 추첨 · 당첨은 킵, 꽝은 사용내역에 기록']]],
 ['아이템과 보유 정보',[['!아이템 상점','판매 상품 확인'],['!아이템 구매 2','상점 번호로 아이템 구매'],['!구매 희귀 물고기','번호·아이템 이름(일부)으로 구매 가능'],['!아이템 사용 2','보유 아이템 사용 (번호·이름)'],['!가방','보유 아이템 확인'],['!버프','남은 효과 시간 확인'],['!킵','DJ·청취자 모두 내 보유 보상 조회 · 프로필 자동 생성 · 매달 말일 23:59:59(한국 시간)가 지나면 보유 킵과 사용 내역 모두 강제 초기화'],['!킵 사용 1','내 1번 보상 1개 사용 · 보유 목록에서 제거하고 완료 내역 저장'],['!킵 완료','내 킵 사용 완료 내역 조회'],['!킵 취소','가장 최근 사용 취소 · 보유 목록으로 복원'],['!킵 취소 1','완료 목록의 1번 사용 취소 · 번호·보상명 지정 가능']]],
 ['신청곡과 안내',[['!신청곡 가수 - 제목','신청곡 접수'],['!신청취소','마지막으로 신청한 본인 대기곡 취소'],['!신청취소 2','전체 대기열 2번 곡이 본인 신청곡일 때 취소'],['!신청곡목록 [페이지]','대기 중인 신청곡 확인'],['!이전곡','DJ: 이전곡 선택 → !재생 / 청취자: 제목 조회'],['!현재곡','현재곡 확인'],['!다음곡','DJ: 다음 대기곡 선택 → !재생 / 청취자: 제목 조회'],['!재생','DJ 전용 · 선택곡 재생 또는 현재곡 이어서 재생'],['!멈춤','DJ 전용 · 현재 재생 일시정지'],['!삭제 [번호]','DJ 전용 · !삭제 후 번호 입력 또는 !삭제 2'],['!이전곡 삭제','가수·곡명 입력 → 이전곡·완료 기록 삭제'],['!다음곡 삭제','가수·곡명 입력 → 대기곡 삭제'],['!보이스카드','DJ의 별도 음성메시지 접수 링크'],['!스푼','충전 안내와 공식 링크 · 링크를 눌러 이동'],['!공지','DJ 공지 확인'],['!도움말','사용 가능한 명령 확인 (!명령어 도 같아요)']]],
 ['DJ 전용',[['!정규시간 설정 매주 월·수·금 밤 10시','정규 방송 시간 등록 (!정규시간 지우기)'],['!타이머 10분 노래 끝','30초~3시간 뒤 봇이 "⏰ 타이머 끝!" 알림 · !타이머 취소 (최대 5개)'],['!사연','다음 사연을 채팅에 띄워 읽기 · !사연 목록 · !사연 비우기'],['!밸런스','둘 중 하나 고르는 질문으로 10분 투표 시작 · !투표 종료로 결과 발표'],['!봇상태','봇이 대화하는지, 안 한다면 왜인지와 켜는 방법을 한 줄로 (누구나)'],['!봇수다 조용','봇이 얼마나 말할지 한 번에 바꾸기 · 끄기(명령어만) / 조용 / 보통 / 활발(기본) / 최고(활발보다 더 자주·길게) · !봇수다 로 지금 단계 보기'],['!봇이름 별이봇','이 방송의 봇 이름 바꾸기 · !봇이름 표시 on 이면 봇 채팅 앞에 [별이봇]이 붙어요'],['!채팅왕','이번 방송 채팅 1위 발표 + 룰렛 찬스 (룰렛 켜짐) · !채팅순위 초기화'],['!목표 1000 생일 케이크','스푼 목표 게이지 시작 · 50%·100%에 채팅 알림 · !목표 끝'],['!추첨 2 10분','최근 10분 채팅한 청취자 중 2명 무작위 당첨 (기본: 30분 · 1명)'],['!휴방 12-10 / !휴방 내일','휴방일 등록 · !다음방송·!정규시간에 함께 안내 · !휴방 취소 12-10'],['!봇끄기 (!강퇴) / !봇켜기','봇을 잠시 끄거나 다시 켜기 (DJ만 가능)'],['!게임 off','게임 끄기는 DJ만 가능'],['!낚시 off','낚시 끄기는 DJ만 가능'],['!홀짝 off','홀짝 끄기는 DJ만 가능'],['!복권지급 닉네임 3','@닉네임 일부·ID·비공개 연결 이메일로 지급 · 여러 명 일치 시 더 구체적으로 입력 · 음수 회수'],['!복권지급 전체 3','등록된 모든 청취자에게 3장씩 지급 · 1~1,000장 · 수량 필수 · 회수는 불가'],['!계정연결 닉네임 @스푼아이디','스푼 프로필의 @아이디를 청취자와 한 번 연결 · 이후 !복권지급 @스푼아이디 3 으로 지급'],['!대결 청 / !대결 백','팀 대결 참가 · 참가 후 후원한 스푼이 팀 합계에 더해지고 목표 스푼(기본 100)을 먼저 모은 팀이 승리 · !대결 현황으로 확인'],['!대결 시작 5','DJ 전용 · 5분 청팀 vs 백팀 대결 시작 (!대결 시작 5 200처럼 목표 스푼 지정 가능) · !대결 종료 / !대결 취소 · !대결 개인 시작 5는 개인 순위 대결'],['!랭킹등록 월 45','DJ 전용 · 일라디·월라디·지난달 순위 입력 (!랭킹등록 일 12 · 지난달 85 · 초기화) · 초이스 등급은 월라디 순위로 자동 계산'],['!복권 초기화 @고유ID','지정 청취자의 복권을 0장으로 초기화 · EXP·PT 유지'],['!조용 on','조용 모드 켜기'],['!조용 off','조용 모드 끄기']]]
];
// (위 명령어 배열 끝. 이 아래부터는 검색·저장 안 한 변경 표시·명령어 안내 화면 같은 일반 코드입니다.)
// 검색창 HTML. key 별로 입력값을 filters 에 보관합니다.
// data-filter 속성 값(fans/records/help)이 filters 의 키이며, 입력할 때마다 아래 'input' 이벤트 위임에서 filters 값을 갱신하고 applyFilter() 를 부릅니다.
// #filter-count 는 'N / 전체건수' 를, #filter-empty 는 결과가 없을 때의 안내 문구(hidden 속성으로 숨김/표시)를 담는 자리입니다.
function searchBox(key,label){return `<div class="search-toolbar"><label class="search-field">검색<input type="search" data-filter="${key}" value="${esc(filters[key])}" placeholder="${label}" aria-label="${label}"></label><span id="filter-count" class="small"></span></div><p id="filter-empty" class="empty" hidden>검색 결과가 없습니다. 다른 검색어를 입력하세요.</p>`;}
// 검색어로 [data-search] 줄을 숨기고/보이고, 그룹 카드가 통째로 비면 카드도 숨깁니다. 'N / 전체' 건수 표시도 갱신합니다.
// 동작 순서: (1) 검색어 q 를 앞뒤 공백 제거·소문자(한국어 로케일) 로 바꿈 (2) data-search 가 있는 모든 줄(rows)을 돌며 q 를 포함하지 않으면 hidden=true
// (3) 보이는 줄이 하나도 없는 그룹(data-command-group)은 가장 가까운 .card 를 통째로 숨김 (4) 보이는 건수/전체 건수와 '결과 없음' 문구를 갱신. 검색창이 없는 화면이면 첫 줄에서 바로 return 합니다.
// hidden 은 HTML 의 기본 속성으로, true 이면 화면에서 사라지지만 DOM 에는 남아 있어 검색어를 지우면 바로 다시 나타납니다.
function applyFilter(){const input=$('[data-filter]');if(!input)return;const q=input.value.trim().toLocaleLowerCase('ko-KR');let count=0;const rows=[...document.querySelectorAll('[data-search]')];rows.forEach(row=>{row.hidden=!row.dataset.search.toLocaleLowerCase('ko-KR').includes(q);if(!row.hidden)count++;});document.querySelectorAll('[data-command-group]').forEach(group=>group.closest('.card').hidden=![...group.querySelectorAll('[data-search]')].some(row=>!row.hidden));$('#filter-count').textContent=`${count} / ${rows.length}건`;$('#filter-empty').hidden=!q||count>0;}
// 저장 안 한 변경 표시(dirty)를 바꾸고 저장 바를 갱신합니다.
function setDirty(value){dirty=value;updateDirty();}
// dirty 값에 따라 하단 저장 바 표시와 body 클래스를 맞춥니다.
function updateDirty(){const bar=$('#save-bar');if(bar)bar.hidden=!dirty;document.body.classList.toggle('has-unsaved',dirty);}
// 화면 이동·새로 고침 전 '저장하지 않은 변경'을 확인하는 가드. 이동해도 되면 true.
function mayLeave(){return !dirty||confirm('저장하지 않은 변경사항이 있습니다. 저장하지 않고 이동할까요?');}
// 입력 이벤트 위임: 테스트 신원 기억, 검색 필터 적용, 룰렛 확률 미리보기, 설정 입력이 바뀌면 dirty 표시.
document.addEventListener('input',e=>{const el=e.target;if(el.matches('#test-form input[name=message]'))updateTestReadiness();if(el.matches('#test-user,#test-name,#test-dj')){testIdentity={user:$('#test-user').value,name:$('#test-name').value,dj:$('#test-dj').checked};persistHistory();updateTestReadiness();}if(el.dataset.filter){filters[el.dataset.filter]=el.value;applyFilter();return;}if(el.matches('[data-roulette]'))updateRouletteOdds();if(el.matches('[data-setting],[data-field],[data-item-enabled],[data-fish],[data-notice],[data-menu],[data-roulette],[data-reply],[data-quiz],#auto-chat-messages,#banned'))setDirty(true);});
// 저장 안 한 변경이 있으면 브라우저의 '떠나시겠어요?' 확인을 띄웁니다.
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
// [help] 명령어 안내 화면: commandGroups 를 그룹별 카드·표로 그리고 검색(data-search)을 붙입니다.
function helpWorkspace(){return searchBox('help','명령어 또는 기능 검색')+`<div class="note">📘 <a href="/studio-guide">첫 방송 가이드</a> · <a href="/studio-guide?role=fan">청취자 가이드</a> · <a href="/guide.pdf" target="_blank" rel="noopener">봇 사용 가이드 (PDF)</a>부터 보세요. 다른 DJ에게는 <strong>${esc(location.origin)}/start</strong> 주소를 알려 주면 바로 연결할 수 있어요.</div><div class="note">청취자는 먼저 <strong>!내정보 생성</strong>을 입력해야 합니다. 개인 대기시간 ${room.settings.cooldown}초와 방송 응답 간격 ${room.settings.responseGap}초가 적용됩니다.</div><div class="grid two">${commandGroups.map(([title,commands])=>card(title,`<div class="command-list" data-command-group>${commands.map(([cmd,desc])=>`<div class="command-entry" data-search="${esc(cmd+' '+desc)}"><div><code>${esc(cmd)}</code><p class="small">${esc(desc)}</p></div>${room.id==='demo'?`<button data-test-command="${esc(cmd)}" data-page="test">테스트</button>`:''}</div>`).join('')}</div>`)).join('')}</div>`;}
// [test] 명령어 테스트 화면(데모 방 전용): 입력 카드, 대화창, 모의 후원, 청취자 성장 기록.
function testWorkspace(){if(room.id!=='demo')return empty('명령어 테스트는 로컬 테스트 모드에서만 사용할 수 있습니다.');return `<div class="grid test-layout"><div>${testPanel()}<button data-action="test-like" style="margin-top:12px">♥ 좋아요 이벤트 테스트</button>${donationTestPanel()}</div><div class="stack">${card('빠른 명령어',`<p class="small">명령을 선택하면 입력창에 채워집니다. 내용을 확인한 후 전송하세요.</p><div class="command-chips">${['!내정보 생성','!출석','!내정보','!게임 on','!게임 off','!게임대기','!낚시','!슬롯','!주사위 100','!게임전적','!후원확률','!보상함','!후원룰렛 3','!복권 자동','!복권 3 6 9','!복권 초기화 @고유ID','!아이템 상점','!룰렛','!가위바위보 바위','!주사위','!주사위 자동','!주사위 4','!숫자맞히기 50','!퀴즈','!정답 서울','!포기','!퀴즈 포기','!자동퀴즈 on 10','!자동퀴즈 상태','!자동퀴즈 off','!보이스카드','!스푼','!신청곡 가수 - 제목','!이전곡','!현재곡','!다음곡','!재생','!멈춤','!삭제 1','!게임 상태','!대결 시작 5','!대결 청','!대결 백','!대결 현황','!대결 종료','!대결 개인 시작 5','!랭킹조회','!초이스','!초이스안내','!랭킹등록 월 45','!복권지급 전체 3','!계정연결 닉네임 @아이디','!옷차림 서울','!옷차림 서울 강남구','!옷차림 전국'].map(cmd=>`<button data-test-command="${esc(cmd)}">${esc(cmd)}</button>`).join('')}</div>`)}<div id="listener-progress">${profileCard(testIdentity.user)}</div>${card('테스트 상태',`<div class="line"><span>등록 청취자</span><strong>${Object.keys(room.users).length}명</strong></div><div class="line"><span>낚시 / 홀짝</span><strong>${room.settings.fishing?'ON':'OFF'} / ${room.settings.odd?'ON':'OFF'}</strong></div><div class="line"><span>대기 신청곡</span><strong>${room.songs.length}곡</strong></div><div class="line"><span>퀴즈 / 정답 보상</span><strong>${room.settings.quiz?'ON':'OFF'} / ${num(room.settings.quizExp)} EXP</strong></div><p class="small">${room.settings.gameControlDjOnly?'게임 전환은 DJ 전용입니다.':'기본 게임은 청취자도 켤 수 있습니다. 끄기는 DJ 전용입니다.'} 공통 대기 ${room.settings.cooldown}초 · 게임별 시간은 !게임대기에서 확인하세요.</p><button data-page="games">게임 설정 열기 →</button>`)}${card('진행 순서','<ol class="list"><li>!내정보 (자동 생성) → 대기 → !출석</li><li>복권을 받으면 대기 후 복권 명령 실행</li><li>!게임 상태로 진행 중인 게임 확인</li><li>PT는 청취자 메뉴에서 수동 지급 가능</li></ol>')}</div></div>`;}
// 테스트 화면에서 선택한 청취자의 레벨·경험치 진행도 카드(levelProgress 사용).
function profileCard(id){
 const u=Object.hasOwn(room.users,id)?room.users[id]:null;if(!u)return card('나의 성장 기록','<p class="small">!내정보를 입력하면 프로필이 자동 생성되고 레벨과 경험치가 여기에 표시됩니다.</p>');
 const p=levelProgress(u.exp,room.settings.levelStep);
 return card('나의 성장 기록',`<div class="growth-heading"><span class="level-medal">Lv.${p.level}</span><div><strong>${esc(u.name)}</strong><div class="small">누적 ${num(u.exp)} EXP</div></div></div><progress class="exp-progress" value="${p.current}" max="${p.required}" aria-label="다음 레벨 진행도"></progress><p class="small">${p.percent}% · 다음 레벨까지 <strong>${num(p.remaining)} EXP</strong></p><div class="growth-wallet"><span>복권 <strong>${num(u.tickets)}장</strong></span><span>포인트 <strong>${num(u.pt)} PT</strong></span></div>${u.quizRound?`<p class="quiz-current">진행 중인 퀴즈<br><strong>${esc(u.quizRound.question)}</strong><br><span data-quiz-expiry="${u.quizRound.expiresAt}"></span></p>`:''}`);
}
// 테스트 입력 가능 여부·대기 시간(commandWait)·안내 문구를 갱신합니다. 처리 중이면 입력을 잠급니다.
function updateTestReadiness(){
 const feedback=$('#command-feedback');if(!feedback||!room)return;
 document.querySelectorAll('#test-form input,#test-form button,#test-user,#test-name,#test-dj').forEach(control=>control.disabled=busy);
 if($('#test-form button'))$('#test-form button').textContent=busy?'처리 중…':'전송';
 const id=$('#test-user').value,dj=$('#test-dj').checked,wait=commandWait(room,id,dj,Date.now(),$('#test-form input[name=message]')?.value);
 feedback.classList.toggle('waiting',!dj&&wait>0);
 feedback.textContent=busy?'명령을 처리하고 있어요. 잠시만 기다려 주세요.':dj?'DJ 테스트 모드 · 프로필 생성·게임 참여·게임 끄기·복권 지급이 가능합니다.':wait?`청취자 모드 · 다음 명령까지 ${wait}초 남았어요. 권한 제한이 아닌 대기시간입니다.`:'청취자 모드 · 지금 명령을 보낼 수 있어요.';
 const expiry=document.querySelector('[data-quiz-expiry]');if(expiry){const left=Math.ceil((Number(expiry.dataset.quizExpiry)-Date.now())/1000);expiry.textContent=left>0?`남은 시간 ${left}초`:'시간이 끝났어요. !퀴즈로 새 문제를 받아 주세요.';}
 const host=$('#listener-progress');if(host&&host.dataset.user!==id){host.innerHTML=profileCard(id);host.dataset.user=id;}
}
// 쿨다운 남은 시간을 실시간으로 보이게 하는 1초 타이머.
setInterval(updateTestReadiness,1000);
// 모의 후원: 결제 없이 후원 알림을 흉내 내서 봇의 반응(감사 인사·후원 보상·후원 대결 합산·큰 후원 복권)을 시험합니다. (로컬 테스트 화면 전용)
// 모의 후원 카드(결제 없음). 금액 버튼이 sendDonation()을 부릅니다.
function donationTestPanel(){
  return card('모의 후원 (결제 없음)',`<p class="small">위에 입력한 고유 ID·닉네임이 후원자가 됩니다. 후원 대결은 먼저 <b>!대결 시작 2</b>(DJ 권한)와 <b>!대결</b>(참가)로 열어 두세요.</p><div class="command-chips">${[5,9,10,20,50,100,500].map(v=>`<button data-action="test-donation" data-amount="${v}">${v}스푼</button>`).join('')}</div><div class="chat-form" style="margin-top:10px"><input id="test-donation-amount" type="number" min="1" step="1" value="10" aria-label="모의 후원 스푼"><button class="primary" data-action="test-donation">모의 후원 보내기</button></div>`);
}
// 모의 후원 전송: /api/test-donation 으로 보내고, 봇이 채팅에 낼 응답 메시지를 대화창에 순서대로 보여 줍니다. 입력 검사 -> 전송 -> 기록 갱신 -> reload().
async function sendDonation(amount){
  if(busy)return;
  if(!Number.isSafeInteger(amount)||amount<1){toast('후원 스푼은 1 이상의 정수로 입력해 주세요.');return;}
  if(!$('#test-user').value.trim()||!$('#test-name').value.trim()){toast('위의 고유 ID와 닉네임을 입력해 주세요.');return;}
  testIdentity={user:$('#test-user').value,name:$('#test-name').value,dj:$('#test-dj').checked};
  busy=true;
  chats.push({text:`${testIdentity.name}: [모의 후원 ${amount}스푼]`});renderChats();
  try{
   const out=await api('/api/test-donation',{amount,user:testIdentity.user,name:testIdentity.name});
   // 실제 방송에서 채팅으로 나갈 메시지를 순서대로 보여 줍니다.
   if(out.messages.length)for(const text of out.messages)chats.push({bot:true,text});
   else chats.push({bot:true,text:'후원에 대한 반응이 없습니다. 메뉴판·감사 문구와 후원 보상 설정을 확인하세요.'});
   if(out.battleCounted)chats.push({bot:true,text:`(후원 대결에 ${amount}스푼이 합산되었습니다)`});
   chats=chats.slice(-100);renderChats();await reload();
  }catch(err){chats.push({bot:true,text:err.message});chats=chats.slice(-100);renderChats();toast(err.message);}
  finally{busy=false;updateTestReadiness();}
}
// 명령어(또는 '좋아요 이벤트') 테스트 전송: /api/test 또는 /api/test-like. 응답을 chats 에 쌓아 최근 100개만 유지합니다. 시간 초과 시 안내 문구를 보여 줍니다.
async function sendTest(message,like=false){
 if(busy||!message.trim())return;
 if(!$('#test-user').value.trim()||!$('#test-name').value.trim()){toast('고유 ID와 닉네임을 입력해 주세요.');return;}
 testIdentity={user:$('#test-user').value,name:$('#test-name').value,dj:$('#test-dj').checked};
 busy=true;const button=$('#test-form button');button.disabled=true;button.textContent='처리 중…';
 chats.push({text:`${testIdentity.name}: ${message}`});renderChats();updateTestReadiness();
 try{
  const out=await api(like?'/api/test-like':'/api/test',{message,...testIdentity});
  chats.push({bot:true,text:out.text||(like?'인사가 생략되었습니다. 같은 청취자의 10분 간격, 조용 모드, 전체 응답 간격과 인사 설정을 확인하세요.':suppressionMessage(out,room.settings.gameControlDjOnly))});
  chats=chats.slice(-100);renderChats();await reload();$('#test-form')?.message.focus();
 }catch(err){
  const text=err.name==='TimeoutError'?'처리 응답이 지연되고 있습니다. 다시 보내기 전에 새로고침으로 보유 복권과 처리 기록을 확인해 주세요.':err.message;
  chats.push({bot:true,text});chats=chats.slice(-100);renderChats();toast(text);
 }finally{busy=false;if(button.isConnected){button.disabled=false;button.textContent='전송';}updateTestReadiness();}
}

// 운영 로그 종류 코드 -> 한글 이름. opsLogPanel/logDetail 이 사용합니다.
const logNames={'game-reward':'게임 보상 지급·회수','slots':'슬롯','dice-duel':'주사위 대결','game-cooldown':'게임 대기 변경','wheel-grant-failed':'룰렛권 지급 확인 필요','dj-status':'DJ 상태','chat-opener':'봇이 먼저 말 걸기','monthly-reset':'월간 초기화','keep-reset':'킵 월말 강제 초기화','pt-reward':'게임 PT 지급','ticket-grant':'복권 지급·회수','donation-exp':'후원 레벨 보상','battle':'대결 보상','battle-result':'대결 결과','battle-start':'대결 시작','battle-cancel':'대결 취소','ticket-reset':'복권 초기화','attendance':'출석','lottery':'복권 추첨','fishing-miss':'낚시 꽝','fishing':'낚시','odd-even':'홀짝','purchase':'아이템 구매','item-use':'아이템 사용','settings-update':'설정 변경','game-control':'게임 ON/OFF 변경','song-action':'신청곡 관리','manual-adjust':'수동 지급·회수','keep-update':'킵 관리','roulette':'룰렛 추첨','like-greeting':'좋아요 인사','program-intro':'프로그램 소개 안내','auto-chat':'주기 자동채팅','announcement':'주기 안내','keyword-reply':'키워드 자동응답','minigame-rps':'가위바위보','minigame-dice':'주사위','minigame-numberGuess':'숫자맞히기','minigame-quiz':'퀴즈 정답 보상','voice-link':'음성 접수 링크 변경','voice-action':'음성메시지 처리','special-claim':'특별 보상 처리','settings-restore':'설정 복원','chat-suppressed':'응답 대기','chat-send-failed':'채팅 전송 실패','banned-word':'금칙어 감지','connection-error':'연결 오류'};
// 운영 로그 한 건을 사람이 읽을 문장으로 풀어 줍니다(type 별 분기).
function logDetail(log){const d=log.data;let text='';if(log.type==='game-reward')text=`${d.kind==='tickets'?'복권':'룰렛권'} ${d.amount}장 · 잔여 ${num(d.balance)}장 · ${d.reason}`;else if(['dice-duel','slots'].includes(log.type))text=`${d.result} · ${d.gain} PT`;else if(log.type==='game-cooldown')text=d.seconds===null?'공통 설정':d.seconds+'초';else if(log.type==='keep-reset')text=`${d.month} 시작 · 보유 킵 ${num(d.held)}개 · 사용 내역 ${num(d.history)}개 삭제`;else if(log.type==='pt-reward')text=`${num(d.paid)} PT 지급 (요청 ${num(d.requested)} PT)`;else if(log.type==='dj-status')text=d.text?'상태 표시: '+d.text:'복귀 (상태 해제)';else if(log.type==='manual-adjust')text=`${num(d.amount)} ${d.kind==='pt'?'PT':'장'} · ${d.reason}`;else if(log.type==='ticket-reset')text=`복권 ${num(d.previous)}장 → 0장 초기화 · 실행자 ${d.actor}`;else if(log.type==='ticket-grant')text=d.count===0?'복권 수량 변경 없음':`복권 ${num(Math.abs(d.count))}장 ${d.count<0?'회수':'지급'}`;else if(log.type==='battle')text=`${d.rank}등 · ${num(d.total)}스푼 · +${num(d.pt)} PT +${num(d.exp)} EXP`;else if(log.type==='donation-exp')text=`${num(d.amount)}스푼 후원 · +${num(d.exp)} EXP · Lv.${d.levelBefore}${d.levelAfter>d.levelBefore?` → Lv.${d.levelAfter}`:''}`;else if(log.type==='roulette')text=d.miss?`${d.name} · 사용내역에 기록`:`${d.name} · 킵 자동 등록`;else if(log.type==='like-greeting')text='좋아요 감사 인사를 전송했습니다.';else if(log.type==='program-intro')text='10분 프로그램 소개 안내를 전송했습니다.';else if(log.type==='attendance')text=`복권 ${d.tickets}장`;else if(log.type==='fishing')text=`${d.fish} · ${d.size}cm · ${num(d.exp)} EXP · ${num(d.paid)} PT${d.held?' · 보상 확인 대기':''}`;else if(log.type==='minigame-quiz')text=`정답 +${num(d.exp)} EXP · 누적 ${num(d.totalExp)} EXP · Lv.${d.level}`;else if(log.type==='lottery')text=d.auto&&d.used>1?`자동 복권 ${num(d.used)}장 사용 · ${num(d.exp)} EXP · 남은 ${num(d.remaining)}장`:`${d.matches}개 일치 · ${num(d.exp)} EXP`;else if(log.type==='song-action')text=({next:'다음 곡을 현재곡으로 지정',finish:'현재곡 완료',remove:'대기열에서 삭제',move:'대기열 순서 변경',undo:'삭제한 신청곡 복원'})[d.action]||d.action;else if(log.type==='settings-update')text='방송 설정을 저장했습니다.';else if(log.type==='settings-restore')text='백업한 방송 설정을 복원했습니다.';else if(log.type==='odd-even')text=`${num(d.stake)} PT 베팅 · ${d.win?'당첨':'실패'}`;return text?esc(text):`<details><summary>상세 보기</summary><span class="mono">${esc(JSON.stringify(d))}</span></details>`;}
// 룰렛 가중치 입력이 바뀔 때 각 보상의 당첨 확률(%)을 즉석에서 다시 계산해 보여 줍니다.
function updateRouletteOdds(){const rows=[...document.querySelectorAll('[data-roulette-row]')],total=rows.reduce((sum,row)=>sum+Math.max(0,Number(row.querySelector('[data-roulette=weight]').value)||0),0);rows.forEach(row=>{const weight=Math.max(0,Number(row.querySelector('[data-roulette=weight]').value)||0);row.querySelector('[data-roulette-odds]').textContent=`${total?(weight/total*100).toFixed(2):'0'}%`;});}
// 채팅왕 경쟁 설정과 이번 방송 채팅 순위
function chatRacePanel(){
  const s=room.settings,counts=room.chatRace?.counts||{},list=Object.values(counts).filter(x=>x.n>0).sort((a,b)=>b.n-a.n).slice(0,20);
  const table=list.length?`<table><thead><tr><th>순위</th><th>닉네임</th><th>채팅</th></tr></thead><tbody>${list.map((x,i)=>`<tr><td>${i+1}</td><td>${esc(x.name)}</td><td>${x.n}</td></tr>`).join('')}</tbody></table>`:'<p class="small">이번 방송 채팅 기록이 아직 없어요.</p>';
  return `<section class="card" style="margin-top:20px"><div class="section-head"><h2>💬 채팅왕 경쟁</h2></div>${toggle('chatRaceEnabled','채팅 수 세기 · !채팅순위 · !내채팅')}${toggle('chatRaceNotices','50·100·200·300·500·1000개 돌파와 1위 변경을 채팅으로 알리기')}${toggle('chatRaceRoulette','돌파할 때와 DJ !채팅왕 발표 때 룰렛 찬스 주기 (룰렛이 켜져 있을 때)')}<p class="small">방송마다 새로 셉니다. 도배를 막으려고 2초 안에 다시 친 채팅과 바로 앞과 같은 채팅은 세지 않아요. DJ는 세지 않습니다. 룰렛 당첨은 킵에 자동 등록됩니다.</p><h3>이번 방송 채팅 순위</h3>${table}${saveButton()}</section>`;
}
// 룰렛 보상 설정 카드(보상 목록·가중치·확률 표시). 줄은 data-roulette-row 로 collect()가 거둡니다.
function roulettePanel(){const rewards=room.settings.rouletteRewards,total=rewards.reduce((sum,r)=>sum+Number(r.weight||0),0);return `<section class="card" style="margin-top:20px"><div class="section-head"><h2>룰렛 · 자동 킵 등록</h2><button data-action="add-roulette">+ 보상 추가</button></div>${toggle('roulette','룰렛 사용')}<p class="small">청취자는 !룰렛으로 추첨합니다. 참가 PT 차감은 없습니다. 당첨은 킵에 추가하고 꽝은 사용내역으로 분리합니다. 기본 OFF이며, 켜려면 당첨 보상을 하나 이상 등록하세요. 개인 명령어 대기시간이 적용됩니다.</p>${table(['보상 이름','가중치','꽝으로 처리','현재 비율',''],rewards.map((r,i)=>`<tr data-roulette-row="${i}"><td><input data-roulette="name" value="${esc(r.name)}" aria-label="룰렛 보상 이름" maxlength="100"></td><td><input data-roulette="weight" type="number" min="1" max="100000" value="${r.weight}" aria-label="룰렛 가중치"></td><td><input data-roulette="miss" type="checkbox" ${r.miss?'checked':''} aria-label="꽝 처리"></td><td data-roulette-odds>${total?(r.weight/total*100).toFixed(2):'0'}%</td><td><button data-delete-roulette="${i}">삭제</button></td></tr>`))}<p class="small">비율은 가중치를 바꾸면 자동으로 계산됩니다. 저장해야 실제 추첨에 적용됩니다.</p>${saveButton()}</section>`;}
// 킵(보관) 이력 카드: 청취자별 킵 기록을 시간순으로 보여 줍니다.
function keepHistoryPanel(users){const entries=users.flatMap(u=>(u.keepHistory||[]).map(h=>({...h,user:u.name}))).sort((a,b)=>b.time-a.time);return `<div class="card" style="margin-top:20px"><h2>킵 사용내역 · 룰렛 꽝</h2><p class="small">보유 킵과 분리해 보관합니다. 꽝은 보유 수량에 포함되지 않습니다.</p>${entries.length?table(['시간 (한국)','청취자','보상','처리'],entries.map(h=>`<tr><td>${new Date(h.time).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})}</td><td>${esc(h.user)}</td><td>${esc(h.text)}</td><td>${h.kind==='miss'?'룰렛 꽝':h.kind==='cancelled'?'사용 취소 · 보유 복원':'사용 완료'}</td></tr>`)):empty('사용하거나 꽝이 나온 내역이 없습니다.')}</div>`;}
// ── 신청곡 자동재생 ── 브라우저에서 YouTube 로 신청곡을 이어 재생합니다.
// checkpoint(재생 위치 저장) -> youtube(플레이어) -> playback(대기열 진행·서버와 동기화) 순서로 연결됩니다.
const checkpoint=new PlaybackPosition({storage:()=>localStorage,room:()=>room?.id});
// YouTube 재생기 래퍼. 곡이 끝나면 playback.ended(), 오류면 playback.stop() 을 부릅니다.
const youtube=new YouTubePlayer({checkpoint,onEnd:()=>void playback.ended(playback.song?.id),onError:message=>playback.stop(message),onStatus:message=>$('#playback-status').textContent=message});
// 재생 진행 관리자(playback.mjs). 서버 대기열과 비교해 중복 '끝남' 이벤트를 막고, 서버에서 방이 바뀌면 onRoom 으로 받아 작성 중인 설정(draft)을 보존한 채 화면을 갱신합니다.
// 옵션 설명: api=서버 호출 함수, mayPlay=지금 재생해도 되는가(탭이 숨겨져 있으면 false), load/pause=youtube 객체에 위임, onStatus=상태 문구 표시.
// onRoom(next): 서버에서 새 방 상태가 오면 호출됩니다. 입력 중이던 설정(draft = dirty 일 때 collect() 결과)과 방 이름 입력값을 새 상태 위에 다시 덮어 쓴 뒤 render() 합니다. 그래서 곡 상태가 바뀌어도 DJ가 쓰던 설정이 사라지지 않습니다.
// structuredClone(next) 는 객체를 깊게 복사합니다(복사본 savedRoom 을 고쳐도 room 이 바뀌지 않게 하려는 것).
const playback=new Playback({api,mayPlay:()=>!document.hidden,load:(id,guard,songId)=>youtube.load(id,guard,songId),pause:()=>youtube.pause(),onStatus:message=>$('#playback-status').textContent=message,onRoom:next=>{
 const draftBase=savedRoom,draft=dirty?collect():null,draftName=$('[data-field="roomName"]')?.value;room=next;savedRoom=draft?draftBase:structuredClone(next);if(draft){room.settings=draft;room.settingsRevision=draftBase.settingsRevision;if(draftName!==undefined)room.name=draftName;}render();
}});
// '새 신청곡 자동 재생' 체크 상태(localStorage 에 기억).
let requestAutoplay=true;try{requestAutoplay=localStorage.getItem('radiomate-request-autoplay')!=='off';}catch{}
// 체크박스 변경 시 값을 localStorage 에 'on'/'off' 로 저장합니다(브라우저를 닫아도 유지. 저장소가 막혀도 try/catch 로 무시). 켜는 순간 일시정지를 풀고 대기 중인 새 신청곡을 바로 받습니다.
$('#request-autoplay').checked=requestAutoplay;
$('#request-autoplay').onchange=e=>{requestAutoplay=e.target.checked;try{localStorage.setItem('radiomate-request-autoplay',requestAutoplay?'on':'off');}catch{}if(requestAutoplay){playback.receivePaused=false;void playback.receive(room);}};
// 재생 패널 버튼·옵션·타이머·가시성 이벤트: 화면을 벗어나거나 숨기면 재생을 멈춰 다른 앱 소리와 겹치지 않게 합니다.
$('#playback-start').onclick=()=>void playback.start(room);
$('#playback-pause').onclick=()=>playback.stop();
$('#autoplay-enabled').onchange=e=>playback.auto=e.target.checked;
// 5000ms(5초)마다 재생 중이고 탭이 보일 때만 현재 재생 위치를 저장합니다. 새로 고침해도 같은 곡의 이어 듣기 위치를 복원하기 위한 것입니다.
setInterval(()=>{if(youtube.playing&&!document.hidden)youtube.savePosition();},5000);
// visibilitychange: 탭을 숨기거나 다시 볼 때 발생(document.hidden 으로 확인). pagehide: 페이지를 떠날 때. pageshow(persisted): 뒤로 가기 캐시(bfcache)에서 복원될 때 — 이때는 JS 가 다시 시작되지 않으므로 직접 새로 고쳐야 합니다.
document.addEventListener('visibilitychange',()=>{if(document.hidden&&playback.running)playback.stop('다른 앱으로 전환해 재생을 멈췄습니다. 돌아온 뒤 재생 시작을 눌러 이어서 들으세요.');});
addEventListener('pagehide',()=>playback.stop());
addEventListener('pageshow',event=>{if(event.persisted&&session?.loggedIn)void refreshSharedRoom();});
// extra-ui.mjs 의 화면 조각(미니게임·자동채팅·음성 수신함)을 card/toggle/field 같은 부품과 함께 만들어 둡니다.
const extraUI=createExtraUI({card,toggle,field,saveButton,table,empty,esc});
// 음성메시지 오디오 재생 시작: 다른 오디오는 멈추고, '읽음' 처리(/api/voice-action)를 보냅니다. play 이벤트는 버블링하지 않아 capture 단계(true)로 듣습니다.
document.addEventListener('play',event=>{
 const audio=event.target;if(!audio.dataset?.voiceAudio)return;
 document.querySelectorAll('audio[data-voice-audio]').forEach(other=>{if(other!==audio)other.pause();});const id=audio.dataset.voiceAudio,entry=voiceInbox?.cards.find(c=>c.id===id);if(!entry||entry.is_read)return;entry.is_read=1;
 void run(async()=>{try{await api('/api/voice-action',{id,action:'read'});}catch(error){entry.is_read=0;throw error;}
 const label=document.querySelector(`[data-voice-read="${id}"]`);if(label)label.textContent='읽음';
 const button=document.querySelector(`[data-voice-id="${id}"][data-voice-action="read"]`);if(button){button.dataset.voiceAction='unread';button.textContent='안 읽음으로 표시';}
 if($('#voice-unread-count'))$('#voice-unread-count').textContent=`${voiceInbox.cards.filter(c=>!c.is_read).length}개 안 읽음`;
 });
},true);

// 정적 화면 요소에 아이콘을 입히고 앱을 시작합니다(init 은 위에 정의).
decorateStudio();
void run(init);




// Avoid rerendering while the DJ is editing or listening to a voice message.
// 4초마다 /api/room 을 확인하는 자동 새로 고침. 같은 DJ 계정의 PC·모바일이 설정을 공유하므로 남이 바꾼 내용을 가져오되, 입력 중·저장 중이면 화면을 덮어쓰지 않고 충돌 경고(#settings-sync-alert)만 보입니다.
// 처리 순서 요약: (1) 겹침 방지(refreshing)·로그인 확인 (2) 최신 방 상태(next) 받기 + 상태 표시 갱신 (3) 재생 동기화 (4) 입력 중인지 판단 (5) sharedSettingsAction 결과(conflict/defer/reload)에 따라
// 경고 표시·보류·전체 화면 갱신 (6) 음성 수신함/팬 목록/신청곡 목록 중 '현재 보는 화면과 관련된 데이터가 실제로 달라졌을 때만' 다시 그림. 달라졌는지는 JSON.stringify 로 두 값을 글자로 바꿔 비교합니다(간단하지만 깊은 비교용).
// 네트워크 오류는 catch{} 로 조용히 넘기고 다음 4초 주기에 다시 시도하며, finally 에서 refreshing 을 반드시 되돌려 놓습니다.
let refreshing=false;
async function refreshSharedRoom(){
 // 이미 갱신 중이거나 로그인 전이면 중단(요청이 겹쳐 오래된 응답이 새 응답을 덮는 것을 방지).
 if(refreshing||!session?.loggedIn)return;
 // version: 요청 시작 시점의 화면 이동 번호. 응답이 늦게 와서 그 사이 다른 화면으로 이동했다면(version!==navigationVersion) 결과를 버립니다.
 refreshing=true;const version=navigationVersion;try{
  const next=await api('/api/room');if($('#profile-sync-status'))$('#profile-sync-status').textContent=profileSyncText(next.profileSync);const syncInput=$('#bot-profile-form')?.elements.syncSpoon;if(syncInput&&!dirty&&!busy)syncInput.disabled=!next.profileSync?.enabled||next.profileSync?.busy===true;if($('#runtime-automation-status'))$('#runtime-automation-status').textContent=runtimeSummary(next);$('#connection').textContent=next.connection;
  await playback.syncControl(next);
  if(requestAutoplay)await playback.receive(next);
  if(version!==navigationVersion)return;
  // editing: 입력칸에 커서가 있거나 음성메시지를 재생 중이면 true. 이때 화면을 다시 그리면 입력 중이던 글자·재생이 끊기므로 갱신을 미룹니다.
  const editing=['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName)||[...document.querySelectorAll('audio[data-voice-audio]')].some(a=>!a.paused);
  const action=sharedSettingsAction(room,next,{dirty,busy,editing});
  if(activeDesk&&room.id===next.id)activeDesk.refresh(next);
  if($('#settings-sync-alert'))$('#settings-sync-alert').hidden=action!=='conflict';
  if(dirty||busy||action==='defer')return;
  if(action==='reload'){room=next;savedRoom=structuredClone(next);render();await playback.sync(next);return;}
  if(page==='desk'){
   room=next;savedRoom=structuredClone(next);
  }else if(page==='voice'){
   const inbox=await api('/api/voice-inbox');
   if(!dirty&&!busy&&version===navigationVersion&&page==='voice'&&![...document.querySelectorAll('audio[data-voice-audio]')].some(a=>!a.paused)&&JSON.stringify(inbox)!==JSON.stringify(voiceInbox)){
    voiceInbox=inbox;room=next;savedRoom=structuredClone(next);render();
   }
  }else if(page==='fans'&&JSON.stringify(next.users)!==JSON.stringify(room.users)&&!['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName)){room=next;savedRoom=structuredClone(next);render();}
  else if((JSON.stringify(next.songs)!==JSON.stringify(room.songs)||JSON.stringify(next.current)!==JSON.stringify(room.current)||JSON.stringify(next.songSelection)!==JSON.stringify(room.songSelection))){room=next;savedRoom=structuredClone(next);render();}
  await playback.sync(next);
 }catch{}finally{refreshing=false;}
}
// 갱신을 일으키는 시점들: 4000ms(4초)마다, 탭이 다시 보일 때, 인터넷이 다시 연결됐을 때(online), 창이 포커스를 얻을 때(focus). 중복 호출은 refreshing 플래그가 막아 줍니다.
setInterval(()=>void refreshSharedRoom(),4000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refreshSharedRoom();});
addEventListener('online',()=>void refreshSharedRoom());
addEventListener('focus',()=>void refreshSharedRoom());
