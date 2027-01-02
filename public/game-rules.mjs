// 관리 화면과 채팅이 같은 게임 이름과 제한을 사용한다.
export const GAME_NAMES={
  fishing:'낚시',odd:'홀짝',dice:'주사위',slots:'슬롯',lottery:'복권',
  sponsor:'후원룰렛',roulette:'룰렛',rps:'가위바위보',numberGuess:'숫자맞히기',chain:'끝말잇기'
};
export const MAX_SPINS=10;
export const MAX_COOLDOWN=3600;
export const MAX_REWARD=1000;
export const SPIN_COLORS=['#6a42c8','#db467d','#10847b','#b96614','#4668c4','#8e408d'];

const commands=new Map(Object.entries(GAME_NAMES).map(([k,v])=>[v,k]));
for(const [word,key] of [['홀','odd'],['짝','odd'],['묵찌빠','rps'],['잇기','chain'],['후원돌림판','sponsor']])commands.set(word,key);
export const gameKey=command=>commands.get(command);
// 값이 없으면 종전의 공통 개인 대기 시간을 그대로 쓴다. 0도 명시적인 설정이다.
// !룰렛이 메뉴판용일 때는 게임이 아니다. 명령 별칭은 하나의 시계를 공유한다.
export function customGame(settings,cmd){
  const key=gameKey(cmd);
  if(key==='roulette'&&!settings.roulette)return;
  if(key&&Object.hasOwn(settings.gameCooldowns||{},key))return key;
}
export function quickCommandField(cmd){
  if(['킵','보상함','룰렛권','후원룰렛권','코인','게임전적','후원확률','게임대기','쿨타임'].includes(cmd))return 'lastKeepCommand';
  if(['아이템','가방','버프'].includes(cmd))return 'lastItemCommand';
  return null;
}
export function gameDelay(settings,key){
  return settings.gameCooldowns?.[key]??settings.cooldown;
}
export function wheelSlices(rewards){
  const total=rewards.reduce((sum,item)=>sum+Number(item.weight),0);
  let start=0;
  return rewards.map((item,index)=>{
    const fraction=total>0?Number(item.weight)/total:0;
    const slice={start,end:start+fraction,center:start+fraction/2,color:SPIN_COLORS[index%SPIN_COLORS.length],fraction};
    start=slice.end;
    return slice;
  });
}
export function wheelOdds(fraction){
  if(fraction>0&&fraction<0.0001)return '0.01% 미만';
  if(fraction<1&&fraction>0.9999)return '99.99% 초과';
  return Number((fraction*100).toFixed(2))+'%';
}
