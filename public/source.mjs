// ==============================================================================
// public/source.mjs : "소스코드 보기" 페이지(/source)의 동작 (브라우저에서 실행되는 코드)
// ==============================================================================
// 하는 일
//   1) /api/source/tree 에서 파일 목록을 받아 왼쪽에 묶음별로 보여 줘요(검색 가능).
//   2) 파일을 누르면 /api/source/file?path=… 로 내용을 받아 줄 번호와 함께 오른쪽에 보여 줘요.
//   3) "방송 모드": 코드를 천천히 자동으로 내리고, 파일 끝에 닿으면 다음 파일로 넘어가 계속 보여 줘요(방송 화면용).
//   4) A−/A＋ 로 글자 크기를 바꿔요(선택은 이 브라우저에 기억).
//
// 안전: 서버에서 받은 글자는 innerHTML 이 아니라 textContent 로만 넣어요. 코드 안에 <script> 같은 글자가 있어도
//       "글자"로만 보일 뿐 실행되지 않아요(XSS 방지). 읽기 전용이라 서버에 아무것도 보내지 않아요(GET 요청만).

// 화면 요소를 id 로 찾아 두는 도우미. 한 번 찾아서 변수에 담아 두면 매번 찾지 않아도 돼요.
const $=id=>document.getElementById(id);
const treeBox=$('tree'),codeBox=$('code'),pathBox=$('path'),stat=$('stat'),search=$('q'),autoBtn=$('auto'),speed=$('speed');

// 상태: files=전체 목록, current=지금 보는 파일 경로, timer=자동 스크롤 타이머(없으면 null)
let files=[],current='',timer=null,pausedUntil=0;

/** GET 요청으로 JSON 을 받아요. 실패하면 오류를 던져서 호출한 쪽이 안내 문구를 보여 줘요. */
async function getJson(url){
  const res=await fetch(url,{headers:{Accept:'application/json'}});
  if(!res.ok)throw Error((await res.json().catch(()=>({}))).error||'불러오지 못했어요.');
  return res.json();
}

/** 왼쪽 파일 목록을 그려요. query 가 있으면 경로에 그 글자가 들어간 파일만 보여 줘요(대소문자 무시). */
function renderTree(){
  const query=search.value.trim().toLowerCase();
  treeBox.replaceChildren();
  let group='';
  for(const file of files){
    if(query&&!file.path.toLowerCase().includes(query))continue;
    // 묶음이 바뀔 때마다 작은 제목(<h2>)을 넣어요.
    if(file.group!==group){group=file.group;const h=document.createElement('h2');h.textContent=group;treeBox.append(h);}
    const button=document.createElement('button');
    button.className='file';button.dataset.path=file.path;
    button.textContent=file.path;
    const small=document.createElement('small');small.textContent=`${file.lines}줄`;button.append(small);
    if(file.path===current)button.setAttribute('aria-current','true');
    button.addEventListener('click',()=>openFile(file.path));
    treeBox.append(button);
  }
}

/** 한 줄이 주석인지 대충 알아봐요: // · # · /* · * 로 시작하면 주석 줄(색을 다르게 보여 줘요). */
const isComment=line=>/^\s*(?:\/\/|#|\/\*|\*)/u.test(line);

/** 파일을 받아 오른쪽에 줄 번호와 함께 그려요. 다 그리면 맨 위로 스크롤합니다. */
async function openFile(path){
  try{
    const data=await getJson('/api/source/file?path='+encodeURIComponent(path));
    current=path;
    pathBox.textContent=`${data.path}  ·  ${data.lines}줄`;
    // DocumentFragment: 한꺼번에 모아서 붙이면 줄이 많아도 화면 갱신이 한 번만 일어나 빨라요.
    const frag=document.createDocumentFragment();
    data.text.split('\n').forEach((line,index)=>{
      const row=document.createElement('div');row.className='row'+(isComment(line)?' c':'');
      const n=document.createElement('span');n.className='n';n.textContent=String(index+1);
      const t=document.createElement('span');t.className='t';t.textContent=line;   // textContent: 글자 그대로(HTML 로 해석하지 않음)
      row.append(n,t);frag.append(row);
    });
    codeBox.replaceChildren(frag);codeBox.scrollTop=0;
    history.replaceState(null,'','#'+encodeURIComponent(path));                   // 주소 뒤에 #경로 를 붙여 링크로 공유할 수 있게 해요
    renderTree();
  }catch(error){
    codeBox.replaceChildren();const div=document.createElement('div');div.className='empty';div.textContent=error.message;codeBox.append(div);
  }
}

/** 방송 모드의 한 걸음: 속도에 비례해 조금씩 내려가고, 끝에 닿으면 잠깐 멈췄다가 다음 파일을 열어요. */
function step(){
  if(Date.now()<pausedUntil)return;
  const atEnd=codeBox.scrollTop+codeBox.clientHeight>=codeBox.scrollHeight-2;
  if(atEnd){
    // 3초 쉬었다가(pausedUntil) 다음 파일로. 목록 끝이면 처음 파일로 돌아가 계속 순환해요.
    pausedUntil=Date.now()+3000;
    const visible=files.map(f=>f.path),next=visible[(visible.indexOf(current)+1)%visible.length];
    if(next)setTimeout(()=>openFile(next),3000);
    return;
  }
  codeBox.scrollTop+=Number(speed.value);
}

/** 방송 모드를 켜고 끄는 스위치. 40ms 마다 step() 을 불러 부드럽게 내려가요(1초에 약 25번). */
function setAuto(on){
  autoBtn.setAttribute('aria-pressed',String(on));
  autoBtn.textContent=on?'⏸ 멈추기':'▶ 방송 모드';
  clearInterval(timer);timer=on?setInterval(step,40):null;
  if(on&&!current&&files[0])openFile(files[0].path);
}

// 글자 크기: --code-size 변수를 바꿔요(11~34px). localStorage 에 저장해 새로고침해도 유지돼요.
function setSize(px){
  const size=Math.max(11,Math.min(34,px));
  document.documentElement.style.setProperty('--code-size',size+'px');
  try{localStorage.setItem('source-size',String(size));}catch{/* 저장이 막힌 브라우저에서는 그냥 넘어가요 */}
  return size;
}
let size=Number(localStorage.getItem('source-size'))||15;setSize(size);
$('smaller').addEventListener('click',()=>{size=setSize(size-2);});
$('bigger').addEventListener('click',()=>{size=setSize(size+2);});
autoBtn.addEventListener('click',()=>setAuto(autoBtn.getAttribute('aria-pressed')!=='true'));
search.addEventListener('input',renderTree);
// 사람이 직접 스크롤하거나 키를 누르면 자동 스크롤을 4초 쉬어서, 읽던 곳을 뺏지 않게 해요.
for(const type of ['wheel','touchstart','keydown'])codeBox.addEventListener(type,()=>{pausedUntil=Date.now()+4000;},{passive:true});

// 시작: 목록을 받아 그리고, 주소에 #경로 가 있으면 그 파일을 바로 열어요.
(async()=>{
  try{
    const data=await getJson('/api/source/tree');
    files=data.files;
    stat.textContent=`파일 ${data.totalFiles}개 · 총 ${data.totalLines.toLocaleString('ko-KR')}줄 · 읽기 전용`;
    renderTree();
    const wanted=decodeURIComponent(location.hash.slice(1));
    if(wanted&&files.some(f=>f.path===wanted))openFile(wanted);
  }catch(error){stat.textContent=error.message;}
})();
