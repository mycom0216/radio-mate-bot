// 방송별 인사. JOIN 외에 퇴장 이벤트는 없으므로 정상 목록 두 번으로만 추정한다.
import {createHash} from 'node:crypto';
import {Outbox} from './outbox.mjs';

export function greetingDefaults(){
  return {
    welcomeEnabled:true,
    firstChatEnabled:false,firstChatGreeting:'{name}님, 첫 채팅 반가워요! 오늘도 함께해요 🎙',
    followGreetingEnabled:false,followGreeting:'{name}님, 새 팬이 되어 주셔서 고마워요 ♥',
    farewellEnabled:false,farewellGreeting:'{name}님, 함께해 주셔서 고마워요. 다음에 또 만나요!'
  };
}
export function validateGreetings(s){
  for(const [key,value] of Object.entries(greetingDefaults())){
    if(s[key]===undefined)s[key]=value;
    if(typeof s[key]!==typeof value)throw Error('방송 인사 설정을 확인하세요.');
    if(typeof value==='string'&&(!s[key].trim()||[...s[key]].length>150||/[\u0000-\u001f\u007f]/u.test(s[key]))){
      throw Error('방송 인사말은 한 줄로 1~150자까지 입력하세요.');
    }
  }
}

const display=name=>[...String(name||'청취자').replace(/[\u0000-\u001f\u007f]/g,' ').trim()].slice(0,20).join('')||'청취자';
const format=(r,template,name)=>[...template.replace(/\{(name|dj)\}/g,(_,key)=>key==='name'?name:display(r.name))].slice(0,200).join('');
const active=r=>r.live&&!r.settings.quiet&&!r.settings.botOff;
export const greetingFlags={first:'firstChatEnabled',follow:'followGreetingEnabled',away:'farewellEnabled'};

// 같은 방송의 같은 청취자에게 한 번만 보낸다. DJ와 명령은 제외하고 원문과 닉네임은 중복 키에 넣지 않는다.
export function greetOnce(engine,r,kind,user,now){
  if(!active(r)||!r.settings[greetingFlags[kind]]||!user?.id||String(user.id)===String(r.id))return false;
  const session=r.liveSession?.start??0;
  const stamp=createHash('sha256').update(String(user.id)).digest('hex');
  const key=`presence:${kind}:${session}:${stamp}`;
  if(!engine.store.db.prepare("INSERT OR IGNORE INTO events VALUES(?,?,'{}')").run(r.id,key).changes)return false;
  if(engine.replyQueueFull(r.id))return false;
  const template=kind==='first'?r.settings.firstChatGreeting:r.settings.followGreeting;
  new Outbox(engine.store).enqueue(r.id,key,format(r,template,display(user.nickname)),now);
  return true;
}

export function queueFirstChat(engine,r,e,now){
  if(!e.delivery||e.isDj||!r.settings.firstChatEnabled||!e.user?.id)return false;
  const message=String(e.message||'').trim();
  if(!message||/^[!！]/u.test(message)||r.settings.bannedWords.some(word=>message.includes(word)))return false;
  return greetOnce(engine,r,'first',e.user,now);
}

// 한 분 간격의 정상적인 전체 목록만 인정. 빈 페이지가 연속되지 않으면 오판하지 않는다.
// 첫 관측에서 없으면 보류, 다음에도 없으면 한 번만 안내. 재접속·타임아웃·비정상 목록은 기준을 다시 잡는다.
export function observeDepartures(engine,r,listeners,now){
  if(!active(r)||!r.settings.farewellEnabled||!Array.isArray(listeners)||listeners.length>3000||
    listeners.some(x=>!x||typeof x.id!=='string'||!x.id)){
    delete r.departureWatch;return false;
  }
  const previous=r.departureWatch;
  if(previous&&now>=previous.at&&now-previous.at<30000)return false;
  const current=new Map();
  for(const {id,nickname} of listeners)if(id!==String(r.id))current.set(id,{id,name:display(nickname)});
  const left=[];
  if(previous&&now>previous.at&&now-previous.at<=90000){
    for(const member of previous.members){
      if(current.has(member.id))continue;
      if(member.missing)left.push(member);
      else if(current.size<3000)current.set(member.id,{...member,missing:true});
    }
  }
  r.departureWatch={at:now,members:[...current.values()]};
  if(!left.length||engine.replyQueueFull(r.id))return false;
  const label=left.length===1?left[0].name:`${left.length}분`;
  const text=format(r,left.length>1?r.settings.farewellGreeting.replaceAll('{name}님','{name}'):r.settings.farewellGreeting,label);
  new Outbox(engine.store).enqueue(r.id,`presence:away:${r.liveSession?.start??0}:${now}`,text,now);
  return true;
}

export function cancelPendingDeparture(r,id){
  const watch=r.departureWatch;
  if(!watch)return;
  const member=watch.members.find(x=>x.id===String(id));
  if(member?.missing)delete member.missing;
}

export function greetingIsCurrent(r,row,now){
  const [prefix,kind,session]=row.event_key.split(':');
  if(prefix!=='presence'||!Object.hasOwn(greetingFlags,kind))return true;
  return !!r?.live&&r.settings[greetingFlags[kind]]&&String(r.liveSession?.start??0)===session&&now-row.created<90000;
}
