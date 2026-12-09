// DJ마다 봇 이름 달기: 스푼 봇 계정은 모든 방송이 함께 쓰므로 실제 닉네임·사진은 DJ마다 다르게 할 수 없습니다.
// 대신 DJ가 켜면 이 방송에서 봇이 보내는 채팅 앞에 DJ가 정한 봇 이름을 붙여 줍니다. 예: [별이봇] 안녕하세요
// 봇 이름 허용 규칙: 공백·@·!·따옴표·꺾쇠·대괄호를 뺀 2~12자.
export const BOT_NAME_RE=/^[^\s@!"'`<>\[\]]{2,12}$/u;
// 스푼 채팅 한 번에 보낼 수 있는 최대 글자 수.
export const MAX_CHAT=200;

// 설정(botNameTag)이 켜져 있으면 메시지 앞에 "[이름] "을 붙입니다. 이미 붙어 있으면 중복해서 붙이지 않습니다(재전송·재시도 때 [이름] [이름] 방지).
export function taggedMessage(settings,message){
  const text=String(message||'');
  // 관리 화면에서 저장한 이름에 [ ] 가 있으면 빼고 붙입니다.
  const name=String(settings?.chatName||'').replace(/[\[\]]/gu,'');
  if(!text||!settings?.botNameTag||name.length<2)return text;
  const tag=`[${name}] `;
  return text.startsWith(tag)?text:tag+text;
}

// 채팅 명령으로 봇 이름을 바꿀 때 쓰는 검사 (관리 화면과 같은 규칙: 공백 없이 2~12자)
// 입력을 다듬고(앞뒤 대괄호 제거) 규칙에 맞는지 검사해 이름을 돌려줍니다. 틀리면 사용 예가 담긴 Error.
export function parseBotName(arg){
  const name=String(arg||'').trim().replace(/^\[|\]$/gu,'');
  if(!BOT_NAME_RE.test(name))throw Error('봇 이름은 공백 없이 2~12자로 정해 주세요. (@ ! [ ] 따옴표 제외) 예: !봇이름 별이봇');
  return name;
}
