// Runs only after the listener invokes activeTab. No cookies, chat history, API or send action.
//
// [이 파일은 무엇인가요?]
// 브라우저 확장(Chrome extension)의 "콘텐츠 스크립트"입니다. 콘텐츠 스크립트란 확장이 웹페이지(여기서는 스푼캐스트 방송 페이지) 안에
// 직접 끼워 넣어 실행하는 코드로, 그 페이지의 DOM(화면 요소)을 읽고 바꿀 수 있습니다.
// 확장의 다른 부분(팝업·서비스 워커)이 chrome.runtime 메시지를 보내면, 이 스크립트가 받아서
//   - pick   : 사용자가 채팅 입력창을 직접 클릭해 고르게 하고,
//   - status : 입력창이 선택돼 있는지 알려 주고,
//   - insert : 음성 인식된 문장을 선택된 입력창에 "적어 넣기만" 합니다.
// "전송"은 하지 않습니다. 사용자가 직접 엔터/전송 버튼을 눌러야 합니다.
// 실행 시점: 청취자가 확장 버튼을 눌러 activeTab 권한이 부여된 뒤, 확장이 이 파일을 페이지에 주입(inject)할 때 한 번 실행됩니다.
// 전체가 (()=>{ ... })() 형태의 즉시 실행 함수(IIFE)라서, 안의 변수가 페이지의 전역 변수와 섞이지 않습니다.
(()=>{
 // 같은 페이지에 이 스크립트가 두 번 주입돼도 리스너가 중복 등록되지 않도록, 전역 표식이 있으면 바로 종료합니다.
 if(globalThis.__radioMateListenerBridge)return;globalThis.__radioMateListenerBridge=true;
 // selected: 사용자가 고른 입력창 {el:DOM요소, url:고른 당시 주소} / picking: 지금 "입력창 고르기" 모드인지 / timer: 고르기 자동 종료 타이머 id.
 // seen: 이미 처리한 requestId -> 문장 기록(같은 요청이 재전송돼도 중복 입력하지 않기 위한 장부).
 let selected=null,picking=false,timer=null;const seen=new Map();
 // 주소가 "https://(www.)spooncast.net/kr/live/<방송id>" 형태의 방송 페이지인지 검사합니다(포트 번호 없음, 끝 슬래시는 허용).
 // new URL()이 잘못된 주소에서 예외를 던지므로 try/catch로 감싸 false를 돌려줍니다.
 const validRoom=url=>{try{const u=new URL(url);return u.protocol==='https:'&&['www.spooncast.net','spooncast.net'].includes(u.hostname)&&!u.port&&/^\/kr\/live\/[^/]+\/?$/.test(u.pathname);}catch{return false;}};
 // 글자를 적어 넣을 수 있는 입력창인지 판정: textarea / type=text 인 input / contenteditable 요소이면서,
 // 비활성(disabled)·읽기 전용(readOnly)·aria-disabled 가 아니고, 화면에 실제 너비가 있어야(숨겨져 있지 않아야) 합니다.
 function editable(el){return el instanceof HTMLElement&&(el instanceof HTMLTextAreaElement||el instanceof HTMLInputElement&&el.type==='text'||el.isContentEditable)&&!el.disabled&&!el.readOnly&&el.getAttribute('aria-disabled')!=='true'&&el.getBoundingClientRect().width>0;}
 // 입력창의 현재 글자: contenteditable은 textContent, 일반 입력창은 value에 들어 있습니다.
 const value=el=>el.isContentEditable?el.textContent:el.value;
 // "입력창 고르기" 모드를 끝냅니다: 모드 표시 끄기, 자동 종료 타이머 해제, 이벤트 리스너 제거, 안내 상자 삭제.
 function endPick(){picking=false;clearTimeout(timer);document.removeEventListener('click',pick,true);document.removeEventListener('keydown',cancel,true);document.getElementById('radio-mate-pick-note')?.remove();}
 // Esc 키를 누르면 고르기를 취소합니다.
 function cancel(e){if(e.key==='Escape')endPick();}
 // 고르기 모드에서의 클릭 처리. addEventListener 세 번째 인자 true = 캡처 단계라서, 페이지 자체의 클릭 처리보다 먼저 가로챕니다.
 function pick(e){
  // 클릭한 곳에서 가장 가까운 입력창 후보를 찾고, 입력 가능한 창이 아니면 아무것도 하지 않습니다(계속 고르기 모드 유지).
  const el=e.target.closest('textarea,input,[contenteditable="true"],[contenteditable="plaintext-only"]');if(!editable(el))return;
  // 이 클릭이 페이지의 다른 동작(전송 등)으로 번지지 않게 막고, 입력창과 "그때의 주소"를 기억한 뒤 고르기를 끝내고 입력창에 포커스를 줍니다.
  e.preventDefault();e.stopImmediatePropagation();selected={el,url:location.href};endPick();el.focus();
 }
 // 고르기 모드 시작: 화면 위쪽에 안내 상자를 띄우고, 클릭/Esc 리스너를 달고, 30초(30000ms) 뒤 자동 종료 타이머를 겁니다.
 function beginPick(){
  // 먼저 이전 상태를 정리해 안내 상자·리스너가 겹치지 않게 합니다.
  endPick();picking=true;const note=document.createElement('div');note.id='radio-mate-pick-note';note.textContent='♡ Radio Mate: 청취자 채팅 입력창을 한 번 눌러 주세요 · Esc 취소';
  // 안내 상자 모양: position:fixed 로 화면에 고정, zIndex 2147483647(최댓값)로 항상 맨 위, pointerEvents:none 으로 클릭을 방해하지 않음.
  Object.assign(note.style,{position:'fixed',top:'12px',left:'50%',transform:'translateX(-50%)',zIndex:'2147483647',background:'#fff4fa',color:'#803859',border:'2px solid #bc739b',borderRadius:'18px',padding:'16px',font:'14px sans-serif',maxWidth:'90vw',pointerEvents:'none'});
  document.documentElement.append(note);document.addEventListener('click',pick,true);document.addEventListener('keydown',cancel,true);timer=setTimeout(endPick,30000);
 }
 // 확장의 다른 부분이 보내는 메시지를 받는 곳(메시지 브릿지의 수신부).
 // 보안: 같은 확장(자기 id)이 보낸 것이고 namespace 가 'radio-mate-listener' 인 메시지만 처리하고 나머지는 무시합니다.
 // reply(...)로 응답하며, 동기적으로 reply 를 부르므로 true 를 반환할 필요가 없습니다.
 chrome.runtime.onMessage.addListener((message,sender,reply)=>{
  if(sender.id!==chrome.runtime.id||message?.namespace!=='radio-mate-listener')return;
  try{
   // 방송 주소가 스푼 방송 페이지가 아니거나, 메시지가 겨냥한 주소(room)와 현재 주소가 다르면(방송이 바뀜) 거부합니다.
   if(!validRoom(location.href)||message.room!==location.href)throw Error('방송 주소가 바뀌었습니다. 해당 방송에서 확장 버튼을 다시 눌러 주세요.');
   if(message.action==='pick'){beginPick();reply({ok:true});return;}
   if(message.action==='status'){
    // 선택된 입력창이 없거나 낡았으면(주소 변경·DOM에서 제거됨), 채팅 입력창(placeholder "대화를 입력하세요.")이 화면에 정확히 하나일 때만 자동으로 선택합니다.
    if(!selected||selected.url!==location.href||!selected.el.isConnected){const candidates=[...document.querySelectorAll('textarea[placeholder="대화를 입력하세요."]')].filter(editable);if(candidates.length===1)selected={el:candidates[0],url:location.href};}
    // 선택 상태(입력창이 아직 유효한지)와 고르기 모드 여부를 알려 줍니다.
    reply({ok:true,selected:!!selected&&selected.url===location.href&&selected.el.isConnected&&editable(selected.el),picking});return;
   }
   // 여기부터는 'insert'(문장 입력) 처리. 알 수 없는 action 은 조용히 무시합니다.
   if(message.action!=='insert')return;
   // requestId: 같은 문장이 두 번 들어가지 않게 하는 요청 번호. 문자열이고 100자 이하여야 합니다.
   if(typeof message.requestId!=='string'||message.requestId.length>100)throw Error('입력 요청을 확인하세요.');
   // 이미 처리한 요청 번호: 문장이 같으면 "중복"으로 성공 응답만 하고 다시 입력하지 않으며, 문장이 다르면 오류로 거부합니다.
   if(seen.has(message.requestId)){const prior=seen.get(message.requestId);if(prior.text!==message.text)throw Error('같은 요청 번호의 문장이 달라졌습니다. 다시 인식해 주세요.');reply({ok:true,duplicate:true});return;}
   // 선택된 입력창이 없거나, 주소가 바뀌었거나, 화면에서 사라졌거나, 더는 입력 불가(로그인·채팅 제한 등)이면 다시 고르게 안내합니다.
   if(!selected||selected.url!==location.href||!selected.el.isConnected||!editable(selected.el))throw Error('채팅 입력창을 다시 선택해 주세요. 로그인 또는 채팅 제한 상태도 확인해 주세요.');
   const el=selected.el,text=String(message.text||'').trim();if(!text)throw Error('입력할 문장이 없습니다.');
   // 새 글 = 기존 글 + (기존 글이 공백으로 끝나지 않으면 공백 하나) + 인식 문장. 최대 글자 수는 입력창 maxLength 와 200 중 작은 값(maxLength 가 없으면 200)입니다.
   const current=value(el),max=el.maxLength>0?Math.min(el.maxLength,200):200,next=current?`${current}${/\s$/.test(current)?'':' '}${text}`:text;
   if(next.length>max)throw Error(`채팅 ${max}자 한도를 넘었습니다. 기존 글을 줄인 뒤 다시 입력해 주세요.`);
   el.focus();
   // contenteditable 은 자식 요소가 있는(복잡한) 편집기면 안전하게 못 넣으므로 거부하고, 단순하면 textContent 로 바꿉니다.
   // 일반 입력창은 value 를 프로토타입의 원래 setter 로 직접 설정합니다: React 같은 프레임워크는 el.value= 로 바꾼 값을 못 알아챌 수 있어서입니다.
   if(el.isContentEditable){if(el.children.length)throw Error('복잡한 편집기는 자동 입력을 지원하지 않습니다. 문장을 복사해 붙여넣어 주세요.');el.textContent=next;}
   else{const proto=el instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(el,next);}
   // 사용자가 직접 타이핑한 것처럼 input/change 이벤트를 발생시켜 페이지가 변경을 인식하게 합니다.
   el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:text}));el.dispatchEvent(new Event('change',{bubbles:true}));
   // 페이지가 값을 되돌렸다면(입력 거부) 실패로 처리합니다.
   if(value(el)!==next)throw Error('입력창이 변경을 허용하지 않았습니다. 인식 문장을 복사해 직접 붙여넣어 주세요.');
   // 처리한 요청을 장부에 기록하고, 100건을 넘으면 가장 오래된 것부터 지웁니다(Map 은 넣은 순서를 유지). inserted 는 넣은 글자 수입니다.
   seen.set(message.requestId,{text:message.text});if(seen.size>100)seen.delete(seen.keys().next().value);
   reply({ok:true,inserted:text.length});
  // 위의 모든 throw 는 여기서 잡혀 {ok:false,error:메시지} 로 응답됩니다(팝업에 그대로 표시).
  }catch(error){reply({ok:false,error:error.message});}
 });
})();
