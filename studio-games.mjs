// 방송마다 별도로 저장되는 게임 시간, 게임 기록과 후원 돌림판.
// 채팅과 웹 화면 모두 Engine의 방 트랜잭션 안에서만 잔액을 변경한다.
import {randomUUID} from 'node:crypto';
import {chatPage} from './pagination.mjs';
import {GAME_NAMES,MAX_COOLDOWN,MAX_REWARD,MAX_SPINS,gameKey,gameDelay,wheelOdds,wheelSlices} from './public/game-rules.mjs';

const n=value=>value.toLocaleString('ko-KR');
const short=(s,len=18)=>[...String(s)].slice(0,len).join('');
const invalid=message=>{throw Error(message);};
const singleLine=s=>typeof s==='string'&&s.trim()&&!/[\u0000-\u001f\u007f]/u.test(s);
const inRange=(v,max)=>Number.isSafeInteger(v)&&v>=1&&v<=max;

export function gameDefaults(){
  return {
    slots:false,gameControlDjOnly:false,gameCooldowns:{},
    sponsorWheel:false,sponsorAuto:false,sponsorMin:10,sponsorCount:1,
    sponsorRewards:[
      {id:'clap',name:'박수 세 번',weight:5,miss:false},
      {id:'cheer',name:'응원 한마디',weight:3,miss:false},
      {id:'pass',name:'다음 기회에',weight:2,miss:true}
    ]
  };
}

export function validateGames(s){
  for(const [key,value] of Object.entries(gameDefaults()))if(s[key]===undefined)s[key]=value;
  for(const key of ['slots','gameControlDjOnly','sponsorWheel','sponsorAuto']){
    if(typeof s[key]!=='boolean')invalid('게임과 후원 룰렛 설정은 켜기 또는 끄기로 선택하세요.');
  }
  const cd=s.gameCooldowns;
  if(!cd||Array.isArray(cd)||typeof cd!=='object'||Object.entries(cd).some(([k,v])=>
    !Object.hasOwn(GAME_NAMES,k)||!Number.isSafeInteger(v)||v<0||v>MAX_COOLDOWN)){
    invalid('게임별 대기 시간은 0~3,600초 사이의 정수로 설정하세요. 기본값은 빈칸입니다.');
  }
  if(!inRange(s.sponsorMin,100000000)||!inRange(s.sponsorCount,MAX_REWARD))invalid('후원 기준은 1~1억 스푼, 지급 수량은 1~1,000장으로 정하세요.');
  const list=s.sponsorRewards;
  if(!Array.isArray(list)||!inRange(list.length,30))invalid('후원 룰렛 항목은 1~30개로 설정하세요.');
  const ids=new Set(),names=new Set();
  for(const item of list){
    if(!item||typeof item.id!=='string'||!/^[\w-]{1,64}$/.test(item.id)||ids.has(item.id)||
      !singleLine(item.name)||[...item.name].length>40||!inRange(item.weight,100000)||typeof item.miss!=='boolean'){
      invalid('후원 룰렛의 한 줄 보상 이름(1~40자), 가중치(1~100,000), 꽝 설정을 확인하세요.');
    }
    item.name=item.name.trim().normalize('NFC');
    if(names.has(item.name))invalid('후원 룰렛에 같은 이름의 보상이 있습니다.');
    names.add(item.name);
    ids.add(item.id);
  }
  if(s.sponsorWheel&&!list.some(item=>!item.miss))invalid('후원 룰렛에 당첨 보상을 하나 이상 넣어 주세요.');
}

export function cooldownText(settings){
  return '게임 대기 · '+Object.entries(GAME_NAMES).map(([key,title])=>title+' '+gameDelay(settings,key)+'초').join(' / ')+
    ' · 0초는 개인 대기 없음';
}

export function changeCooldown(engine,r,actor,bits,now){
  const [label,raw]=bits,key=gameKey(label);
  if(!key||bits.length!==2||!(/^(?:0|[1-9]\d{0,3}|기본|끄기|off)$/i.test(raw))||Number(raw)>MAX_COOLDOWN){
    invalid('사용법: !쿨타임 낚시 10 · 0 또는 끄기는 대기 없음 · 기본은 공통 시간 적용');
  }
  const value=raw==='기본'?undefined:/^(끄기|off)$/i.test(raw)?0:Number(raw);
  engine.store.backup(r.id,'게임 대기 시간 변경 직전');
  if(value===undefined)delete r.settings.gameCooldowns[key];
  else r.settings.gameCooldowns[key]=value;
  r.settingsRevision=(r.settingsRevision||0)+1;
  engine.store.log(r.id,actor,'game-cooldown',{key,seconds:value??null},now);
  return GAME_NAMES[key]+' 개인 대기 '+gameDelay(r.settings,key)+'초'+(value===undefined?' (공통 설정)':'');
}

