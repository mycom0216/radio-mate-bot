import {customGame,quickCommandField} from './game-rules.mjs';
// public/studio-state.mjs — 관리 화면 상태 계산용 순수 함수(레벨 진행도, 동기화 판단, 쿨다운, 테스트 기록)
// DOM·서버 호출 없이 입력 -> 결과만 계산하므로 단위 테스트가 쉽습니다. 연결: app.js
// 경험치(exp)와 레벨당 필요량(step)으로 {level,current,required,remaining,percent} 를 계산합니다. 잘못된 숫자면 오류.
// 예) exp=250, step=100 -> level 3, current 50, remaining 50, percent 50. exp 는 0 이상 안전 정수, step 은 1 이상이어야 하며 아니면 설정 오류로 예외를 던집니다(호출한 쪽이 문구를 화면에 표시).
export function levelProgress(exp,step){
  if(!Number.isSafeInteger(exp)||exp<0||!Number.isSafeInteger(step)||step<1)throw Error('레벨 경험치 설정을 확인하세요.');
  const current=exp%step;
  return {level:Math.floor(exp/step)+1,current,required:step,remaining:step-current,percent:Math.floor(current/step*100)};
}
// 4초 새로 고침으로 받은 서버 방 정보(next)와 현재 화면(current)을 비교해 할 일을 정합니다: none(변화 없음) / reload(그대로 갱신) / defer(입력 중이라 잠시 보류) / conflict(저장 안 한 변경과 충돌).
// 비교 대상: 방 id, 이름, settingsRevision(서버가 저장할 때마다 올리는 번호), settings 내용. dirty(저장 안 한 내 변경)가 있으면 덮어쓰지 않고 conflict 로 알립니다.
// busy(저장/요청 중)이거나 editing(입력칸에 커서)이면 입력을 방해하지 않도록 defer 로 미룹니다. current/next 중 하나라도 없으면 none.
export function sharedSettingsAction(current,next,{dirty=false,busy=false,editing=false}={}){
  if(!current||!next)return 'none';
  const changed=current.id!==next.id||current.name!==next.name||(current.settingsRevision||0)!==(next.settingsRevision||0)||JSON.stringify(current.settings)!==JSON.stringify(next.settings);
  if(!changed)return 'none';
  if(dirty)return 'conflict';
  return busy||editing?'defer':'reload';
}
// 명령어 테스트에서 이 사용자가 다시 명령을 쓸 수 있을 때까지 남은 초(방 전체 응답 간격 vs 사용자 쿨다운 중 큰 값). DJ 는 0.
// 계산: (마지막 방 응답 시각 + responseGap 초) 와 (이 사용자의 마지막 명령 시각 + cooldown 초) 중 더 늦은 시각까지 남은 시간을 올림한 초 단위로 돌려줍니다. now 는 ms(기본 Date.now(), 테스트에서 주입 가능).
// room.users 는 Object.hasOwn 으로 조회해 '__proto__' 같은 사용자 id 가 프로토타입을 건드리지 못하게 합니다. 사용자 기록이 없으면 방 전체 간격만 적용합니다.
export function commandWait(room,userId,dj,now=Date.now(),message=''){
  if(dj)return 0;
  const user=Object.hasOwn(room.users,userId)?room.users[userId]:null,settings=room.settings;
  const [cmd,arg]=String(message).trim().replace(/^[!！]/,'').split(/\s+/);
  const game=['on','off'].includes(arg)?null:customGame(settings,cmd);
  const field=quickCommandField(cmd);
  let end=user?(user.lastCommand||0)+settings.cooldown*1000:0;
  if(game)end=user?.gameTimes?.[game]==null?0:user.gameTimes[game]+settings.gameCooldowns[game]*1000;
  if(field)end=user?.[field]?user[field]+1000:0;
  return Math.ceil(Math.max(0,(room.lastResponse||0)+settings.responseGap*1000-now,end-now)/1000);
}
// 서버가 응답을 안 낸 이유(quiet/disabled/cooldown)를 안내 문구로 바꿉니다.
// out.suppressed: 서버가 응답을 내지 않은 이유. cooldown 일 때 out.retryAfterMs(ms)를 초로 올림하며 최소 1초로 표시합니다. 알 수 없는 이유는 일반 안내를 돌려줍니다.
export function suppressionMessage(out,djOnly=false){
  if(out.suppressed==='quiet')return '조용 모드가 켜져 있어 게임 응답을 잠시 멈췄습니다. DJ가 조용 모드를 끄면 이용할 수 있어요.';
  if(out.suppressed==='disabled')return djOnly?'이 게임이 꺼져 있습니다. DJ에게 게임을 켜 달라고 요청해 주세요.':'이 게임이 꺼져 있습니다. 기본 게임은 청취자도 !게임 on으로 켤 수 있어요.';
  if(out.suppressed==='cooldown')return `명령어 대기 중입니다. ${Math.max(1,Math.ceil(out.retryAfterMs/1000))}초 후 다시 보내 주세요.`;
  return '응답이 없습니다. 명령어 안내에서 입력 형식과 사용 조건을 확인해 주세요.';
}
// sessionStorage 에 저장한 테스트 기록 JSON 을 검증하며 복원합니다(최근 100개, 글자 수 제한). 깨졌으면 null.
// 입력은 신뢰할 수 없는 문자열(sessionStorage)이라 모양을 모두 검사합니다: chats 는 배열이어야 하고 text 가 문자열인 항목만 최근 100개, 한 글자 수 2000자까지, bot 은 true 일 때만 봇 메시지.
// identity(테스트 사용자)는 user·name 이 문자열일 때만 유지하고 각각 100자/40자로 자릅니다. JSON 이 깨졌거나 모양이 틀리면 예외 없이 null.
export function parseTestHistory(text){
  try{
    const data=JSON.parse(text);
    if(!data||!Array.isArray(data.chats))return null;
    const chats=data.chats.slice(-100).filter(x=>x&&typeof x.text==='string').map(x=>({text:x.text.slice(0,2000),bot:x.bot===true}));
    const identity=data.identity;
    return {chats,identity:identity&&typeof identity.user==='string'&&typeof identity.name==='string'?{user:identity.user.slice(0,100),name:identity.name.slice(0,40),dj:identity.dj===true}:null};
  }catch{return null;}
}
