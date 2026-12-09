// public/sw.js — 서비스 워커(PWA 오프라인 안내 전용)
// pwa.mjs 가 /sw.js 로 등록합니다. 로그인 정보·API 응답은 절대 캐시하지 않고, 인터넷이 끊겼을 때 보여 줄 안내 화면만 준비합니다.
// Only this app's public offline illustration and stylesheet may be cached.
// Never cache a DJ page, credentials, OAuth callbacks, API data or voice recordings.
// 캐시 이름. 버전을 올리면 activate 단계에서 옛 캐시가 지워집니다.
const CACHE='radiomate-offline-v1';
// 오프라인 때 보여 줄 공개 정적 파일만 캐시합니다.
const ASSETS=['/offline.html','/pwa.css','/app-icon.svg'];
// 설치: 오프라인 안내 페이지와 스타일·아이콘을 미리 캐시에 담습니다.
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS))));
// 활성화: 이전 버전 캐시를 지우고 열려 있는 탭을 바로 제어합니다.
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith('radiomate-offline-')&&key!==CACHE)await caches.delete(key);
  await self.clients.claim();
})()));
// 요청 가로채기: 같은 출처 GET 만 다룹니다. 캐시 대상 파일은 네트워크 우선(실패 시 캐시), 첫 화면('/', '/player') 이동이 실패하면 offline.html 을 보여 줍니다. 그 밖의 모든 요청(API·로그인·음성)은 손대지 않습니다.
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(event.request.method!=='GET'||url.origin!==self.location.origin)return;
  if(ASSETS.includes(url.pathname)&&!url.search){
    event.respondWith(fetch(event.request).catch(()=>caches.match(url.pathname)));return;
  }
  // Auth and voice routes deliberately bypass even the offline fallback.
  if(event.request.mode==='navigate'&&!url.search&&['/','/player'].includes(url.pathname)){
    event.respondWith(fetch(event.request).catch(()=>caches.match('/offline.html')));
  }
});
