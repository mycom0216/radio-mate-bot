// public/bot-profile-ui.mjs — 설정 화면의 '봇 프로필'·'내 봇 계정' 카드 HTML 조각
// app.js 의 settings 화면이 import 해서 사용합니다. 서버와 직접 통신하지 않고, 폼 제출은 app.js(bindForms)가 처리합니다.
// 사진은 브라우저에서 256x256 으로 줄여 data URL 로 서버에 보냅니다(profilePhoto).
// 스푼 프로필(이름·사진) 반영 상태를 사람이 읽을 문장으로 바꿉니다. sync.state: pending/applying/succeeded/failed/uncertain.
// sync.enabled 가 꺼져 있으면(스푼 연동 확장 없음) 이름이 이 방송에서만 쓰인다는 안내만 보여 줍니다. 알 수 없는 state 는 '요청 가능' 문구로 대체하고, 운영 PC(확장 프로그램) 연결 여부를 뒤에 덧붙입니다.
export function profileSyncText(sync={}){
 const labels={pending:'스푼 반영 대기',applying:'스푼에 저장 중',succeeded:'스푼 이름·사진 반영 확인',failed:'스푼 반영 실패 · 운영 PC의 확장 기능을 확인하세요',uncertain:'저장 결과 확인 필요 · 스푼 프로필과 운영 PC를 확인하세요'};
 if(!sync.enabled)return '이름은 이 방송에만 적용돼요.';
 return (labels[sync.state]||'스푼 반영 요청 가능')+' · '+(sync.online?'운영 PC 연결됨':'운영 PC 연결 확인 필요');
}
// '내 방송의 봇 프로필' 카드 HTML(봇 이름·사진 입력 폼). 제출은 app.js 의 bindForms 가 /api/settings 로 보냅니다. esc 는 app.js 의 이스케이프 함수를 받습니다.
// [주의] 반환값은 innerHTML 용 문자열입니다. 서버/사용자 값(chatName, botAvatar 등)은 반드시 esc() 를 거쳐 넣고, 요소 id/name(bot-profile-form, name, photo, removePhoto, data-setting=botNameTag)은 app.js 폼 처리 코드와 맞춰져 있으니 함부로 바꾸지 마세요.
export function botProfilePanel(room,esc){
  return `<section class="card"><h2>내 방송의 봇 프로필</h2><p class="small">봇 이름은 <b>내 방송에만</b> 적용돼요(지금: <b>${esc(room.settings.chatName)}</b>). 다른 방송에는 영향이 없어요. 스푼에 보이는 닉네임(봇 계정)은 모든 방송이 함께 써서 그대로이고, 이름을 바꾸면 <b>내 방송 채팅 앞에 [이름]이 자동으로 붙어서</b> 바로 보여요. 청취자는 이 이름이나 "봇아"로 봇을 불러요.</p><p id="profile-sync-status" class="small" role="status" aria-live="polite">${esc(profileSyncText(room.profileSync))}</p><p class="small"><a href="/extensions/profile-bridge.zip" download>운영자용 실제 스푼 연결 확장 다운로드</a></p><form id="bot-profile-form"><img id="bot-profile-preview" class="bot-profile-photo" src="${esc(room.botAvatar||'/radio-bloom-mini.webp')}" alt="봇 프로필 미리보기" width="96" height="96"><label class="field">봇 이름 (공백 없이 2~12자)<input name="name" required minlength="2" maxlength="12" value="${esc(room.settings.chatName)}"></label><label class="field">프로필 사진 선택<input name="photo" type="file" accept="image/png,image/jpeg,image/webp"></label><p class="small">PNG·JPEG·WebP, 최대 5MB. 가운데를 정사각형으로 잘라 256px PNG로 저장합니다.</p><label class="switch"><input name="removePhoto" type="checkbox">기본 사진으로 되돌리기</label><label class="switch"><input type="checkbox" data-setting="botNameTag" ${room.settings.botNameTag?'checked':''}>방송 채팅 앞에 봇 이름 붙이기 (예: [${esc(room.settings.chatName)}] 안녕하세요)</label><p class="small">DJ는 채팅에서 <b>!봇이름 새이름</b>으로도 바꿀 수 있고, 이름표는 <b>!봇이름 표시 on/off</b>로 켜고 꺼요. 사진은 관리 화면·테스트 화면의 봇 사진으로 쓰여요.</p><button class="primary">봇 프로필·운영 설정 저장</button></form></section>`;
}

