import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Store,Engine,defaults,validateSettings,LIMIT} from '../core.mjs';
import {manualReward} from '../studio-games.mjs';
import {gameDelay,wheelOdds,wheelSlices} from '../public/game-rules.mjs';

function setup(t){
  let now=Date.parse('2027-01-02T10:00Z'),seq=0;
  const store=new Store(),rolls=[];
  t.after(()=>store.db.close());
  const engine=new Engine(store,{now:()=>now,int:(a,b)=>Math.min(b,Math.max(a,rolls.shift()??a))});
  for(const room of ['a','b']){
    store.create(room,room);
    store.transaction(room,r=>{
      r.spamOff=true;
      Object.assign(r.settings,{sponsorWheel:true,sponsorAuto:true,sponsorCount:3,sponsorMin:10,slots:true,dice:true,fishing:true,odd:true});
      engine.ensurePlayer(r,'one','하늘 별',now).pt=10000;
    });
  }
  const say=(message,{id='one',dj=false,room='a',wait=21000,event='msg'+(++seq),delivery=false}={})=>{
    now+=wait;
    return engine.handle(room,{user:{id:dj?room:id,nickname:dj?'진행자':id==='one'?'하늘 별':'신입'},isDj:dj,message,id:event,delivery});
  };
  return {store,engine,say,draw:(...n)=>rolls.push(...n),change:fn=>store.transaction('a',r=>fn(r,r.users.one)),
    room:(id='a')=>store.load(id),user:()=>store.load('a').users.one,advance:n=>now+=n};
}

test('처음 온 청취자가 신청곡을 넣을 때만 프로필을 만들고 거절 시 되돌린다',t=>{
  const {change,room,say}=setup(t);
  change(r=>r.settings.requests=false);
  assert.match(say('!신청곡 테스트 - 새벽',{id:'guest'}).text,/접수가 닫혀/);
  assert.equal(room().users.guest,undefined);
  change(r=>r.settings.requests=true);
  assert.match(say('!신청곡 테스트 - 새벽',{id:'guest'}).text,/신청 완료/);
  assert.equal(room().users.guest.name,'신입');assert.equal(room().songs[0].user,'guest');
  assert.equal(room('b').users.guest,undefined);
});

test('10장 모두 다른 긴 이모지 보상도 잔액과 킵 안내가 한 번에 보인다',t=>{
  const {change,draw,say,user}=setup(t);
  change((r,u)=>{
    u.wheelTickets=10;
    r.settings.sponsorRewards=Array.from({length:10},(_,i)=>({name:'🌟'.repeat(35)+i,id:'r'+i,weight:1,miss:false}));
  });
  draw(0,1,2,3,4,5,6,7,8,9);
  const {text}=say('!후원룰렛 10');
  assert.ok(text.length<=176);assert.ok(text.isWellFormed());
  assert.match(text,/남은 권 0장/);assert.match(text,/외 \d+종/);assert.match(text,/!킵 꽝$/);
  assert.equal(user().keeps.length,10);
});

test('가중치 총합이 백만을 넘어도 가중치 1인 보상이 실제로 추첨된다',t=>{
  const {change,draw,say,user}=setup(t);
  change((r,u)=>{
    u.wheelTickets=1;
    r.settings.sponsorRewards=Array.from({length:21},(_,i)=>({name:'보상'+i,id:'r'+i,weight:i===20?1:100000,miss:false}));
  });
  draw(2000000);assert.match(say('!후원룰렛 1').text,/보상20/);
  assert.deepEqual(user().keeps,['보상20']);
});

test('예전 방과 백업은 일반 룰렛에 영향을 주지 않고 기본값을 복원한다',t=>{
  const {store,room}=setup(t);
  const r=room();
  delete r.settings.sponsorWheel;delete r.settings.gameCooldowns;delete r.users.one.wheelTickets;
  store.save(r);
  assert.equal(room().settings.sponsorWheel,false);
  assert.equal(gameDelay(room().settings,'dice'),20);
  assert.deepEqual(validateSettings(r.settings).gameCooldowns,{});
  for(const bad of [null,[],{dice:3601},{fishing:-1},{slots:'0'},{xx:10},JSON.parse('{"__proto__":1}')] ){
    assert.throws(()=>validateSettings({...defaults(),gameCooldowns:bad}),/대기 시간/);
  }
  for(const patch of [{sponsorRewards:[]},{sponsorMin:0},{sponsorCount:1001},{sponsorAuto:'on'},
    {sponsorRewards:[{id:'x',weight:1,miss:true,name:'꽝'}],sponsorWheel:true},
    {sponsorRewards:[defaults().sponsorRewards[0],defaults().sponsorRewards[0]]}]){
    assert.throws(()=>validateSettings({...defaults(),...patch}));
  }
});