export function adjustReward(engine,r,user,{kind,amount,reason,source,actor},now){
  const label=kind==='wheelTickets'?'후원 룰렛권':kind==='tickets'?'복권':null;
  if(!label||!inRange(Math.abs(amount),MAX_REWARD)||!singleLine(reason)||[...reason].length>100){
    invalid('종류, 수량(1~1,000장), 한 줄 사유(1~100자)를 확인하세요.');
  }
  const balance=(user[kind]??0)+amount;
  if(!Number.isSafeInteger(balance)||balance<0)invalid(label+' 보유량과 수량을 확인하세요. 보유량보다 많이 회수할 수 없습니다.');
  user[kind]=balance;
  if(kind==='tickets')user.ticketRevision=(user.ticketRevision||0)+1;
  engine.store.log(r.id,user.id,'game-reward',{kind,amount,balance,reason,source,actor},now);
  return {kind,amount,balance,text:`${short(user.name)}님 ${label} ${n(Math.abs(amount))}장 ${amount>0?'지급':'회수'} · 보유 ${n(balance)}장`};
}

// 동일 요청을 다시 보내더라도 여러 번 지급하지 않는다. 사용자 ID·닉네임은 events에 복제하지 않는다.
export function manualReward(engine,roomId,input){
  const {requestId,user,kind,amount,reason}=input;
  if(typeof requestId!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(requestId)){
    invalid('지급 요청 번호를 확인하세요. 화면을 새로고침한 뒤 다시 시도하세요.');
  }
  const eventId='game-reward:'+requestId,now=engine.now();
  return engine.store.transaction(roomId,r=>{
    if(engine.store.db.prepare('SELECT 1 FROM events WHERE room=? AND id=?').get(roomId,eventId)){
      return {duplicate:true,text:'이미 처리한 지급 요청입니다. 보유량을 다시 확인해 주세요.'};
    }
    engine.reset(r);
    if(typeof user!=='string'||!user||(!Object.hasOwn(r.users,user)&&!Object.hasOwn(r.seen||{},user))){
      invalid('이 방송의 청취자 목록에서 한 명을 골라 주세요.');
    }
    const target=r.users[user]||engine.ensurePlayer(r,user,r.seen[user].name,now);
    const result=adjustReward(engine,r,target,{kind,amount,reason,source:'dashboard',actor:'dj'},now);
    engine.store.db.prepare("INSERT INTO events VALUES(?,?,'{}')").run(roomId,eventId);
    return result;
  });
}

export function grantSponsorReward(engine,r,hash,amount,user,now){
  const s=r.settings,db=engine.store.db;
  // 꺼진 때 받은 후원을 나중에 재전송해도 지급하지 않는다.
  if(!db.prepare("INSERT OR IGNORE INTO events VALUES(?,?,'{}')").run(r.id,'wheel-grant:'+hash).changes)return;
  if(!s.sponsorWheel||!s.sponsorAuto||!Number.isSafeInteger(amount)||amount<s.sponsorMin||
    typeof user?.id!=='string'||!user.id)return;
  engine.reset(r);
  const target=engine.ensurePlayer(r,user.id,user.nickname,now);
  if(!Number.isSafeInteger((target.wheelTickets??0)+s.sponsorCount)){
    engine.store.log(r.id,user.id,'wheel-grant-failed',{amount,reason:'balance-overflow'},now);
    return;
  }
  return adjustReward(engine,r,target,{kind:'wheelTickets',amount:s.sponsorCount,reason:n(amount)+'스푼 후원',source:'donation',actor:'system'},now);
}

export function sponsorOdds(s,arg){
  if(!s.sponsorWheel)return '후원 룰렛이 꺼져 있습니다.';
  const slices=wheelSlices(s.sponsorRewards);
  return chatPage('후원 룰렛 확률',s.sponsorRewards.map((reward,i)=>
    reward.name+(reward.miss?' (꽝)':'')+' '+wheelOdds(slices[i].fraction)),arg,'후원확률','보상이 없습니다.',{showTitle:true});
}

