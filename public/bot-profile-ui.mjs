export function botProfilePanel(room,esc){
  return `<section class="card"><h2>내 방송의 봇 프로필</h2><p class="small">이 DJ 계정의 라디오메이트 화면에 적용됩니다. 이름은 봇을 부르는 말에도 사용됩니다. 스푼 앱 채팅의 실제 봇 계정 이름·사진은 변경되지 않습니다.</p><form id="bot-profile-form"><img id="bot-profile-preview" class="bot-profile-photo" src="${esc(room.botAvatar||'/radio-bloom-mini.webp')}" alt="봇 프로필 미리보기" width="96" height="96"><label class="field">봇 이름 (공백 없이 2~12자)<input name="name" required minlength="2" maxlength="12" value="${esc(room.settings.chatName)}"></label><label class="field">프로필 사진 선택<input name="photo" type="file" accept="image/png,image/jpeg,image/webp"></label><p class="small">PNG·JPEG·WebP, 최대 5MB. 가운데를 정사각형으로 잘라 256px PNG로 저장합니다.</p><label class="switch"><input name="removePhoto" type="checkbox">기본 사진으로 되돌리기</label><button class="primary">봇 프로필·운영 설정 저장</button></form></section>`;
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
