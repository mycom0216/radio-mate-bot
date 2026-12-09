// 스푼 봇 계정의 공개 프로필(로그인 없이 읽을 수 있는 닉네임·사진)을 읽어, 기본 이름 그대로인 방송의 봇 이름을 맞춥니다.
// 봇 이름은 방송마다 따로이며, 스푼 닉네임 자체는 바꾸지 않습니다.
import {parseBotName} from './bot-tag.mjs';

// 스푼 사용자 공개 조회 API 기본 주소. 테스트에서는 base로 바꿔 끼웁니다.
export const SPOON_USER_API='https://kr-api.spooncast.net/users/';

// 봇 계정 ID로 공개 프로필을 읽어 {name, photo}를 돌려줍니다. 10초 타임아웃, 응답의 id가 요청과 다르면 형식 변경으로 보고 실패시킵니다. 사진 URL은 spooncast.net 도메인 HTTPS만 인정합니다. fetchImpl은 테스트용 주입 지점.
export async function fetchSpoonBot(botId,{base=SPOON_USER_API,fetchImpl=fetch}={}){
  const res=await fetchImpl(String(base||SPOON_USER_API).replace(/\/?$/,'/')+encodeURIComponent(botId)+'/',{headers:{Accept:'application/json'},signal:AbortSignal.timeout(10000)});
  if(!res.ok)throw Error('스푼 봇 프로필을 불러오지 못했습니다.');
  const user=(await res.json())?.results?.[0];
  if(!user||String(user.id)!==String(botId))throw Error('스푼 봇 프로필 형식이 바뀌었습니다.');
  return {name:String(user.nickname||'').trim(),photo:/^https:\/\/[a-z0-9-]+\.spooncast\.net\//.test(user.profile_url||'')?user.profile_url:''};
}

// 봇 이름 규칙(공백 없이 2~12자)에 맞으면 그 이름, 아니면 null
// 봇 이름 규칙에 맞으면 이름, 아니면 null(예외를 삼켜서 값으로 돌려줌).
export function usableBotName(name){try{return parseBotName(name);}catch{return null;}}

// 기본 이름(메이트) 그대로인 방송만 한 번 스푼 닉네임으로 맞춥니다. DJ가 정한 이름은 그대로 둡니다. 바뀐 방송 수를 돌려줍니다.
// 아직 DJ가 이름을 바꾸지 않은 방의 기본 봇 이름.
export const DEFAULT_BOT_NAME='메이트';
// 모든 방을 훑어, 기본 이름 그대로인 방만 스푼 닉네임으로 맞춥니다. chatNameSpoonApplied 표시로 방마다 딱 한 번만 적용(DJ가 나중에 정한 이름을 다시 덮지 않음). 바뀐 방 수를 반환.
export function adoptSpoonName(store,name){
  const value=usableBotName(name);if(!value)return 0;
  let changed=0;
  for(const id of store.ids()){
    if(store.load(id)?.settings?.chatNameSpoonApplied)continue;
    store.transaction(id,room=>{
      if(room.settings.chatName===DEFAULT_BOT_NAME){room.settings.chatName=value;room.settings.botNameTag=false;changed++;}
      room.settings.chatNameSpoonApplied=true;room.settingsRevision=(room.settingsRevision||0)+1;
    });
  }
  return changed;
}