test('!쿨타임은 DJ만 변경한다. 게임마다 독립, 별칭 공유, 0초와 공통 복귀',t=>{
  const {say,room,change}=setup(t);
  assert.match(say('!쿨타임 홀짝 5').text,/DJ 전용/);
  assert.match(say('!쿨타임 홀짝 5',{dj:true}).text,/5초/);
  assert.match(say('!쿨타임 주사위 끄기',{dj:true}).text,/0초/);
  assert.match(say('!게임대기').text,/주사위 0초/);
  assert.match(say('!홀 100').text,/성공/);
  assert.equal(say('!짝 100',{wait:3100}).retryAfterMs,1900);
  assert.ok(say('!주사위',{wait:10}).text);
  assert.ok(say('!주사위',{wait:3100}).text);
  assert.equal(say('!주사위',{wait:10}).suppressed,'cooldown'); // 방 공통 간격
  assert.ok(say('!주사위',{wait:10,delivery:true}).text);
  assert.ok(say('!홀짝 짝 100',{wait:3500}).text);
  assert.equal(room('b').settings.gameCooldowns.odd,undefined);
  assert.match(say('!쿨타임 주사위 기본',{dj:true}).text,/공통/);
  assert.ok(say('!주사위').text);
  assert.equal(say('!주사위',{wait:4000}).retryAfterMs,16000);
  change(r=>r.settings.gameControlDjOnly=true);
  for(const input of ['!게임 on','!낚시 on','!슬롯 on'])assert.match(say(input).text,/DJ 전용/);
  assert.match(say('!주사위 off',{dj:true}).text,/OFF/);
  assert.equal(room().settings.dice,false);
});

test('주사위 기본 명령·PT 대결·슬롯 연습과 승무패 및 한도를 함께 검증한다',t=>{
  const {say,user,draw,change}=setup(t);
  draw(4);assert.match(say('!주사위 4').text,/맞혔습니다/);
  assert.equal(user().pt,10000);
  draw(5,2);assert.match(say('!주사위 100').text,/나 5 .* 2.*\+100 PT/);
  draw(1,6);assert.match(say('!주사위 100').text,/패배/);
  draw(3,3);assert.match(say('!주사위 100').text,/무승부/);
  assert.equal(user().pt,10000);
  assert.match(say('!슬롯').text,/연습/);assert.equal(user().pt,10000);
  draw(1,1,1);assert.match(say('!슬롯 100').text,/\+600 PT/);
  draw(0,1,2);assert.match(say('!슬롯 100').text,/-100 PT/);
  draw(0,0,1);assert.match(say('!슬롯 100').text,/무승부/);
  assert.equal(user().pt,10500);
  assert.match(say('!게임전적').text,/6판 2승 2무 2패.*\+500/);
  assert.equal(user().daily.oddPt,700);
  for(const cmd of ['!주사위 -100','!슬롯 1.0','!슬롯 100 100','!주사위 7'])assert.match(say(cmd).text,/사용법/);
  assert.match(say('!주사위 30000').text,/부족/);
  change((r,u)=>u.daily.oddPt=LIMIT.odd-500);
  assert.match(say('!슬롯 100').text,/한도/);assert.equal(user().pt,10500);
  change(r=>r.settings.quiet=true);
  assert.equal(say('!슬롯 100').suppressed,'quiet');
});

