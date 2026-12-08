// 봇 이름 통합: 스푼 봇 계정의 닉네임이 곧 모든 방송에서 봇을 부르는 이름입니다.
// 스푼 공개 프로필(로그인 없이 읽을 수 있는 정보)만 읽고, 바꾸는 일은 운영 PC의 프로필 연결 확장이 합니다.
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

// 모든 방송의 봇 이름을 같은 이름으로 맞추고, 바뀐 방송 수를 돌려줍니다.
export function unifyBotName(store,name){
  const value=usableBotName(name);if(!value)return 0;
  let changed=0;
  for(const id of store.ids()){
    if(store.load(id)?.settings?.chatName===value)continue;
    store.transaction(id,room=>{room.settings.chatName=value;room.settingsRevision=(room.settingsRevision||0)+1;});
    changed++;
  }
  return changed;
}
