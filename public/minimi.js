// public/minimi.js — 마스코트(미니미) 스티커를 배경과 카드 빈 곳에 흩뿌리는 장식 스크립트
// index.html 에서 불러오며 기능과 무관한 순수 장식입니다. 서버 호출 없음. 이미지: /radio-bloom-mini.webp
// 난수는 고정 씨앗(seed)으로 만들어 새로 고침해도 배치가 같습니다.
// Minimi: scatters the mascot into the page background and into any empty gap inside cards.
// 전체가 `(() => { ... })();` 모양의 '즉시 실행 함수(IIFE)'입니다. 안에서 만든 변수가 전역(window)을 오염시키지 않게 하려는 관용구입니다.
(() => {
  // 스티커 이미지 주소. 맨 앞 '/' 는 사이트 루트(public 폴더 기준) 경로라는 뜻입니다.
  const SRC = '/radio-bloom-mini.webp';
  // 간단한 난수 생성기(LCG: 선형 합동 생성기). Math.random() 대신 쓰는 이유: 같은 seed 에서 시작하면 항상 같은 수열이 나와
  // 새로 고침해도 스티커 위치가 매번 똑같기 때문입니다. 16807 과 2147483647(2^31-1)은 널리 쓰이는 표준 상수입니다.
  // rnd() 는 0 이상 1 미만의 실수를 돌려줍니다.
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // 직전에 그린 배경의 '크기+화면 상태' 문자열. 같으면 다시 그리지 않아 불필요한 DOM 작업을 줄입니다.
  let wallpaperSize='';
  // 스티커 <img> 한 장을 만들어 layer(부모 요소)에 붙입니다.
  // x,y: 왼쪽/위 좌표(px), size: 너비(px), rotation: 기울기(deg, 도), flip: 좌우 반전 여부(0/1), index: 몇 번째인지.
  // --r, --f 는 CSS 변수(사용자 정의 속성)이며 실제 회전/반전 계산은 CSS 쪽(.minimi-layer img 규칙)에서 합니다.
  // animation-delay 를 음수로 주면 애니메이션이 '이미 진행된 상태'에서 시작되어, 스티커마다 움직임 타이밍이 어긋나 자연스럽습니다(0.47초 간격).
  // alt='' 는 장식 이미지라 스크린리더가 읽지 않게 하는 접근성 설정, decoding='async' 는 이미지 해석을 화면 그리기와 분리해 끊김을 줄입니다.
  function sticker(layer,x,y,size,rotation,flip,index){
    const img=document.createElement('img');img.src=SRC;img.alt='';img.decoding='async';
    img.style.cssText=`left:${Math.round(x)}px;top:${Math.round(y)}px;width:${size}px;--r:${rotation}deg;--f:${flip};animation-delay:-${index*.47}s`;
    layer.appendChild(img);
  }
  // [페이지 전체 배경 스티커] 페이지 맨 뒤에 깔리는 '.minimi-layer' 박스를 만들거나 찾아서 스티커를 격자(grid) 모양으로 흩뿌립니다.
  function makeLayer() {
    // 이미 만든 레이어가 있으면 재사용하고, 없으면 <div> 를 새로 만들어 <body> 맨 앞(prepend)에 넣습니다.
    // aria-hidden='true' 는 보조기기(스크린리더)에게 "이 요소는 읽지 말라"고 알리는 속성입니다.
    let layer=document.querySelector('.minimi-layer');
    if(!layer){layer=document.createElement('div');layer.className='minimi-layer';layer.setAttribute('aria-hidden','true');document.body.prepend(layer);}
    // Exclude the previous wallpaper from page measurement so shorter menus shrink again.
    // (이전 배경 높이가 body.scrollHeight 에 섞여 들어가면 메뉴가 짧아져도 페이지가 줄지 않으므로, 먼저 높이를 0 으로 만들고 측정합니다.)
    layer.style.height='0px';
    // width: 스크롤바를 뺀 화면 너비(px). height: 문서 전체 높이와 창 높이 중 큰 값(px).
    // key: 너비:높이:현재 페이지:로그인 숨김 여부 를 이어 붙인 '지문'. 아무것도 안 바뀌었으면 아래에서 바로 return 합니다.
    // `?.` 는 옵셔널 체이닝: 요소가 없어도 오류 없이 undefined 가 됩니다.
    const width=document.documentElement.clientWidth,height=Math.max(document.body.scrollHeight,innerHeight),key=width+':'+height+':'+document.querySelector('#shell')?.dataset.page+':'+document.querySelector('#login')?.hidden;
    layer.style.height=height+'px';
    // 지문이 같으면 중단. 달라졌으면 지문을 저장하고 기존 스티커를 모두 지운 뒤(replaceChildren) 난수 씨앗을 7로 되돌려 같은 배치를 재현합니다.
    if(key===wallpaperSize)return;wallpaperSize=key;layer.replaceChildren();seed=7;
    // 스티커를 놓으면 안 되는 영역(제목, 버튼, 설명문 등 글자가 있는 곳)의 사각형 목록입니다.
    // getBoundingClientRect() 는 '화면(뷰포트) 기준' 좌표를 주므로 scrollY(스크롤된 양)를 더해 '문서 기준' 좌표로 바꿉니다.
    // 너비·높이가 0 인(숨겨진) 요소는 filter 로 뺍니다.
    const blocked=[...document.querySelectorAll('#page-title,.header-actions,.page-description,.banner,.welcome-top,.landing-copy,.welcome-footer,footer,body>p')].map(el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top+scrollY,bottom:r.bottom+scrollY,width:r.width,height:r.height};}).filter(r=>r.width&&r.height);
    // 화면 너비 800px 미만이면 모바일로 보고 스티커를 더 작게·촘촘하지 않게 배치합니다. stepX/stepY 는 격자 칸 간격(px).
    const mobile=width<800,stepX=mobile?105:170,stepY=mobile?155:180;
    // index: 지금까지 놓은 스티커 수. 150장을 넘기지 않도록 상한을 둬서 긴 페이지에서도 성능이 떨어지지 않게 합니다.
    let index=0;
    // 바깥 for 는 세로(y), 안쪽 for 는 가로(x)로 격자를 훑습니다(중괄호 없이 for 를 이어 쓴 형태).
    for(let y=22;y<height-30&&index<150;y+=stepY)for(let x=10;x<width-25&&index<150;x+=stepX){
      // 크기: 기본값 + 0~변동폭 만큼 무작위(px).
      const size=Math.round((mobile?25:36)+rnd()*(mobile?9:20));
      // 가로 위치: 홀수 줄은 stepX 의 40% 만큼 옆으로 밀어 벽돌처럼 어긋나게 하고, 약간(0~20px) 흔든 뒤 화면 밖으로 나가지 않게 Math.max/min 으로 가둡니다.
      const px=Math.max(3,Math.min(width-size-4,x+((Math.round(y/stepY)%2)?stepX*.4:0)+rnd()*20));
      // 세로 위치: 0~40px 흔들되 문서 맨 아래를 넘지 않게 제한합니다.
      const py=Math.min(height-size-4,y+rnd()*40);
      // 후보 사각형(px,py,size)이 '금지 영역'과 10px 여백 안에서 겹치면(두 사각형 겹침 판정) 이 칸은 건너뜁니다(continue).
      if(blocked.some(r=>px<r.right+10&&px+size>r.left-10&&py<r.bottom+10&&py+size>r.top-10))continue;
      sticker(layer,px,py,size,Math.round(rnd()*24-12),rnd()<.5?0:1,index++);
    }
  }
  // [환영 화면 종이 무늬] 로그인 전 환영 카드(.welcome-home) 안쪽 바닥에 작은 스티커를 깝니다. 글자·버튼이 있는 곳은 피합니다.
  function fillWelcomePaper(){
    // 환영 화면이 없거나 숨겨져 있으면(hidden 속성) 아무것도 하지 않습니다.
    const host=document.querySelector('.welcome-home');if(!host||host.hidden)return;
    // ':scope > ' 는 "host 바로 아래 자식 중에서만" 찾으라는 선택자입니다.
    let layer=host.querySelector(':scope > .minimi-wallpaper');
    if(!layer){layer=document.createElement('div');layer.className='minimi-wallpaper';layer.setAttribute('aria-hidden','true');host.prepend(layer);}
    // 호출할 때마다 기존 스티커를 비우고 새로 그립니다.
    layer.replaceChildren();
    // box: 환영 카드의 화면 좌표 사각형. blocked: 피해야 할 사각형 목록.
    const box=host.getBoundingClientRect(),blocked=[];
    // 버튼·링크·입력창·무대·기능 카드가 차지한 영역을 금지 영역에 넣습니다.
    for(const el of host.querySelectorAll('button,a,input,.welcome-stage,.welcome-features article')){
      const r=el.getBoundingClientRect();if(r.width&&r.height)blocked.push(r);
    }
    // TreeWalker: DOM 트리에서 '텍스트 노드'만 차례로 훑는 도구입니다. 글자가 실제로 그려진 줄마다 사각형을 얻기 위해 사용합니다.
    const walker=document.createTreeWalker(host,NodeFilter.SHOW_TEXT);
    while(walker.nextNode()){
      // 공백뿐인 노드와 배경 레이어 안의 노드는 건너뜁니다.
      const node=walker.currentNode;if(!node.textContent.trim()||node.parentElement.closest('.minimi-wallpaper'))continue;
      // Range 로 텍스트 노드 전체를 선택하면 getClientRects() 가 줄바꿈된 줄마다의 사각형을 돌려줍니다.
      const range=document.createRange();range.selectNodeContents(node);
      for(const rect of range.getClientRects())if(rect.width&&rect.height)blocked.push(rect);
    }
    // 700px 미만이면 모바일: 스티커 크기 30px/38px, 칸 간격(stepX,stepY)도 모바일이 더 좁습니다.
    const mobile=box.width<700,size=mobile?30:38,stepX=mobile?75:125,stepY=mobile?100:105;
    let index=0;
    for(let y=55;y<box.height-40;y+=stepY)for(let x=18;x<box.width-size-16;x+=stepX){
      // 홀수 줄은 12px 오른쪽으로 밀어 어긋나게 합니다. px,py 는 카드 안쪽 기준, left/top 은 화면 기준(금지 영역과 비교하기 위해).
      const px=x+(Math.round(y/stepY)%2)*12,py=y;
      const left=box.left+px,top=box.top+py;
      // 12px 여백을 두고 겹치면 건너뜁니다. 위치와 기울기는 무작위가 아니라 index 로 정해져 항상 같습니다.
      if(blocked.some(r=>left<r.right+12&&left+size>r.left-12&&top<r.bottom+12&&top+size>r.top-12))continue;
      sticker(layer,px,py,size,index%2?-9:8,index%3===0?1:0,index++);
    }
  }
  // [카드 빈틈 채우기] 각 카드(.card) 안에서 내용 아래에 남는 빈 공간에 스티커 한 장을 놓습니다.
  // 재생 패널(.playback-panel)과 통계 카드(.stat-card)는 :not() 으로 제외합니다.
  function fillGaps() {
    for (const card of document.querySelectorAll('main .card:not(.playback-panel):not(.stat-card)')) {
      // 지난번에 넣은 빈틈 스티커를 먼저 지워 중복을 막습니다.
      card.querySelectorAll(':scope > .minimi-gap').forEach(x => x.remove());
      const box = card.getBoundingClientRect();
      // 높이가 0 이거나(숨김) offsetParent 가 null(display:none 상태)이면 건너뜁니다.
      if (!box.height || card.offsetParent === null) continue;
      // last: 카드 안 '일반 흐름' 자식들 중 가장 아래쪽 끝의 y 좌표. position:absolute 인 자식(이미 있는 장식)은 계산에서 뺍니다.
      let last = box.top;
      for (const el of card.children) {
        if (getComputedStyle(el).position === 'absolute') continue;
        last = Math.max(last, el.getBoundingClientRect().bottom);
      }
      // pad: 카드의 아래쪽 안여백(padding-bottom, px). 읽지 못하면(NaN) 20 을 씁니다.
      const pad = parseFloat(getComputedStyle(card).paddingBottom) || 20;
      // free: 마지막 내용과 카드 아래 여백 사이에 남은 세로 공간(px).
      const free = box.bottom - pad - last;
      // 46px 보다 좁으면 세로 빈틈이 없다고 보고 '마지막 줄 오른쪽 빈 곳'을 대신 찾습니다.
      if (free < 46) {
        // No vertical gap: fall back to the empty space to the right of the last row.
        // row: 높이 24px 이상인 마지막 일반 자식(마지막 줄). 없으면 이 카드는 포기합니다.
        let row = null;
        for (const el of card.children) if (getComputedStyle(el).position !== 'absolute' && el.getBoundingClientRect().height >= 24) row = el;
        if (!row) continue;
        // used: 그 줄의 '실제 내용'이 차지한 사각형(Range 사용). room: 내용 오른쪽 끝에서 카드 오른쪽 끝까지 남은 폭(20px 여유 제외).
        const rr = row.getBoundingClientRect(), range = document.createRange();
        range.selectNodeContents(row);
        const used = range.getBoundingClientRect(), room = box.right - used.right - 20;
        // 폭이 72px 미만이거나 줄이 90px 보다 높으면(스티커가 어색함) 놓지 않습니다.
        if (room < 72 || rr.height > 90) continue;
        // 스티커 크기는 줄 높이+12px 이되 40~60px 범위로 제한합니다.
        const size = Math.max(40, Math.min(60, Math.round(rr.height + 12)));
        // 카드 안에서 position:absolute 로 놓이는 스티커(.minimi-gap). right 는 카드 오른쪽 끝에서의 거리, top 은 그 줄의 세로 중앙 근처(px).
        const img = document.createElement('img');
        img.className = 'minimi-gap'; img.src = SRC; img.alt = ''; img.setAttribute('aria-hidden', 'true');
        img.style.cssText = `width:${size}px;right:${22 + Math.round(rnd() * 30)}px;top:${Math.round(rr.top + rr.height / 2 - box.top - size * 0.45)}px;--r:${Math.round(rnd() * 16 - 8)}deg;--f:${rnd() < 0.5 ? 0 : 1}`;
        card.appendChild(img);
        continue;
      }
      // 세로 빈틈이 충분한 경우: 크기는 빈 공간-6px 이되 최대 72px. 카드 오른쪽 아래에 놓습니다(bottom 은 카드 아래 여백 안쪽, 최소 6px).
      const size = Math.min(Math.round(free - 6), 72);
      const img = document.createElement('img');
      img.className = 'minimi-gap'; img.src = SRC; img.alt = ''; img.setAttribute('aria-hidden', 'true');
      img.style.cssText = `width:${size}px;right:${16 + Math.round(rnd() * 40)}px;bottom:${Math.max(6, pad - 8)}px;--r:${Math.round(rnd() * 16 - 8)}deg;--f:${rnd() < 0.5 ? 0 : 1}`;
      card.appendChild(img);
    }
  }
  // [다시 그리기 예약] 화면이 바뀔 때마다 즉시 계산하면 느리므로 '디바운스'합니다: 120ms 안에 또 호출되면 이전 예약을 취소하고 다시 120ms 기다립니다.
  // 그리는 동안에는 observer.disconnect() 로 감시를 잠시 끊습니다. 스티커 추가 자체가 DOM 변화로 감지되어 무한 반복되는 것을 막기 위해서입니다.
  let timer;
  const schedule = () => { clearTimeout(timer); timer = setTimeout(() => { observer.disconnect(); makeLayer(); fillWelcomePaper(); fillGaps(); observe(); }, 120); };
  // MutationObserver: DOM 이 바뀌면(요소 추가/삭제, 속성 변경) 알려 주는 브라우저 기능입니다. 여기서는 바뀔 때마다 schedule 을 부릅니다.
  const observer = new MutationObserver(schedule);
  // 감시 대상: <main> 안의 자식 추가/삭제(childList, subtree=하위 전체), 그리고 #login/#shell 의 hidden 속성 변화(화면 전환).
  const observe = () => { const m = document.querySelector('main'); if (m) observer.observe(m, { childList: true, subtree: true }); for(const host of document.querySelectorAll('#login,#shell'))observer.observe(host,{attributes:true,attributeFilter:['hidden']}); };
  // 시작: 처음 한 번 그리고, 감시를 켜고, 창 크기 변경(resize)·웹폰트 로딩 완료 때도 다시 그리도록 예약합니다(폰트가 바뀌면 글자 크기가 달라져 금지 영역이 변하므로).
  const start = () => { makeLayer(); observe(); schedule(); addEventListener('resize', schedule); document.fonts?.ready.then(schedule); };
  // HTML 을 아직 읽는 중(loading)이면 DOMContentLoaded 이벤트(문서 구조 준비 완료)를 기다렸다가, 이미 끝났으면 바로 start 합니다.
  document.readyState === 'loading' ? addEventListener('DOMContentLoaded', start) : start();
})();