test('한 후원에는 한 번만 지급하며 설정 변경·방 분리·중복 수신·기준 미달을 구분한다',t=>{
  const {engine,room,user,change}=setup(t);
  const donate=(id,amount,roomId='a',who='one')=>engine.processDonation(roomId,{id,data:{amount,user:{id:who,nickname:'하늘 별'}}});
  assert.equal(donate('s1',9).messages.some(m=>m.key.startsWith('wheel-grant:')),false);
  assert.equal(user().wheelTickets,0);
  assert.ok(donate('s2',30).messages.some(m=>m.text.includes('룰렛권 3장')));
  donate('s2',30);assert.equal(user().wheelTickets,3);
  donate('s2',10,'b');assert.equal(room('b').users.one.wheelTickets,3);
  change(r=>r.settings.sponsorAuto=false);donate('s3',40);
  change(r=>r.settings.sponsorAuto=true);donate('s3',40);assert.equal(user().wheelTickets,3);
  donate('s4',10,'a','new');assert.equal(room().users.new.wheelTickets,3);
});

test('DJ 웹 지급은 멱등이며 회수 실패·다른 방 대상·지급 오류는 전체 롤백',t=>{
  const {store,engine,user,change}=setup(t);
  const grant=(patch={})=>manualReward(engine,'a',{requestId:randomUUID(),user:'one',kind:'wheelTickets',amount:4,reason:'게임 상품',...patch});
  const requestId=randomUUID();
  assert.equal(grant({requestId}).balance,4);
  assert.equal(grant({requestId}).duplicate,true);
  assert.equal(grant({amount:-1}).balance,3);
  assert.throws(()=>grant({amount:-4}),/회수/);
  assert.equal(user().wheelTickets,3);
  store.transaction('b',r=>engine.ensurePlayer(r,'other','다른 방'));
  for(const bad of [{user:'other'},{kind:'pt'},{amount:1001},{amount:0},{amount:1.2},{requestId:'x'},{reason:''},{user:'__proto__'}]){
    assert.throws(()=>grant(bad));
  }
  change(r=>r.seen={watcher:{name:'프로필 전'}});
  assert.equal(grant({user:'watcher',kind:'tickets'}).balance,4);
  assert.equal(store.load('a').users.watcher.ticketRevision,1);
});

test('본인 권만 사용하고 당첨과 꽝을 분리한다. 중복·잘못된 수량에는 추가 차감이 없다',t=>{
  const {say,user,draw,change,room,advance}=setup(t);
  assert.match(say('!룰렛권지급 하늘 별 4').text,/DJ 전용/);
  assert.match(say('!룰렛권지급 하늘 별 4',{dj:true}).text,/보유 4장/);
  assert.match(say('!룰렛권지급 하늘 별 -1',{dj:true}).text,/회수/);
  assert.match(say('!후원확률').text,/50%/);
  assert.match(say('!보상함').text,/룰렛권 3장/);
  for(const cmd of ['!후원룰렛 0','!후원룰렛 11','!후원룰렛 -1','!후원룰렛 1.5','!후원룰렛 2 1'])assert.match(say(cmd).text,/사용법/);
  assert.match(say('!후원룰렛 4').text,/부족/);assert.equal(user().wheelTickets,3);
  change(r=>r.settings.sponsorWheel=false);
  assert.match(say('!후원룰렛 3').text,/꺼져/);assert.equal(user().wheelTickets,3);
  change(r=>r.settings.sponsorWheel=true);
  draw(0,5,9);
  const out=say('!후원룰렛 3',{event:'once'});
  assert.match(out.text,/남은 권 0장/);assert.ok([...out.text].length<=200);
  assert.equal(say('!후원룰렛 3',{event:'once'}).duplicate,true);
  assert.equal(user().wheelTickets,0);
  assert.deepEqual(room().lastWheel.results,['clap','cheer','pass']);
  assert.deepEqual(user().keeps,['박수 세 번','응원 한마디']);
  assert.match(say('!킵 꽝').text,/다음 기회에/);
  assert.match(say('!후원돌림판').text,/부족/);
  assert.match(say('!룰렛').text,/메뉴판/);
  say('!룰렛권지급 하늘 별 2',{dj:true});
  advance(32*86400000);
  assert.match(say('!보상함').text,/룰렛권 2장.*킵 0개/);
});

test('큰 가중치와 작은 가중치의 표시가 0%나 100%로 반올림되지 않는다',()=>{
  const slices=wheelSlices([{weight:1},{weight:100000}]);
  assert.equal(wheelOdds(slices[0].fraction),'0.01% 미만');
  assert.equal(wheelOdds(slices[1].fraction),'99.99% 초과');
  assert.equal(slices.at(-1).end,1);
});