export function spinSponsor(engine,r,u,arg,now,fail){
  const count=arg?Number(arg):1;
  if(!r.settings.sponsorWheel)fail('후원 룰렛이 꺼져 있습니다. 보유 중인 룰렛권은 그대로 남아요.');
  if(arg&&(!/^[1-9]\d*$/.test(arg)||!inRange(count,MAX_SPINS)))fail(`사용법: !후원룰렛 1~${MAX_SPINS} · 한 번에 쓸 장수를 적으세요.`);
  const balance=u.wheelTickets??0;
  if(balance<count)fail(`후원 룰렛권이 부족해요. 보유 ${n(balance)}장 · !보상함`);
  const results=[],groups=new Map();
  for(let i=0;i<count;i++){
    const {name,reward}=engine.spinRoulette(r,u,now,'sponsor',r.settings.sponsorRewards);
    results.push(reward.id);
    const label=reward.miss?name+'(꽝)':name;
    groups.set(label,(groups.get(label)||0)+1);
  }
  u.wheelTickets=balance-count;
  // DJ용 애니메이션은 서버가 추첨한 마지막 결과만 재현한다. 페이지를 열거나 다시 보아도 추첨하지 않는다.
  r.lastWheel={id:randomUUID(),at:now,revision:r.settingsRevision||0,results};
  const labels=[...groups].map(([name,qty])=>(name.length<=32?name:short(name,15)+'…')+(qty>1?' ×'+qty:''));
  const lead=`🎡 ${short(u.name)}님 후원 룰렛 ${count}장 · 남은 권 ${n(u.wheelTickets)}장`;
  const footer='당첨은 !킵 · 꽝은 !킵 꽝';
  // 스푼 전송 한도는 UTF-16 길이 기준이다. 긴 이모지와 봇 이름이 있어도 보관함 안내를 남긴다.
  const budget=176-lead.length-footer.length-2;
  let line=labels.join(' / ');
  for(let shown=labels.length-1;shown>=1&&line.length>budget;shown--){
    line=labels.slice(0,shown).join(' / ')+' 외 '+(labels.length-shown)+'종';
  }
  return `${lead}\n${line}\n${footer}`;
}

export function rewardSummary(u){
  return `${short(u.name)}님 · ${n(u.pt)} PT(코인)\n복권 ${n(u.tickets)}장 · 후원 룰렛권 ${n(u.wheelTickets||0)}장 · 킵 ${n(u.keeps.length)}개\n!복권 자동 · !후원룰렛 1 · !킵`;
}

// PT는 해당 방송의 가상 점수다. 승리 이익은 홀짝과 같은 일일 한도를 사용한다.
// 한 번에 가능한 최대 이익까지 미리 검사해 잔액이 모자라거나 한도를 넘으면 굴리지 않는다.
const faces=['🍒','🍋','🍇','⭐'];
export function playArcade(engine,r,u,cmd,arg,now,limits,fail){
  const dice=cmd==='주사위';
  if(!dice&&cmd!=='슬롯')return null;
  if(dice&&(!arg||arg==='자동'||/^[1-6]$/.test(arg)))return null; // 기존 숫자 맞히기
  const s=r.settings;
  if(!(dice?s.dice:s.slots))fail(cmd+' 게임이 꺼져 있습니다.');
  const min=dice?Math.max(s.betMin,7):s.betMin;
  if(dice&&s.betMax<min)fail('주사위 대결은 DJ가 최대 PT를 7 이상으로 설정해야 합니다.');
  const stake=arg?Number(arg):0;
  if((dice||arg)&&(!/^[1-9]\d*$/.test(arg)||!inRange(stake,s.betMax)||stake<min)){
    fail(`사용법: !${cmd} ${n(min)}~${n(s.betMax)} 범위의 정수 PT${dice?' · 1~6은 숫자 맞히기':' · 숫자 없이 연습'}`);
  }
  if(u.pt<stake)fail('보유 PT가 부족합니다. !낚시 또는 !보상함을 확인하세요.');
  const maxProfit=stake*(dice?1:6);
  if(maxProfit>Math.min(limits.odd-u.daily.oddPt,limits.total-u.daily.totalPt)||
    !Number.isSafeInteger(u.pt+maxProfit))fail('최대 이익이 남은 일일 한도나 보유 한도를 넘어요. PT를 줄여 주세요.');
  let result,multiplier;
  if(dice){
    const mine=engine.int(1,6),bot=engine.int(1,6);
    result=`🎲 나 ${mine} : 메이트 ${bot}`;
    multiplier=Math.sign(mine-bot);
  }else{
    const reels=Array.from({length:3},()=>faces[engine.int(0,faces.length-1)]);
    result=reels.join(' ');
    const kinds=new Set(reels).size;
    multiplier=kinds===1?6:kinds===2?0:-1;
  }
  const state=multiplier>0?'승리':multiplier<0?'패배':'무승부';
  const gain=stake*multiplier;
  if(gain<0)u.pt+=gain;
  else if(gain>0)engine.credit(r,u,gain,'odd');
  if(stake){
    const games=u.daily.arcade??={rounds:0,wins:0,draws:0,net:0};
    games.rounds++;
    if(gain>0)games.wins++;
    if(!gain)games.draws++;
    games.net+=gain;
  }
  engine.store.log(r.id,u.id,dice?'dice-duel':'slots',{stake,result,gain,balance:u.pt},now);
  return `${short(u.name)}님 ${result} · ${state} · `+(stake?
    `${gain>0?'+':''}${n(gain)} PT / 잔액 ${n(u.pt)} PT`:'연습 (PT 변동 없음)');
}

export function arcadeStats(u){
  const {rounds=0,wins=0,draws=0,net=0}=u.daily.arcade||{};
  return `오늘의 주사위 대결·슬롯 · ${rounds}판 ${wins}승 ${draws}무 ${rounds-wins-draws}패 · 순변동 ${net>0?'+':''}${n(net)} PT (한국 시간)`;
}
