// public/community.mjs — 채팅방(chat)·날씨/여행/교통(lifestyle)·AI 대화(ai) 화면 구성
// app.js 의 해당 page 에서 mountCommunity(host,{page,api,...}) 로 #community-panel 안에 붙이며, chat.html 에서는 단독 페이지로도 씁니다.
// 서버 API: /api/chat, /api/chat-send, /api/chat-delete, /api/chat-link, /api/chat-public/<토큰>(공개 채팅 보기),
//           /api/lifestyle(날씨·맛집·여행 검색), /api/ai, /api/ai-talk, /api/ai-reset(AI 대화).
// 하위 조각: dining-ui/dining-guide(맛집), weather-ui(날씨), travel-ui(여행).
import {diningGuideHTML,bindDiningGuide,foodOptions} from './dining-ui.mjs';
import {weatherHTML} from './weather-ui.mjs';
import {travelPanelHTML,bindTravel,loadDistrictWeather} from './travel-ui.mjs';
// 맛집·카페 검색 결과 카드 한 장 (넓게 찾기는 최대 1000곳이라 30곳씩 나눠 보여 줌)
const PLACE_PAGE=30;
const placeCard=x=>`<article><h3>${esc(x.title)}</h3><p class="small">${esc(x.category)}</p><p>${esc(x.address)}</p>${x.distance?`<p class="small">기준 지점에서 약 ${esc(x.distance)}</p>`:''}${x.telephone?`<p>☎ <a href="tel:${esc(x.telephone.replace(/[^0-9+]/g,''))}">${esc(x.telephone)}</a></p>`:''}${x.matchedQuery?`<p class="small">검색어 · ${esc(x.matchedQuery)}</p>`:''}<a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">네이버 지도에서 보기 (영업시간·전화·길찾기) ↗</a>${x.originalUrl?` · <a href="${esc(x.originalUrl)}" target="_blank" rel="noopener noreferrer">업체 원문 ↗</a>`:''}</article>`;
// HTML 이스케이프. 서버/사용자 문자열을 innerHTML 템플릿에 넣을 때는 반드시 esc() 를 거쳐야 합니다(XSS 방지). null/undefined 는 빈 문자열이 됩니다.
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// 라벨+입력칸 한 묶음을 만드는 HTML 조각. label/html 은 코드에서 만든 신뢰 문자열만 넘깁니다.
const field=(label,html)=>`<label class="field">${label}${html}</label>`;
// 화면 마운트. page: 'ai'(AI 대화) | 'chat'(채팅방) | 그 외(생활정보: 날씨·여행·맛집). api(path,data): app.js 가 주는 인증 포함 요청 함수(data 가 있으면 POST).
// publicToken: 있으면 로그인 없는 '손님 모드'(공개 채팅 링크). 이때 request 는 api 대신 /api/chat-public/<토큰> 으로 직접 fetch 합니다(12초 제한).
// botProfile: 봇 이름/아바타. 반환값: 화면을 떠날 때 부르는 정리 함수(주기 새로고침 중지).
export function mountCommunity(host,{page,api,publicToken='',botProfile={}}={}){
 // timer=채팅 새로고침 타이머, loading=조회 중복 방지, closed=정리 후 더 이상 갱신 안 함, revision=직전 메시지 JSON(변경 감지용).
 let timer,loading=false,closed=false,revision='';const publicMode=!!publicToken;
 // 안내 문구 영역([role=status])에 텍스트를 표시합니다. 이 요소가 없으면 조용히 무시.
 const status=text=>{const el=host.querySelector('[role=status]');if(el)el.textContent=text;};
 // 손님 모드: 공개 토큰 주소로 GET/POST(data 있으면 POST, 본문 JSON). 실패 시 서버가 준 error 문구로 예외를 던집니다. 비손님 모드: 그냥 api 를 씁니다.
 const request=publicMode?async(path,data)=>{const res=await fetch('/api/chat-public/'+publicToken,{method:data?'POST':'GET',headers:data?{'Content-Type':'application/json'}:{},body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(12000)});const result=await res.json();if(!res.ok)throw Error(result.error||'채팅 연결에 실패했습니다.');return result;}:api;
 // === AI 대화 화면 ===
 if(page==='ai'){
  host.innerHTML=`<div class="card community-card"><div class="community-heading"><div><span class="community-kicker">your little AI friend</span><h2>오늘은 무슨 이야기를 나눌까요? ♡</h2></div><img src="${esc(botProfile.avatar||'/radio-bloom-mini.webp')}" alt="" width="70" height="70"></div><p class="small">OpenAI와 자유롭게 이야기할 수 있어요. 입력한 질문과 최근 대화 6쌍이 OpenAI로 전송됩니다. 서버 대화 기록은 30분간 메모리에 보관하며 재시작 시 사라집니다. 스푼에서는 !채팅 질문, !채팅 초기화를 사용하세요.</p><p role="status" aria-live="polite"></p><div id="ai-messages" class="community-messages" aria-live="polite"></div><form id="ai-form">${field('AI에게 이야기하기','<textarea name="question" maxlength="1000" rows="3" required placeholder="오늘 하루가 힘들었어. 잠깐 이야기할래?"></textarea>')}<div class="actions"><button class="primary">AI에게 보내기 ♡</button><button id="ai-reset" type="button">대화 초기화</button></div></form><p class="small">AI 답변은 틀릴 수 있어요. 최신 날씨와 장소 정보는 날씨 · 맛집 · 카페 메뉴에서 확인하세요. 방송당 하루 최대 100회, 질문 간격 10초입니다. API 사용료가 발생합니다.</p></div>`;
  // add(role,text): 말풍선 추가. textContent 로 넣어 HTML 이 해석되지 않으며, 추가 후 맨 아래로 스크롤합니다. sending 은 전송 중복 방지.
  const list=host.querySelector('#ai-messages');let sending=false;
  const add=(role,text)=>{const article=document.createElement('article');article.className='community-message '+(role==='assistant'?'dj':'guest');const name=document.createElement('strong');name.textContent=role==='assistant'?(botProfile.name||'라디오메이트')+' ♡':'나';const p=document.createElement('p');p.textContent=text;article.append(name,p);list.append(article);list.scrollTop=list.scrollHeight;};
  // 진입 시 AI 설정 여부·오늘 사용량·이전 대화 기록을 불러옵니다. 응답이 오기 전에 화면을 떠났다면(host 분리) 아무것도 하지 않습니다.
  void api('/api/ai').then(data=>{if(!host.isConnected)return;status(data.configured?`AI 연결 설정됨 · 오늘 ${data.used}/${data.dailyLimit}회 사용`:'PC에서 OpenAI API 키를 설정해주세요.');for(const message of data.history)add(message.role,message.content);}).catch(e=>status(e.message));
  // 질문 전송: 전송 중에는 버튼을 잠그고, 성공하면 질문/답변을 화면에 추가하고 입력칸을 비웁니다. 실패하면 서버 오류 문구를 표시합니다(일일 100회·10초 간격 제한 등).
  host.querySelector('#ai-form').onsubmit=async e=>{e.preventDefault();if(sending)return;sending=true;const form=e.currentTarget,text=form.elements.question.value;form.querySelectorAll('button').forEach(b=>b.disabled=true);status('다정한 답변을 생각하고 있어요…');try{const data=await api('/api/ai-talk',{text});add('user',text);add('assistant',data.text);form.elements.question.value='';status('답변이 도착했어요 ♡');}catch(err){status(err.message);}finally{sending=false;form.querySelectorAll('button').forEach(b=>b.disabled=false);}};
  // 서버 쪽 대화 기록과 화면 목록을 함께 비웁니다.
  host.querySelector('#ai-reset').onclick=async()=>{try{await api('/api/ai-reset',{});list.replaceChildren();status('대화를 초기화했어요.');}catch(e){status(e.message);}};
 // === 채팅방 화면 (DJ 관리 화면 + 손님 공개 페이지 겸용) ===
 }else if(page==='chat'){
  host.innerHTML=`<div class="card community-card"><div class="community-heading"><div><span class="community-kicker">little radio lounge</span><h2>우리 방송의 작은 대화방 ♡</h2></div><img src="${esc(botProfile.avatar||'/radio-bloom-mini.webp')}" alt="" width="70" height="70"></div><p class="small">라디오메이트 안에서 나누는 별도 대화방입니다. 손님 이름은 스푼 인증 이름이 아니며, 스푼 채팅으로 자동 전송되지 않습니다. 최근 100개 · 7일간 표시합니다.</p><p class="dj-status-banner" aria-live="polite" hidden></p>${publicMode?'':`<div class="actions"><button data-chat-link="enable">입장 링크 열기</button><button data-chat-link="disable">접수 닫기</button><button data-chat-link="rotate">링크 새로 만들기</button></div><label class="field">청취자 초대 주소<input readonly id="chat-url" aria-label="청취자 초대 주소" placeholder="입장 링크를 열어주세요"></label>`}<p role="status" aria-live="polite"></p><div class="community-messages" aria-label="채팅 메시지" aria-live="polite"></div><form id="community-chat-form">${publicMode?field('표시 이름 (스푼 미인증)','<input name="name" maxlength="30" required autocomplete="nickname">'):'<p class="small">관리자 메시지는 DJ로 표시됩니다.</p>'}${field('함께 나누고 싶은 이야기','<textarea name="message" maxlength="400" rows="3" required placeholder="다정한 인사를 건네보세요 ♡"></textarea>')}<button class="primary" type="submit">메시지 보내기 ♡</button></form></div>`;
  // 3초마다 메시지를 다시 불러오는 함수. loading 플래그로 중복 호출을 막고, 화면이 사라졌거나 closed 면 중단합니다. 끝나면(finally) 다음 3초 타이머를 다시 겁니다.
  // 메시지 목록이 이전과 같으면(revision 비교) DOM 을 다시 그리지 않아 스크롤/선택이 유지됩니다.
  async function refresh(){if(loading||!host.isConnected||closed)return;loading=true;clearTimeout(timer);try{
   const data=await request('/api/chat');if(!host.isConnected)return;
   // DJ 화면의 '청취자 초대 주소' 입력칸 갱신(손님 모드에는 이 칸이 없음).
   const link=host.querySelector('#chat-url');if(link)link.value=data.url||'';
   // DJ가 자리비움·화장실 등 상태를 남기면 대화방 위쪽에 알려 줍니다.
   const banner=host.querySelector('.dj-status-banner');if(banner){const st=data.djStatus;banner.hidden=!st;if(st){const m=Math.max(1,Math.round((Date.now()-st.since)/60000));banner.textContent=`DJ 상태 · ${st.text} (${m<60?m+'분':Math.floor(m/60)+'시간'+(m%60?' '+m%60+'분':'')} 전부터) · 잠시만 기다려 주세요 ♡`;}}
   // 테스트(미리보기) 채팅이면 링크 관리 버튼을 막고 안내합니다. 실제 방송에는 전달되지 않습니다.
   if(data.preview){host.querySelectorAll('[data-chat-link]').forEach(b=>b.disabled=true);status('테스트 채팅입니다. 실제 방송·외부 청취자에게 전달되지 않습니다.');}
   // 목록을 다시 그리기 전에, 사용자가 맨 아래 근처(80px 이내)를 보고 있었는지 기억합니다. 그럴 때만 새 메시지에 맞춰 자동 스크롤합니다(과거 글을 읽는 중이면 유지).
   const next=JSON.stringify(data.messages);if(next!==revision){revision=next;const list=host.querySelector('.community-messages'),nearEnd=list.scrollHeight-list.scrollTop-list.clientHeight<80;list.replaceChildren();
    if(!data.messages.length){const empty=document.createElement('p');empty.className='small';empty.textContent='아직 메시지가 없어요. 첫 인사를 남겨주세요 ♡';list.append(empty);}
    for(const m of data.messages){const row=document.createElement('article');row.className='community-message '+m.role;const heading=document.createElement('strong');heading.textContent=m.role==='dj'?'방송 DJ':m.name+' · 손님';const time=document.createElement('time');time.textContent=new Date(m.time).toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit'});const text=document.createElement('p');text.textContent=m.text;row.append(heading,time,text);
     // DJ 화면에서만 메시지별 삭제 버튼 표시(손님 모드에는 없음). 시간은 항상 한국 시간(Asia/Seoul)으로 표시합니다.
     if(!publicMode){const button=document.createElement('button');button.textContent='삭제';button.setAttribute('aria-label',m.name+' 메시지 삭제');button.onclick=async()=>{try{await api('/api/chat-delete',{id:m.id});await refresh();}catch(e){status(e.message);}};row.append(button);}list.append(row);
    }if(nearEnd)list.scrollTop=list.scrollHeight;
   }
  }catch(e){status(e.message);}finally{loading=false;if(host.isConnected&&!closed)timer=setTimeout(refresh,3000);}}
  // 메시지 전송. 이중 전송 방지를 위해 버튼을 잠그고, 요청마다 crypto.randomUUID() id 를 보내 서버가 중복 수신을 걸러낼 수 있게 합니다. 손님은 입력한 이름, DJ 는 'DJ' 로 보냅니다.
  host.querySelector('form').onsubmit=async e=>{e.preventDefault();const form=e.currentTarget,button=form.querySelector('button'),text=form.elements.message.value;if(button.disabled)return;button.disabled=true;try{await request('/api/chat-send',{text,name:publicMode?form.elements.name.value:'DJ',id:crypto.randomUUID()});form.elements.message.value='';status('메시지를 보냈어요 ♡');clearTimeout(timer);await refresh();}catch(err){status(err.message);}finally{button.disabled=false;}};
  // 입장 링크 관리 버튼: data-chat-link 값(enable/disable/rotate)을 서버에 그대로 전달하고 목록을 새로고침합니다.
  host.querySelectorAll('[data-chat-link]').forEach(button=>button.onclick=async()=>{button.disabled=true;try{await api('/api/chat-link',{action:button.dataset.chatLink});clearTimeout(timer);await refresh();status(button.dataset.chatLink==='disable'?'채팅방 입장을 닫았습니다.':'입장 주소를 복사해 청취자에게 알려주세요.');}catch(e){status(e.message);}finally{button.disabled=false;}});
  void refresh();
 // === 생활정보 화면: 날씨 / 여행 / 맛집·카페 / 대화 도우미 ===
 }else{
  host.innerHTML=`<div class="card community-card"><div class="community-heading"><div><span class="community-kicker">a lovely day together</span><h2>오늘의 날씨와 작은 취향 ☁</h2></div><img src="${esc(botProfile.avatar||'/radio-bloom-mini.webp')}" alt="" width="70" height="70"></div><p class="small">날씨를 살펴보고, 오늘 먹고 싶은 한 끼와 쉬어갈 카페를 찾아보세요.</p><div class="actions"><label class="field">날씨 조회 기간<select id="weather-period" aria-label="날씨 조회 기간"><option value="current">현재 전국 날씨</option><option value="tomorrow">내일 전국 날씨</option><option value="thisWeek">이번 주 전국 날씨 (월~일)</option><option value="nextWeek">다음 주 전국 날씨 (월~일)</option></select></label><label class="field">지역 범위<input id="weather-region" list="weather-location-list" maxlength="60" placeholder="전체 또는 서울 강남구"></label><button id="weather-load" class="primary">전국 날씨 불러오기</button></div><div id="weather-result"></div><p class="small">주간 예보는 전국 시·군·구를 나누어 표시합니다. 현재 전국 날씨는 기존 시·도 대표지점 기준입니다.</p></div>${travelPanelHTML()}<div class="card community-card"><h2>맛집 · 카페 찾기 ♡</h2>${diningGuideHTML()}<form id="places-form"><div class="fields">${field('지역','<input name="region" maxlength="60" required placeholder="예: 광주 동명동">')}${field('찾을 곳','<select name="placeKind"><option>맛집</option><option>카페</option></select>')}${field('음식 종류','<select name="foodType">'+foodOptions()+'</select>')}${field('식사 시간','<select name="meal"><option value="">지금 시간에 맞게</option><option>아침</option><option>점심</option><option>저녁</option></select>')}</div><label class="dining-expand"><input type="checkbox" name="extended" checked>더 많이 찾기 · 음식 종류·근처 지역까지 최대 1000곳, 중복 제외 (몇 초 걸려요)</label><button class="primary">추천 장소 찾기</button></form><div id="places-result"></div><p class="small">네이버 지역 검색 결과입니다. 영업시간·가격은 방문 전에 확인해주세요.</p></div><div class="card community-card"><h2>방송 대화 도우미</h2><p class="small">인사, 날씨, 맛집·카페 질문을 도와요. 자유로운 대화는 AI와 대화 메뉴를 이용하세요. 스푼에서도 !채팅 서울 날씨처럼 사용할 수 있어요.</p><form id="talk-form"><label class="field">궁금한 이야기<input name="question" maxlength="200" required placeholder="서울 날씨 알려줘"></label><button>도우미에게 물어보기</button></form><p id="talk-result" class="community-answer"></p></div><p role="status" aria-live="polite"></p>`;
  // 맛집 안내 접기/펼치기 및 여행 패널 동작을 화면에 연결합니다(각 하위 모듈에서 처리).
  bindDiningGuide(host);bindTravel(host,api);
  // 버튼(#weather-load)은 click, 폼은 submit 이벤트로 fn 을 실행하는 공통 도우미. 실행 중 버튼 잠금, 성공/실패 문구 표시를 한곳에서 처리합니다.
  function bind(id,fn){host.querySelector(id).addEventListener(id==='#weather-load'?'click':'submit',async e=>{e.preventDefault();const button=e.currentTarget.matches('button')?e.currentTarget:e.currentTarget.querySelector('button');button.disabled=true;status('잠시만 기다려주세요…');try{await fn(e.currentTarget);status('조회했어요 ♡');}catch(err){status(err.message);}finally{button.disabled=false;}});}
  bind('#weather-load',async()=>{await loadDistrictWeather(host,api);});
  // 맛집·카페 검색: 서버(/api/lifestyle, kind=places)가 돌려준 결과를 카드 목록으로 그립니다. 일부 검색 실패(partial)·안내(note)·검색 결과 없음 상태를 각각 문구로 알립니다. 모든 서버 문자열은 esc() 처리.
  bind('#places-form',async form=>{const data=await api('/api/lifestyle',{kind:'places',region:form.elements.region.value,kindPlace:form.elements.placeKind.value,meal:form.elements.meal.value,foodType:form.elements.foodType.value,extended:form.elements.extended.checked});host.querySelector('#places-result').innerHTML=`<p><strong>${esc(data.query)}</strong> · ${data.items.length}곳${data.center?` · 기준 ${esc(data.center.label)}${data.nearby?' (가까운 순, 근처 지역 포함)':''}`:''}</p>${data.note?'<p class="small">'+esc(data.note)+'</p>':''}${data.partial?'<p class="small">일부 검색에 실패해 확인된 결과만 표시합니다.</p>':''}${data.message?'<p>'+esc(data.message)+'</p>':''}<div class="places-grid">${data.items.slice(0,PLACE_PAGE).map(placeCard).join('')}</div>${data.items.length>PLACE_PAGE?`<div class="actions"><button type="button" id="places-more">더 보기 (${data.items.length-PLACE_PAGE}곳 남음)</button></div>`:''}${data.configured&&!data.items.length?'<p>검색 결과가 없습니다. 지역을 더 자세히 입력해주세요.</p>':''}<a href="${esc(data.searchUrl)}" target="_blank" rel="noopener noreferrer">네이버 지도 검색 열기 ↗</a>`;
  // 결과가 많으면 30곳씩 이어서 보여 줍니다.
  let shown=PLACE_PAGE;const more=host.querySelector('#places-more');
  if(more)more.onclick=()=>{host.querySelector('#places-result .places-grid').insertAdjacentHTML('beforeend',data.items.slice(shown,shown+PLACE_PAGE).map(placeCard).join(''));shown+=PLACE_PAGE;const left=data.items.length-shown;if(left>0)more.textContent=`더 보기 (${left}곳 남음)`;else more.remove();};
  });
  // 대화 도우미: 입력 문장을 /api/lifestyle(kind=talk)로 보내 답변 텍스트를 표시합니다(textContent 로 안전하게).
  bind('#talk-form',async form=>{const data=await api('/api/lifestyle',{kind:'talk',text:form.elements.question.value});host.querySelector('#talk-result').textContent=data.text;});
 }
 // 정리 함수: 다른 화면으로 이동할 때 호출해 채팅 새로고침을 멈춥니다.
 return ()=>{closed=true;clearTimeout(timer);};
}
// 손님용 공개 채팅 페이지(/chat/<토큰>)로 직접 열렸을 때만 자동 실행: 주소 마지막 조각을 공개 토큰으로 사용합니다.
if(location.pathname.startsWith('/chat/')){
 const host=document.querySelector('#community-panel');if(host)mountCommunity(host,{page:'chat',publicToken:location.pathname.split('/').at(-1)});
}
