// public/studio-icons.mjs — 아이콘(SVG)과 장식 요소를 화면에 입히는 모듈
// decorateStudio/decorateStats 는 DOM 을 직접 고칩니다. 서버 호출 없음. 연결: app.js, voice.js
// [주의] 이 파일은 HTML 문자열(템플릿 리터럴)을 많이 만듭니다. 아래 SVG 문자열 안에는 주석을 넣을 수 없으니, 설명은 항상 문장 위에 적습니다.
// SVG 는 모두 viewBox 24x24, 선(stroke) 스타일이고 색은 CSS(.nav-icon 등)가 정합니다. 새 아이콘은 paths 에 이름: '<path .../>' 한 줄만 추가하면 됩니다.
// DOM(document)에 접근하므로 브라우저 전용입니다. 서버(Node)에서 import 하면 decorate* 호출 시 오류가 납니다.
// 메뉴·카드용 SVG 아이콘 경로 모음(이름 -> path 문자열).
const paths={
 desk:'<path d="M4 9v6m4-10v14m4-16v18m4-14v10m4-8v6"/>',
 ai:'<path d="M12 3v3m0 12v3M3 12h3m12 0h3M6 6l2 2m8 8 2 2M6 18l2-2m8-8 2-2"/><circle cx="12" cy="12" r="5"/>',
 chat:'<path d="M21 11a8 8 0 0 1-8 8H7l-4 3v-7a8 8 0 0 1 8-12h2a8 8 0 0 1 8 8Z"/><path d="M7 9h10m-10 4h6"/>',
 lifestyle:'<circle cx="12" cy="12" r="4"/><path d="M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2"/>',
 dashboard:'<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
 games:'<path d="M7 8h10c3 0 5 8 3 10-1 1-3-1-5-3H9c-2 2-4 4-5 3C2 16 4 8 7 8Z"/><path d="M7 10v4m-2-2h4m6-1h.01m3 2h.01"/>',
 shop:'<path d="M4 8h16l-1 13H5L4 8Z"/><path d="M8 8V6a4 4 0 0 1 8 0v2"/>',
 songs:'<path d="M9 18V5l11-2v13M9 8l11-2"/><ellipse cx="6" cy="18" rx="3" ry="3"/><ellipse cx="17" cy="16" rx="3" ry="3"/>',
 fans:'<circle cx="9" cy="8" r="4"/><path d="M2 21v-2a7 7 0 0 1 14 0v2m1-17a4 4 0 0 1 0 8m2 3a7 7 0 0 1 3 6"/>',
 notices:'<path d="m3 10 17-6v16L3 14v-4Z"/><path d="M8 16v4a1 1 0 0 1-2 0v-5m14-8 2-1m-2 11 2 1"/>',
 autoChat:'<path d="M21 11a8 8 0 0 1-8 8H7l-4 3v-7a8 8 0 0 1 8-12h2a8 8 0 0 1 8 8Z"/><path d="M7 9h10m-10 4h6"/>',
 voice:'<rect x="8" y="2" width="8" height="13" rx="4"/><path d="M5 10v2a7 7 0 0 0 14 0v-2m-7 9v3m-4 0h8"/>',
 records:'<rect x="4" y="3" width="16" height="19" rx="3"/><path d="M8 8h8m-8 5h8m-8 5h5"/>',
 settings:'<path d="m10 2-.6 3-2 .9-2.6-1.6L2 9l2.4 1.5v3L2 15l2.8 4.7 2.6-1.6 2 .9.6 3h4l.6-3 2-.9 2.6 1.6L22 15l-2.4-1.5v-3L22 9l-2.8-4.7-2.6 1.6-2-.9L14 2Z"/><circle cx="12" cy="12" r="3"/>',
 test:'<path d="m8 4 12 8-12 8V4Z"/>',
 help:'<circle cx="12" cy="12" r="9"/><path d="M9 8a3 3 0 1 1 4 3c-1 .5-1 1-1 2m0 3h.01"/>',
 exp:'<path d="m12 3 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1 3-6Z"/>',
 wave:'<path d="M3 10v4m4-8v12m5-15v18m5-15v12m4-8v4"/>'
};
// 아이콘 이름으로 <svg> HTML 을 만듭니다(없는 이름은 dashboard 아이콘).
// 반환 문자열은 innerHTML 에 그대로 들어가므로 name 은 신뢰할 수 있는 코드 상수만 넘기세요(사용자 입력 금지).
export const studioIcon=name=>`<svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${paths[name]||paths.dashboard}</svg>`;
// 로그인 화면·메뉴 등 정적 요소에 아이콘과 마스코트 일러스트를 채워 넣습니다. 페이지 로드 직후 한 번 호출합니다.
// 동작 순서: 사이드 메뉴 버튼에 아이콘 삽입 -> 브랜드 아이콘 -> 머리글/메뉴 라벨 문구 -> data-welcome-icon 요소 -> 환영 마스코트와 리본 -> 궤도(orbit) 아이콘 -> 음성 작성 영역 일러스트.
// 대부분 '요소가 있으면 채운다' 방식이라 해당 요소가 없는 페이지에서도 오류 없이 지나갑니다. 이미 채워진 곳은 중복 삽입을 피하도록 클래스로 확인합니다.
export function decorateStudio(){
  // 버튼 안의 기존 <span> 라벨은 그대로 두고, 그 앞에 아이콘만 끼워 넣습니다(라벨이 없는 버튼은 건너뜀).
  document.querySelectorAll('nav button[data-page]').forEach(button=>{const label=button.querySelector('span');if(label){const icon=document.createElement('span');icon.innerHTML=studioIcon(button.dataset.page);button.replaceChildren(icon.firstChild,label);}});
  document.querySelectorAll('.brand-icon').forEach(icon=>icon.innerHTML=studioIcon('wave'));
  const headerLabel=document.querySelector('header .eyebrow');if(headerLabel)headerLabel.textContent='나의 방송 관리';
  const navLabel=document.querySelector('.nav-label');if(navLabel)navLabel.textContent='방송 메뉴';
  document.querySelectorAll('[data-welcome-icon]').forEach(el=>el.innerHTML=studioIcon(el.dataset.welcomeIcon));
  // 환영 화면: 마스코트 이미지를 채우고, 리본 SVG 는 .welcome-stage 에 한 번만 붙입니다(.welcome-ribbon 존재 여부로 중복 방지).
  const welcome=document.querySelector('.welcome-mascot');if(welcome){welcome.innerHTML=welcomeFriends();const frame=welcome.closest('.welcome-stage');if(!frame.querySelector('.welcome-ribbon'))frame.insertAdjacentHTML('afterbegin',`<svg class="welcome-ribbon" viewBox="0 0 110 65" aria-hidden="true"><path d="M54 32C2-9-13 36 36 37L20 59l30-10 5-15 7 15 29 10-18-22c50-3 32-47-18-5Z" fill="#e8b4cc" stroke="#cc93b0" stroke-width="2.5" stroke-linejoin="round"/><path d="m15 22 31 11m49-11L64 33" stroke="#f9dbe7" stroke-width="4" stroke-linecap="round"/><rect x="45" y="23" width="20" height="20" rx="7" fill="#f5cedf" stroke="#ce99b6" stroke-width="2.5"/></svg>`);}
  // 환영 화면 주변을 도는 장식 아이콘(노래/별/음성) 3개.
  for(const [selector,icon]of [['.orbit-song','songs'],['.orbit-star','exp'],['.orbit-voice','voice']]){const orbit=document.querySelector(selector);if(orbit)orbit.innerHTML=studioIcon(icon);}
  const voice=document.querySelector('.voice-compose');if(voice&&!voice.querySelector('.voice-welcome-art'))voice.insertAdjacentHTML('afterbegin',`<div class="voice-welcome-art">${radioBuddy()}</div>`);
}
// 환영 화면 대표 일러스트(<img>). 이미지 경로는 /radio-bloom.webp, 첫 화면 핵심 이미지라 fetchpriority=high 로 먼저 받습니다. alt 는 스크린리더용 설명입니다.
function welcomeFriends(){return `<img class="radio-illustration" src="/radio-bloom.webp" alt="리본을 단 딸기우유빛 라디오가 구름 위에서 웃고 있어요" width="1024" height="1024" fetchpriority="high">`;}
// 장식용 마스코트+말풍선. 의미 없는 장식이라 aria-hidden 이고 이미지 alt 는 비워 둡니다.
function radioBuddy(){return `<div class="radio-buddy" aria-hidden="true"><img src="/radio-bloom.webp" alt="" width="1024" height="1024"><div class="buddy-caption">오늘도 다정한 방송 ♡</div></div>`;}
// '비어 있음' 안내 카드용 편지봉투 SVG. 가운데 아이콘은 현재 페이지 이름(icon)에 맞춰 바뀌고, 없는 이름이면 wave 로 대체합니다.
function pocketNote(icon){return `<svg viewBox="0 0 100 78" aria-hidden="true" focusable="false"><ellipse cx="50" cy="70" rx="29" ry="4" fill="#e9dff0"/><path d="m12 20 2 5 5 2-5 2-2 5-2-5-5-2 5-2Zm73-9 2 4 4 2-4 2-2 4-2-4-4-2 4-2Z" fill="#e4c29e"/><rect x="24" y="11" width="53" height="49" rx="11" fill="#fcf8ff" stroke="#c9b0df" stroke-width="2" transform="rotate(7 50 35)"/><g transform="translate(40 18) scale(.85)" stroke="#ae8cc5" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-linejoin="round">${paths[icon]||paths.wave}</g><path d="M18 33h64v25a9 9 0 0 1-9 9H27a9 9 0 0 1-9-9Z" fill="#efe3f7" stroke="#c8aeda" stroke-width="2"/><path d="m19 35 25 17a11 11 0 0 0 12 0l25-17" fill="#f6eefa" stroke="#c8aeda" stroke-width="2"/><path d="M40 57v2m20-2v2m-13 1q3 4 6 0" stroke="#9e7db2" stroke-width="2.5" fill="none" stroke-linecap="round"/><ellipse cx="32" cy="59" rx="4" ry="2" fill="#ecc4d3"/><ellipse cx="68" cy="59" rx="4" ry="2" fill="#ecc4d3"/></svg>`;}
// 화면 이동 뒤 호출: #shell 에 현재 page 를 표시하고, 제목 옆 스티커·통계 카드 아이콘·대시보드 소개 장식을 붙입니다.
export function decorateStats(page='dashboard'){
  // CSS 가 [data-page] 값으로 페이지별 스타일을 바꾸므로, 화면을 옮길 때마다 갱신합니다.
  document.querySelector('#shell').dataset.page=page;
  // 페이지 제목 앞에 현재 페이지 아이콘 스티커 추가. 화면을 옮길 때마다 호출되므로 제목은 호출 쪽에서 새로 그려져야 중복되지 않습니다.
  const heading=document.querySelector('#page-title');
  if(heading)heading.insertAdjacentHTML('afterbegin',`<span class="page-sticker" aria-hidden="true">${studioIcon(page)}</span>`);
  // 통계 카드 4장의 아이콘은 순서대로 청취자/경험치/노래/기록입니다. 카드가 5장 이상이면 icon 이 undefined 가 되므로(wave/dashboard 로 대체) 카드를 늘릴 때 이 배열도 늘리세요.
  document.querySelectorAll('.stat-card>.small').forEach((label,i)=>{label.insertAdjacentHTML('afterbegin',`<span class="stat-icon">${studioIcon(['fans','exp','songs','records'][i])}</span>`);});
  // 대시보드 소개 카드에만 있는 요소: 문구를 바꾸고 마스코트와 자주 쓰는 메뉴 바로가기 3개(신청곡/게임/음성)를 붙입니다.
  const hero=document.querySelector('.dashboard-intro');if(hero){
    hero.classList.add('cute-hero');hero.querySelector('.eyebrow').textContent='우리의 작은 방송 공간';
    hero.insertAdjacentHTML('beforeend',radioBuddy()+`<div class="studio-shortcuts" aria-label="자주 쓰는 메뉴"><button data-page="songs">${studioIcon('songs')}신청곡 모아보기<span aria-hidden="true">↗</span></button><button data-page="games">${studioIcon('games')}함께 놀기 설정<span aria-hidden="true">↗</span></button><button data-page="voice">${studioIcon('voice')}음성 편지함<span aria-hidden="true">↗</span></button></div>`);
  }
  // 각 구역 제목의 글자(정규식)로 어울리는 아이콘을 고릅니다. 앞쪽 조건이 우선이며, 어느 것에도 안 맞으면 현재 페이지 아이콘을 씁니다.
  // 제목 문구를 바꾸면 아이콘이 달라질 수 있으니 이 정규식도 함께 확인하세요.
  document.querySelectorAll('#content .section-head>h2').forEach(heading=>{
    const text=heading.textContent;
    const icon=/신청|재생|곡/.test(text)?'songs':/보상|기록|달성|킵/.test(text)?'records':/낚시|홀짝|룰렛|게임|도감/.test(text)?'games':/안내|인사|공지/.test(text)?'notices':/음성/.test(text)?'voice':/랭킹|청취자/.test(text)?'fans':/백업|운영|설정/.test(text)?'settings':/처음|명령어/.test(text)?'help':page;
    heading.insertAdjacentHTML('afterbegin',`<span class="section-sticker sticker-${icon}" aria-hidden="true">${studioIcon(icon)}</span>`);
  });
  // 비어 있는 목록(.empty)에 일러스트를 붙입니다. 이미 붙어 있으면(.empty-art) 건너뜁니다.
  document.querySelectorAll('#content .empty').forEach(el=>{
    if(el.querySelector('.empty-art'))return;
    el.classList.add('pocket-empty');
    const art=document.createElement('span');art.className='empty-art';art.setAttribute('aria-hidden','true');art.innerHTML=pocketNote(page==='dashboard'?'songs':page);
    el.prepend(art);
  });
}