// 선택한 사진(PNG·JPEG·WebP, 5MB 이하)을 가운데 정사각형으로 잘라 256x256 PNG data URL 로 줄입니다. 너무 크면 오류를 던집니다.
// 브라우저 전용(createImageBitmap/canvas). 5MB·형식 검사 -> 가운데 정사각형 자르기 -> 256x256 PNG 로 변환 -> data URL 길이 검사. bitmap 은 finally 에서 close 해 메모리를 돌려줍니다.
export async function profilePhoto(file){
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>5*1024*1024)throw Error('5MB 이하의 PNG·JPEG·WebP 사진을 선택해주세요.');
  const bitmap=await createImageBitmap(file);
  try{
    const canvas=document.createElement('canvas');canvas.width=canvas.height=256;
    const size=Math.min(bitmap.width,bitmap.height);
    canvas.getContext('2d').drawImage(bitmap,(bitmap.width-size)/2,(bitmap.height-size)/2,size,size,0,0,256,256);
    // data URL 문자열 길이 상한(436,930자). 서버가 받는 크기 제한과 맞춘 값으로 보이므로 서버 쪽 제한을 바꿀 때 함께 확인하세요. 복잡한 사진일수록 PNG 가 커져 여기서 거절될 수 있습니다.
    const value=canvas.toDataURL('image/png');
    if(value.length>436930)throw Error('사진 용량이 큽니다. 더 단순한 사진을 선택해주세요.');
    return value;
  }finally{bitmap.close();}
}

// 내 봇 계정 (DJ별 봇): 스푼에 보이는 봇 닉네임·사진을 내 방송만 다르게 쓰고 싶을 때
// origin 은 OAuth 콜백 주소(origin/oauth/callback)를 안내하는 데 쓰입니다. 개발자 사이트에 등록할 주소와 정확히 같아야 합니다. Client Secret 은 입력만 받고 화면에 다시 표시하지 않습니다(type=password, 서버에 암호화 보관).
export function botAccountPanel(room,esc,origin){
  const app=room.botApp||{},callback=`${origin}/oauth/callback`;
  // 연결 상태 문구 3가지: 내 봇 계정 연결됨(active) / 앱 정보만 저장됨(saved, 연결 버튼을 눌러야 적용) / 공용 봇 사용 중.
  const state=app.active?`✅ 내 봇 계정으로 연결됨 (앱 ${esc(app.hint)}) · 스푼에 보이는 봇 닉네임·사진은 내 봇 계정 것이에요.`:app.saved?`앱 정보 저장됨 (${esc(app.hint)}) · 아래 <b>내 봇 계정으로 연결</b>을 눌러야 적용돼요.`:'지금은 공용 봇 계정(모든 방송이 함께 쓰는 봇)으로 연결돼 있어요.';
  return `<section class="card"><h2>내 봇 계정 (선택)</h2><p class="small">스푼 채팅에 보이는 봇 닉네임·사진까지 <b>내 방송만 다르게</b> 하고 싶을 때 써요. 봇으로 쓸 스푼 계정을 하나 더 만들어 연결하면, 내 방송의 봇 채팅은 그 계정 이름·사진으로 보여요. 다른 방송에는 영향이 없어요.</p>
<p id="bot-app-status" class="small" role="status">${state}</p>
<ol class="small"><li>스푼에서 봇으로 쓸 <b>새 계정</b>을 만들고, 원하는 닉네임·프로필 사진을 정해요.</li><li>그 봇 계정으로 <a href="https://developers.spooncast.net/" target="_blank" rel="noopener">스푼 개발자 사이트</a>에 로그인해 앱을 등록해요. 리디렉션(Callback) 주소에는 <code>${esc(callback)}</code> 를 넣어요.</li><li>앱의 Client ID와 Client Secret을 아래에 저장해요. (Secret은 서버에 암호화해 보관하고 화면에는 다시 보여 주지 않아요)</li><li><b>내 봇 계정으로 연결</b>을 누르고, 스푼 로그인 창에서는 <b>방송하는 내 계정(본계정)</b>으로 로그인해요. 봇 계정으로 로그인하면 안 돼요.</li></ol>
<form id="bot-app-form"><label class="field">Client ID<input name="clientId" autocomplete="off" maxlength="100" placeholder="${esc(app.hint||'')}"></label><label class="field">Client Secret<input name="clientSecret" type="password" autocomplete="new-password" maxlength="200"></label><button class="primary">앱 정보 저장</button></form>
<p>${app.saved?`<a class="button primary" href="/oauth/start?bot=own">내 봇 계정으로 연결</a> `:''}${app.saved||app.active?'<button type="button" class="button" data-action="bot-app-remove">공용 봇으로 되돌리기</button>':''}</p>
<p class="small">봇 닉네임·사진을 바꾸려면 스푼 앱에서 봇 계정으로 로그인해 프로필을 바꾸면 돼요. 앱 정보를 바꾸거나 공용 봇으로 되돌리면 지금 연결이 끊기니, 다시 연결해 주세요.</p></section>`;
}
