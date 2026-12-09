// public/pwa.mjs — index.html 의 PWA(홈 화면 웹앱) 설치 안내와 오프라인 표시
// 설치 버튼(#app-install)과 연결 끊김 안내(#app-connection)를 제어하고, 서비스 워커(/sw.js)를 등록합니다. 서버 API 호출 없음. 연결: sw.js
const install=document.querySelector('#app-install'),status=document.querySelector('#app-install-status'),connection=document.querySelector('#app-connection');
// 브라우저가 준 '홈 화면에 추가' 설치 이벤트를 보관해 두었다가 버튼을 눌렀을 때 띄웁니다.
let prompt;
// 이미 홈 화면 웹앱(독립 창)으로 실행 중인지 확인.
const standalone=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
function update(){status.textContent=standalone()?'홈 화면 웹앱으로 사용 중':'홈 화면에 추가해 앱처럼 열어보세요';install.hidden=!prompt||standalone();}
addEventListener('beforeinstallprompt',event=>{event.preventDefault();prompt=event;update();});
addEventListener('appinstalled',()=>{prompt=null;update();});
install.addEventListener('click',async()=>{
  if(!prompt)return;const current=prompt;prompt=null;update();
  try{await current.prompt();await current.userChoice;}catch{status.textContent='브라우저 메뉴에서 홈 화면에 추가를 선택해 주세요.';}
});
// 인터넷이 끊기면 안내 줄을 보여 주고, 다시 연결되면 숨깁니다.
function network(){connection.hidden=navigator.onLine;connection.textContent='인터넷 연결이 끊겼어요. 연결 후 다시 시도해 주세요.';}
addEventListener('online',network);addEventListener('offline',network);network();update();
if('serviceWorker'in navigator&&isSecureContext){
  navigator.serviceWorker.register('/sw.js',{scope:'/'}).catch(()=>{status.textContent='웹앱 준비를 마치지 못했어요. 인터넷 연결 후 다시 열어주세요.';});
}
