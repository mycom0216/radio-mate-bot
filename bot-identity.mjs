// 스푼 봇 계정의 공개 프로필(로그인 없이 읽을 수 있는 닉네임·사진)을 읽어, 기본 이름 그대로인 방송의 봇 이름을 맞춥니다.
// 봇 이름은 방송마다 따로이며, 스푼 닉네임 자체는 바꾸지 않습니다.
import {parseBotName} from './bot-tag.mjs';

export const SPOON_USER_API='https://kr-api.spooncast.net/users/';

export async function fetchSpoonBot(botId,{base=SPOON_USER_API,fetchImpl=fetch}={}){
  const res=await fetchImpl(String(base||SPOON_USER_API).replace(/\/?$/,'/')+encodeURIComponent(botId)+'/',{headers:{Accept:'application/json'},signal:AbortSignal.timeout(10000)});
  if(!res.ok)throw Error('스푼 봇 프로필을 불러오지 못했습니다.');
  const user=(await res.json())?.results?.[0];
  if(!user||String(user.id)!==String(botId))throw Error('스푼 봇 프로필 형식이 바뀌었습니다.');
  return {name:String(user.nickname||'').trim(),photo:/^https:\/\/[a-z0-9-]+\.spooncast\.net\//.test(user.profile_url||'')?user.profile_url:''};
}

// 봇 이름 규칙(공백 없이 2~12자)에 맞으면 그 이름, 아니면 null
export function usableBotName(name){try{return parseBotName(name);}catch{return null;}}

// 기본 이름(메이트) 그대로인 방송만 한 번 스푼 닉네임으로 맞춥니다. DJ가 정한 이름은 그대로 둡니다. 바뀐 방송 수를 돌려줍니다.
export const DEFAULT_BOT_NAME='메이트';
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
