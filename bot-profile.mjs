// Profiles belong to the authenticated DJ's room; never to the shared Spoon account.
export function validateBotProfile(input){
  const name=typeof input?.name==='string'?input.name.trim():'';
  if(!/^[^\s@!"'`<>]{2,12}$/u.test(name))throw Error('봇 이름은 공백 없이 2~12자로 입력하세요.');
  const avatar=input.avatar;
  if(typeof avatar!=='string'||avatar.length>450000)throw Error('프로필 사진은 320KB 이하로 올려주세요.');
  if(avatar){
    if(!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(avatar))throw Error('PNG 프로필 사진만 저장할 수 있습니다.');
    const bytes=Buffer.from(avatar.slice(22),'base64');
    if(bytes.length<45||bytes.length>327680||!bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))||bytes.readUInt32BE(8)!==13||bytes.toString('ascii',12,16)!=='IHDR'||!bytes.subarray(-12).equals(Buffer.from('0000000049454e44ae426082','hex')))throw Error('올바른 PNG 사진이 아닙니다.');
    const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20);
    if(!width||!height||width>512||height>512)throw Error('프로필 사진은 가로·세로 512px 이하여야 합니다.');
  }
  return {name,avatar};
}
