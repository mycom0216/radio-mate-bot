// public/studio-state.mjs — 관리 화면 상태 계산용 순수 함수(레벨 진행도, 동기화 판단, 쿨다운, 테스트 기록)
// DOM·서버 호출 없이 입력 -> 결과만 계산하므로 단위 테스트가 쉽습니다. 연결: app.js
// 경험치(exp)와 레벨당 필요량(step)으로 {level,current,required,remaining,percent} 를 계산합니다. 잘못된 숫자면 오류.
export function levelProgress(exp,step){
  if(!Number.isSafeInteger(exp)||exp<0||!Number.isSafeInteger(step)||step<1)throw Error('레벨 경험치 설정을 확인하세요.');
  const current=exp%step;
  return {level:Math.floor(exp/step)+1,current,required:step,remaining:step-current,percent:Math.floor(current/step*100)};
}
// 4초 새로 고침으로 받은 서버 방 정보(next)와 현재 화면(current)을 비교해 할 일을 정합니다: none(변화 없음) / reload(그대로 갱신) / defer(입력 중이라 잠시 보류) / conflict(저장 안 한 변경과 충돌).
export function sharedSettingsAction(current,next,{dirty=false,busy=false,editing=false}={}){
  if(!current||!next)return 'none';
  const changed=current.id!==next.id||current.name!==next.name||(current.settingsRevision||0)!==(next.settingsRevision||0)||JSON.stringify(current.settings)!==JSON.stringify(next.settings);
  if(!changed)return 'none';
  if(dirty)return 'conflict';
  return busy||editing?'defer':'reload';
}
// 명령어 테스트에서 이 사용자가 다시 명령을 쓸 수 있을 때까지 남은 초(방 전체 응답 간격 vs 사용자 쿨다운 중 큰 값). DJ 는 0.
export function commandWait(room,userId,dj,now=Date.now()){
  if(dj)return 0;
  const user=Object.hasOwn(room.users,userId)?room.users[userId]:null,settings=room.settings;
  return Math.ceil(Math.max(0,(room.lastResponse||0)+settings.responseGap*1000-now,user?(user.lastCommand||0)+settings.cooldown*1000-now:0)/1000);
}
// 서버가 응답을 안 낸 이유(quiet/disabled/cooldown)를 안내 문구로 바꿉니다.
export function suppressionMessage(out){
  if(out.suppressed==='quiet')return '조용 모드가 켜져 있어 게임 응답을 잠시 멈췄습니다. DJ가 조용 모드를 끄면 이용할 수 있어요.';
  if(out.suppressed==='disabled')return '이 게임이 꺼져 있습니다. 청취자도 !게임 on으로 게임을 켤 수 있어요.';
  if(out.suppressed==='cooldown')return `명령어 대기 중입니다. ${Math.max(1,Math.ceil(out.retryAfterMs/1000))}초 후 다시 보내 주세요. !게임 on은 청취자도 사용할 수 있습니다.`;
  return '응답이 없습니다. 명령어 안내에서 입력 형식과 사용 조건을 확인해 주세요.';
}
// sessionStorage 에 저장한 테스트 기록 JSON 을 검증하며 복원합니다(최근 100개, 글자 수 제한). 깨졌으면 null.
export function parseTestHistory(text){
  try{
    const data=JSON.parse(text);
    if(!data||!Array.isArray(data.chats))return null;
    const chats=data.chats.slice(-100).filter(x=>x&&typeof x.text==='string').map(x=>({text:x.text.slice(0,2000),bot:x.bot===true}));
    const identity=data.identity;
    return {chats,identity:identity&&typeof identity.user==='string'&&typeof identity.name==='string'?{user:identity.user.slice(0,100),name:identity.name.slice(0,40),dj:identity.dj===true}:null};
  }catch{return null;}
}
