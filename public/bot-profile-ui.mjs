export function profileSyncText(sync={}){
 const labels={pending:'스푼 반영 대기',applying:'스푼에 저장 중',succeeded:'스푼 이름·사진 반영 확인',failed:'스푼 반영 실패 · 운영 PC의 확장 기능을 확인하세요',uncertain:'저장 결과 확인 필요 · 스푼 프로필과 운영 PC를 확인하세요'};
 if(!sync.enabled)return '스푼에 보이는 봇 닉네임·사진은 그대로예요 · 내 이름은 채팅 앞 [이름]으로 보여요.';
 return (labels[sync.state]||'스푼 반영 요청 가능')+' · '+(sync.online?'운영 PC 연결됨':'운영 PC 연결 확인 필요');
}
export function botProfilePanel(room,esc){
  return `<section class="card"><h2>내 방송의 봇 프로필</h2><p class="small"><b>스푼에 보이는 봇 닉네임·사진(예: 라봇이)</b>은 모든 DJ가 함께 쓰는 봇 계정이라 DJ가 바꿀 수 없어요. 여기서 정하는 이름(지금: <b>${esc(room.settings.chatName)}</b>)은 <b>내 방송에서 봇을 부르는 이름</b>이에요. 이름을 바꾸고 저장하면 내 방송 채팅 앞에 <b>[이름]</b>이 자동으로 붙어서 바로 보여요.</p><p id="profile-sync-status" class="small" role="status" aria-live="polite">${esc(profileSyncText(room.profileSync))}</p><p class="small"><a href="/extensions/profile-bridge.zip" download>운영자용 실제 스푼 연결 확장 다운로드</a></p><form id="bot-profile-form"><img id="bot-profile-preview" class="bot-profile-photo" src="${esc(room.botAvatar||'/radio-bloom-mini.webp')}" alt="봇 프로필 미리보기" width="96" height="96"><label class="field">봇 이름 (공백 없이 2~12자)<input name="name" required minlength="2" maxlength="12" value="${esc(room.settings.chatName)}"></label><label class="field">프로필 사진 선택<input name="photo" type="file" accept="image/png,image/jpeg,image/webp"></label><p class="small">PNG·JPEG·WebP, 최대 5MB. 가운데를 정사각형으로 잘라 256px PNG로 저장합니다.</p><label class="switch"><input name="removePhoto" type="checkbox">기본 사진으로 되돌리기</label><label class="switch"><input type="checkbox" data-setting="botNameTag" ${room.settings.botNameTag?'checked':''}>방송 채팅 앞에 봇 이름 붙이기 (예: [${esc(room.settings.chatName)}] 안녕하세요)</label><p class="small">채팅에서 <b>!봇이름 새이름</b>으로도 바꿀 수 있고, 이름 표시는 <b>!봇이름 표시 on/off</b>로 켜고 꺼요. 사진은 관리 화면·테스트 화면의 봇 사진으로 쓰여요.</p><label class="switch"><input name="syncSpoon" type="checkbox" ${room.profileSync?.enabled&&room.id!=='demo'&&!room.profileSync?.busy?'checked':'disabled'}>실제 스푼에도 이름·사진 적용 (공유 봇 계정 전체 변경)</label><button class="primary">봇 프로필·운영 설정 저장</button></form></section>`;
}

export async function profilePhoto(file){
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>5*1024*1024)throw Error('5MB 이하의 PNG·JPEG·WebP 사진을 선택해주세요.');
  const bitmap=await createImageBitmap(file);
  try{
    const canvas=document.createElement('canvas');canvas.width=canvas.height=256;
    const size=Math.min(bitmap.width,bitmap.height);
    canvas.getContext('2d').drawImage(bitmap,(bitmap.width-size)/2,(bitmap.height-size)/2,size,size,0,0,256,256);
    const value=canvas.toDataURL('image/png');
    if(value.length>436930)throw Error('사진 용량이 큽니다. 더 단순한 사진을 선택해주세요.');
    return value;
  }finally{bitmap.close();}
}
