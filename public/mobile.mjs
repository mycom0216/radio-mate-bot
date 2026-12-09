// public/mobile.mjs — 모바일 연결 페이지(mobile.html) 스크립트
// PC 에서 로그인한 DJ 가 일회용 코드를 발급(/api/mobile/issue)하고, 휴대폰에서 코드를 입력해 같은 방송에 연결(/api/mobile/preview 로 미리 확인 -> /api/mobile/exchange 로 교환)하는 흐름을 처리합니다.
// 기타 API: /api/session, /api/room. 연결: request-json.mjs, invite-tools.mjs(copyCallUrl)
import {requestJSON} from './request-json.mjs';
import {copyCallUrl} from './invite-tools.mjs';
// [준비] session: 현재 로그인 상태, confirmedCode: 사용자가 확인한 일회용 코드.
const $=selector=>document.querySelector(selector),status=$('#mobile-status');let session,confirmedCode='';
const request=(path,data)=>requestJSON(path,data,{csrf:session?.csrf||''});
// 시작: /api/session 으로 로그인 여부 확인 -> 로그인돼 있으면 /api/room 으로 방 이름을 보여 주고(코드 발급 영역 표시), 아니면 '코드를 입력하세요' 안내를 보여 줍니다.
try{session=await request('/api/session');if(session.loggedIn&&!session.testing){const room=await request('/api/room');$('#mobile-session').textContent='현재 연결'+': '+room.name;$('#mobile-owner').textContent='코드를 발급할 DJ: '+room.name;$('#mobile-source').hidden=false;}else $('#mobile-session').textContent='이 기기에 DJ 로그인이 없습니다. PC에서 발급한 모바일 로그인 코드를 아래에 입력하세요.';}catch(error){status.textContent=error.message;}
// [PC 쪽] 모바일 로그인 코드 발급: /api/mobile/issue 로 일회용 코드와 만료 시각을 받아 보여 줍니다.
$('#mobile-issue').onclick=async event=>{const button=event.currentTarget;button.disabled=true;try{const result=await request('/api/mobile/issue',{});$('#mobile-issued-code').value=result.code;$('#mobile-issued-code').hidden=false;$('#mobile-copy').hidden=false;$('#mobile-issued').textContent=result.dj+' · '+new Date(result.expiresAt).toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit'})+'까지 유효 · 휴대폰 브라우저에서 '+location.origin+'/mobile 을 열고 입력하세요.';}catch(error){status.textContent=error.message;}finally{button.disabled=false;}};
$('#mobile-copy').onclick=async()=>{status.textContent=await copyCallUrl($('#mobile-issued-code').value,$('#mobile-issued-code'))?'모바일 로그인 코드를 복사했습니다.':'코드를 길게 눌러 복사하세요.';};
$('#mobile-code').addEventListener('input',()=>{confirmedCode='';$('#mobile-confirm').hidden=true;});
// [휴대폰 쪽 1단계] 입력한 코드로 /api/mobile/preview 를 호출해 어느 DJ 계정에 연결되는지 미리 보여 주고, 본인 계정인지 확인하게 합니다.
$('#mobile-form').onsubmit=async event=>{event.preventDefault();const button=event.currentTarget.querySelector('button');button.disabled=true;$('#mobile-confirm').hidden=true;confirmedCode='';status.textContent='연결할 DJ를 확인하고 있습니다…';try{const code=$('#mobile-code').value,result=await request('/api/mobile/preview',{code});confirmedCode=code;$('#mobile-target').textContent=result.dj+' 계정으로 이 기기의 방송 관리 화면에 로그인합니다. 본인의 DJ 계정인지 확인하세요.';$('#mobile-confirm').hidden=false;status.textContent='DJ를 확인한 뒤 아래 연결 버튼을 누르세요.';}catch(error){status.textContent=error.message;}finally{button.disabled=false;}};
// [휴대폰 쪽 2단계] 확인한 코드를 /api/mobile/exchange 로 보내 로그인 쿠키를 받고, 세션 확인 뒤 /invite 로 이동합니다.
$('#mobile-connect').onclick=async event=>{if(!confirmedCode)return;const button=event.currentTarget;button.disabled=true;try{await request('/api/mobile/exchange',{code:confirmedCode});const result=await request('/api/session');if(!result.loggedIn)throw Error('이 브라우저에 로그인을 저장하지 못했습니다. 쿠키 설정을 확인하고 PC에서 새 모바일 코드를 발급해주세요.');location.replace('/invite');}catch(error){status.textContent=error.message;button.disabled=false;}};
