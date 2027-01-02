// Public home panels. Test screenshots are from the project's documented test-mode UI.
// No real member count is invented or derived from a demo screenshot.
import {builtInTracks} from './music-library.mjs';
import {communityHTML,directoryHTML,mountCommunityBoard} from './community-board.mjs';
const dateText='2027.01.01';
const number=n=>n.toLocaleString('ko-KR');
const demos=[
 {title:'방송 대시보드',kind:'PC',image:'/demo-dashboard.webp',detail:'방송 상태, 빠른 설정, 신청곡 대기열, 운영 체크 화면'},
 {title:'모바일 대시보드',kind:'모바일',image:'/demo-mobile.webp',detail:'휴대폰에서 방송 상태와 빠른 설정을 확인하는 화면'},
 {title:'명령어 테스트',kind:'PC',image:'/demo-command.webp',detail:'실제 방송 연결 없이 청취자 명령을 테스트하는 연습 화면'}
];
function htmlEscape(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
export function memberDisplay(data){
 if(!data||data.available!==true||!Number.isSafeInteger(data.registeredDjs)||data.registeredDjs<0)return {value:'—',note:'집계 조회 실패 · 다시 시도해 주세요'};
 return {value:number(data.registeredDjs)+'명',note:'스푼 계정 기준 · 데모 제외'};
}
export function mountPortal(root,{playSample}={}){
 const layout=root.querySelector('.dj-layout');if(!layout)return {updateAccount(){},updateMusic(){}};
 const connect=root.querySelector('[data-guide]'),player=root.querySelector('[data-player]');
 if(connect)connect.id='rm-connect';
 if(player)player.id='rm-music';
 const nav=document.createElement('nav');
 nav.className='rm-quicknav';nav.setAttribute('aria-label','라디오메이트 바로가기');
 nav.innerHTML='<a href="#rm-connect">봇 연결</a><a href="/studio-guide?role=fan">청취자 가이드</a><a href="/studio-guide#reviews">이용 후기</a><a href="#rm-notices">공지사항</a><a href="#rm-demo">시연 화면</a><a href="#rm-members">가입자 현황</a><a href="#rm-board">게시판</a><a href="#rm-music">음악</a>';
 const banner=document.createElement('div');banner.className='rm-notice-banner';
 banner.innerHTML='<div class="rm-notice-icon" aria-hidden="true">✦</div><div><span class="rm-small">새 기능 · 라이브 데스크</span><strong>인사부터 보상 지급까지 한곳에서</strong><span class="rm-notice-sub">게임별 대기 시간 · 후원 룰렛 · 신청곡 관리</span></div><a href="/studio-guide">가이드 보기</a>';
 layout.before(nav,banner);
 const hub=document.createElement('section');hub.className='rm-portal';hub.setAttribute('aria-label','라디오메이트 소식과 서비스 현황');
 hub.innerHTML=`
 <div class="rm-portal-heading"><h2>라디오메이트 소식</h2><p>업데이트와 사용 화면, 서비스 현황을 확인하세요.</p></div>
 <div class="rm-portal-grid">
   <section id="rm-notices" class="rm-panel" aria-label="공지사항">
     <div class="rm-heading"><h3>공지사항</h3><span>업데이트</span></div>
     <details class="rm-notice" open>
       <summary><span class="rm-notice-type">기능 개선</span><span><strong>첫 방송 가이드와 라이브 데스크</strong><small>DJ · 청취자</small></span></summary>
       <p>방송 관리의 라이브 데스크에서 첫 채팅 인사, 게임별 대기 시간과 보상을 정하세요. 청취자는 스푼 채팅에서 !보상함과 !게임대기를 입력해 확인할 수 있어요.</p>
       <p><a href="/studio-guide">DJ용 21장면</a> · <a href="/studio-guide?role=fan">처음 온 청취자 안내</a> · <a href="/studio-guide#reviews">이용 후기</a></p>
     </details>
     <details class="rm-notice">
       <summary><span class="rm-notice-type">기능 개선</span><span><strong>기본 음악 ${builtInTracks.length}곡 · 내 음악 1,000곡</strong><small>${dateText}</small></span></summary>
       <p>음악 파일 또는 폴더를 추가하고 가수명·곡명·장르 검색, 정렬, 랜덤 및 반복 재생을 이용하세요. 실제 업로드한 파일만 표시되며 기본 음악 ${builtInTracks.length}곡과 함께 재생됩니다.</p>
     </details>
     <details class="rm-notice">
       <summary><span class="rm-notice-type">화면</span><span><strong>하단 음악 안내 자막 추가</strong><small>${dateText}</small></span></summary>
       <p>현재 곡, 가수명, 재생 상태와 음악 등록 진행 상황을 화면 하단에서 확인할 수 있습니다.</p>
     </details>
     <details class="rm-notice">
       <summary><span class="rm-notice-type">이용 안내</span><span><strong>스푼 계정 연결 방법</strong><small>상시 안내</small></span></summary>
       <p>방송하는 스푼 계정으로 로그인 후 권한에 동의하세요. 내 방송을 시작한 다음 연결 상태를 확인하고 채팅에서 !도움말을 보내 보세요.</p>
       <a class="rm-action-link" href="#rm-connect">연결 안내 보기</a>
     </details>
   </section>
   <section id="rm-members" class="rm-panel" aria-label="가입자 현황">
     <div class="rm-heading"><h3>가입자 · 서비스 현황</h3><button type="button" data-refresh-status>새로고침</button></div>
     <div class="rm-stat-grid">
       <div class="rm-stat"><span>등록 DJ</span><strong data-member-value>—</strong><small data-member-note>집계 확인 중</small></div>
       <div class="rm-stat"><span>내 계정 연결</span><strong data-account-value>확인 중</strong><small data-account-note>현재 기기 기준</small></div>
       <div class="rm-stat"><span>서버 준비 상태</span><strong data-ready-value>확인 중</strong><small data-ready-note>서버 응답 확인 중</small></div>
       <div class="rm-stat"><span>내 재생 목록</span><strong data-music-value>—</strong><small>현재 기기에 등록된 실제 음원</small></div>
     </div>
     <p class="rm-status-foot" data-checked role="status">조회 중…</p>
     <p class="rm-status-foot">스푼으로 등록한 DJ 계정을 한 번씩 집계합니다. 연결을 해제해도 등록은 유지되며, 삭제한 계정과 체험 계정은 제외합니다.</p>
     ${directoryHTML}
     <details class="rm-member-directory" data-member-directory>
       <summary>관리자 전용 · 스푼 닉네임 명단</summary>
       <p class="rm-status-foot">허가된 운영자 계정으로 로그인해야 실제 닉네임을 확인할 수 있습니다.</p>
       <button type="button" data-member-load>가입자 명단 조회</button>
       <p data-directory-status class="rm-status-foot" role="status"></p>
       <ul data-directory-list class="rm-member-list" aria-label="등록 DJ 닉네임"></ul>
       <div class="rm-directory-pages" data-directory-pages hidden>
         <button type="button" data-member-prev>이전</button>
         <span data-directory-page></span>
         <button type="button" data-member-next>다음</button>
       </div>
     </details>
   </section>
 </div>
 ${communityHTML}
 <section id="rm-demo" class="rm-panel rm-demo-panel" aria-label="시연 화면">
   <div class="rm-heading"><div><h3>시연 화면</h3><p>프로젝트 테스트 모드에서 기록한 실제 화면</p></div><span class="rm-demo-badge">실제 방송 미연결</span></div>
   <div class="rm-demo-tabs" role="tablist" aria-label="시연 화면 종류">
     ${demos.map((d,i)=>`<button type="button" role="tab" aria-selected="${i===0}" data-demo-index="${i}" aria-controls="rm-demo-view">${htmlEscape(d.title)}</button>`).join('')}
   </div>
   <div id="rm-demo-view" role="tabpanel" class="rm-demo-content">
     <button type="button" class="rm-demo-image" data-demo-enlarge aria-label="시연 이미지 크게 보기"><img data-demo-image alt="" loading="lazy" decoding="async"></button>
     <div class="rm-demo-description">
       <span class="rm-small" data-demo-kind></span><h4 data-demo-title></h4><p data-demo-desc></p>
       <p class="rm-demo-note">시연 캡처의 수치와 사용자명은 테스트 데이터입니다. 현재 실제 가입자 수나 방송 운영 현황이 아닙니다.</p>
       <div class="rm-demo-actions"><button type="button" data-demo-enlarge-button>화면 크게 보기</button><button type="button" class="primary" data-demo-play>음악 기능 체험</button></div>
       <a class="rm-action-link" href="/guide.pdf" target="_blank" rel="noopener">전체 사용 가이드</a>
     </div>
   </div>
   <dialog class="rm-image-dialog" data-demo-dialog aria-label="시연 화면 전체 이미지">
     <div class="rm-dialog-head"><strong data-dialog-title></strong><button type="button" data-dialog-close aria-label="시연 화면 닫기">닫기</button></div>
     <img data-dialog-image alt="">
   </dialog>
 </section>`;
 layout.after(hub);
 const q=s=>hub.querySelector(s);
 const directory=q('[data-member-directory]'),directoryList=q('[data-directory-list]');
 const directoryPages=q('[data-directory-pages]'),directoryStatus=q('[data-directory-status]');
 const directoryButton=q('[data-member-load]'),directoryPrev=q('[data-member-prev]'),directoryNext=q('[data-member-next]');
 let directoryRevision=0,directoryPage=0;
 function clearDirectory(){
   ++directoryRevision;directoryList.replaceChildren();directoryPages.hidden=true;
   directoryStatus.textContent='';directoryButton.disabled=false;
 }
 async function loadDirectory(page=0){
   const id=++directoryRevision;
   directoryButton.disabled=directoryPrev.disabled=directoryNext.disabled=true;
   directoryList.replaceChildren();directoryPages.hidden=true;directoryStatus.textContent='실제 가입자 명단 조회 중…';
   try{
     const response=await fetch('/api/admin/registered-members?page='+page,{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(12000)});
     if(id!==directoryRevision)return;
     if(response.status===401){directoryStatus.textContent='스푼 계정으로 로그인해 주세요.';return;}
     if(response.status===403){directoryStatus.textContent='운영자 계정만 명단을 확인할 수 있습니다.';return;}
     if(!response.ok)throw Error('조회 실패');
     const data=await response.json();
     if(id!==directoryRevision)return;
     if(!Number.isSafeInteger(data.total)||data.total<0||!Number.isSafeInteger(data.page)||data.page<0||
       !Number.isSafeInteger(data.pages)||data.pages<=data.page||!Array.isArray(data.members))throw Error('응답 오류');
     directoryPage=data.page;
     for(const entry of data.members){
       const li=document.createElement('li');
       li.textContent=typeof entry.nickname==='string'&&entry.nickname.trim()?entry.nickname:'닉네임 미확인';
       directoryList.append(li);
     }
     directoryStatus.textContent=data.total?number(data.total)+'명 등록 · 스푼에서 확인된 닉네임만 표시':'등록 DJ가 없습니다.';
     q('[data-directory-page]').textContent=(directoryPage+1)+' / '+data.pages;
     directoryPages.hidden=data.pages<=1;directoryPrev.disabled=directoryPage===0;directoryNext.disabled=directoryPage+1>=data.pages;
   }catch{if(id===directoryRevision)directoryStatus.textContent='명단 조회 실패 · 다시 시도해 주세요.';}
   finally{if(id===directoryRevision)directoryButton.disabled=false;}
 }
 directoryButton.onclick=()=>loadDirectory(0);
 directoryPrev.onclick=()=>loadDirectory(Math.max(0,directoryPage-1));
 directoryNext.onclick=()=>loadDirectory(directoryPage+1);
 directory.addEventListener('toggle',()=>{if(!directory.open)clearDirectory();});
 window.addEventListener('pagehide',clearDirectory);
 const community=mountCommunityBoard(hub,{onAdmin:()=>{directory.open=true;void loadDirectory(0);}});

 let selected=0,revision=0;
 function selectDemo(index){
   selected=index;const d=demos[index];
   hub.querySelectorAll('[data-demo-index]').forEach((button,i)=>button.setAttribute('aria-selected',String(i===index)));
   const img=q('[data-demo-image]');img.src=d.image;img.alt=d.title+' 테스트 모드 캡처';
   q('[data-demo-kind]').textContent=d.kind;
   q('[data-demo-title]').textContent=d.title;q('[data-demo-desc]').textContent=d.detail;
   q('[data-demo-enlarge]').classList.toggle('is-phone',d.kind==='모바일');
 }
 const dialog=q('[data-demo-dialog]');
 function enlarge(){
   const d=demos[selected];q('[data-dialog-title]').textContent=d.title+' · 테스트 화면';
   const img=q('[data-dialog-image]');img.src=d.image;img.alt=d.title+' 테스트 모드 전체 캡처';
   if(typeof dialog.showModal==='function')dialog.showModal();else window.open(d.image,'_blank','noopener');
 }
 hub.querySelectorAll('[data-demo-index]').forEach((button,i)=>button.onclick=()=>selectDemo(i));
 q('[data-demo-enlarge]').onclick=enlarge;q('[data-demo-enlarge-button]').onclick=enlarge;
 q('[data-dialog-close]').onclick=()=>dialog.close();
 q('[data-demo-play]').onclick=()=>{player?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth',block:'start'});playSample?.();};
 selectDemo(0);
 function updateAccount(state={}){
   if(state.signedIn===false)clearDirectory();
   const value=typeof state.signedIn==='boolean'?(state.signedIn?'연결됨':'연결 전'):'확인 중';
   q('[data-account-value]').textContent=value;
   q('[data-account-note]').textContent=state.signedIn?'스푼 계정 동의 확인':'스푼 계정으로 연결 가능';
 }
 function updateMusic(count){if(Number.isSafeInteger(count)&&count>=0)q('[data-music-value]').textContent=number(count)+'곡';}
 async function checkStatus(){
   const id=++revision,button=q('[data-refresh-status]');button.disabled=true;
   q('[data-checked]').textContent='서비스 상태를 확인하고 있어요…';
   const request=async path=>{
     const r=await fetch(path,{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(12000)});
     let data;try{data=await r.json();}catch{throw new Error('잘못된 응답');}
     return {ok:r.ok,data};
   };
   const [ready,member]=await Promise.allSettled([request('/ready'),request('/api/public/member-summary')]);
   if(id!==revision)return;
   if(ready.status==='fulfilled'&&ready.value.ok&&ready.value.data?.ready===true){
     q('[data-ready-value]').textContent='준비 완료';q('[data-ready-note]').textContent='서버 설정 · DB 조회 가능';
   }else if(ready.status==='fulfilled'&&ready.value.data?.ready===false){
     q('[data-ready-value]').textContent='준비 중';q('[data-ready-note]').textContent='현재 서버 준비 상태 미충족';
   }else{
     q('[data-ready-value]').textContent='확인 불가';q('[data-ready-note]').textContent='서버 응답을 확인하지 못함';
   }
   const result=memberDisplay(member.status==='fulfilled'&&member.value.ok?member.value.data:null);
   q('[data-member-value]').textContent=result.value;q('[data-member-note]').textContent=result.note;
   const sampleTime=result.value!=='—'&&Number.isSafeInteger(member.value.data.checkedAt)&&member.value.data.checkedAt>0&&member.value.data.checkedAt<8640000000000000?member.value.data.checkedAt:Date.now();
   const stamp=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(sampleTime));
   q('[data-checked]').textContent=(result.value==='—'?'최근 조회 시도 ': '최근 집계 ')+stamp+' (한국 시간)';
   button.disabled=false;
 }
 q('[data-refresh-status]').onclick=()=>{void checkStatus();void community.refresh();if(directory.open)void loadDirectory(0);};
 void checkStatus();
 return {updateAccount,updateMusic};
}
