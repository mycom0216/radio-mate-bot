import test from 'node:test';
import assert from 'node:assert/strict';
import {Store,Engine,defaults,validateSettings} from '../core.mjs';
import {Spoon} from '../spoon.mjs';
import {greetOnce,greetingIsCurrent} from '../broadcast-greetings.mjs';
import {deleteListener} from '../privacy.mjs';
import {isOptionalKey,isQuietHeldKey} from '../bot-volume.mjs';

function setup(t){
  let now=Date.parse('2027-01-03T01:00:00Z'),seq=0;
  const store=new Store(),engine=new Engine(store,{now:()=>now});
  t.after(()=>store.db.close());
  for(const id of ['a','b']){
    store.create(id,'봄 라디오');
    store.transaction(id,r=>{
      r.live=true;r.cuteOff=true;r.spamOff=true;engine.liveStart(r,now);
      Object.assign(r.settings,{firstChatEnabled:true,firstChatGreeting:'{name}님 {dj} 첫 대화',farewellEnabled:true,
        followGreetingEnabled:true,listenRewards:false,chatRaceEnabled:false});
    });
  }
  const fan={id:'u',nickname:'달빛'};
  const msgs=(room='a')=>store.db.prepare('SELECT * FROM outbox WHERE room=? ORDER BY rowid').all(room);
  const chat=(message,overrides={},room='a')=>engine.handle(room,{id:'chat'+(++seq),message,user:fan,delivery:true,...overrides});
  const poll=(listeners=[],delay=60000)=>engine.listenerSnapshot('a',listeners,now+=delay);
  return {store,engine,fan,msgs,chat,poll,at:()=>now,change:fn=>store.transaction('a',fn)};
}

test('방송의 첫 일반 채팅에만 인사한다. 명령, DJ, 재전송, 재연결, 다른 방과 새 방송 구분',t=>{
  const {chat,store,at,change,engine,msgs}=setup(t);
  chat('안녕하세요',{isDj:true});
  chat('첫글',{delivery:false});
  chat('!도움말');
  assert.equal(msgs().filter(x=>x.event_key.startsWith('presence:')).length,0);
  chat('첫글',{id:'welcome'});chat('첫글',{id:'welcome'});chat('다음 글');
  let greetings=msgs().filter(x=>x.event_key.startsWith('presence:'));
  assert.equal(greetings.length,1);
  assert.match(greetings[0].text,/달빛님 봄 라디오 첫 대화/);
  chat('첫글',{},'b');
  assert.equal(msgs('b').length,1);
  change(r=>{engine.liveEnd(r,at());engine.liveStart(r,at()+20000);});
  chat('재접속');assert.equal(msgs().filter(x=>x.event_key.startsWith('presence:')).length,1);
  change(r=>{engine.liveEnd(r,at()+25000);r.liveSession.ended=true;engine.liveStart(r,at()+30000);});
  chat('새 방송');
  assert.equal(msgs().filter(x=>x.event_key.startsWith('presence:')).length,2);
  assert.equal(greetingIsCurrent(store.load('a'),greetings[0],at()+30000),false);
});

test('숨긴 입장 인사는 방문 기록을 유지하고, 조용 모드와 전원 끄기는 추가 발화를 막는다',t=>{
  const {store,engine,fan,at,change,chat,msgs}=setup(t);
  change(r=>{r.settings.quiet=true;r.settings.welcomeEnabled=false;});
  assert.equal(engine.visit('a',fan,at()),'');
  assert.ok(store.load('a').visits.u);
  chat('반가워요');
  change(r=>{r.settings.quiet=false;r.settings.botOff=true;});
  chat('처음 뵙겠습니다');
  assert.equal(msgs().length,0);
  for(const value of [null,' ',3,'bad\nline','크'.repeat(151)]){
    assert.throws(()=>validateSettings({...defaults(),firstChatGreeting:value}),/인사/);
  }
  assert.equal(isQuietHeldKey('wheel-grant:aaa'),true);
});

test('확인된 새 팬에게 첫 알림 한 번만, 전송 시각에 설정·방송·유효 시간도 검사한다',t=>{
  const {engine,fan,at,store,change,msgs}=setup(t);
  const run=()=>change(r=>greetOnce(engine,r,'follow',fan,at()));
  assert.equal(run(),true);assert.equal(run(),false);
  const [row]=msgs();assert.match(row.text,/새 팬/);assert.ok(isOptionalKey(row.event_key));
  assert.equal(greetingIsCurrent(store.load('a'),row,at()),true);
  assert.equal(greetingIsCurrent(store.load('a'),row,at()+91000),false);
  change(r=>r.settings.followGreetingEnabled=false);
  assert.equal(greetingIsCurrent(store.load('a'),row,at()+1),false);
});

test('한 번 누락·짧은 간격·긴 공백·재입장·목록 오류에는 퇴장 인사가 없다',t=>{
  const {poll,fan,chat,engine,at,msgs}=setup(t);
  poll([fan]);poll();poll([],5);
  poll([fan]);poll();poll([],92000);
  poll([fan]);poll();poll([{}]);poll();
  poll([fan]);poll();engine.trackJoin('a',fan,at());poll();
  chat('듣고 있어요');poll();
  assert.equal(msgs().filter(x=>x.event_key.includes(':away:')).length,0);
  assert.equal(poll(),true);assert.equal(poll(),false);
  assert.equal(msgs().filter(x=>x.event_key.includes(':away:')).length,1);
  assert.match(msgs().at(-1).text,/달빛님/);
});

test('여럿이 사라져도 이름을 열거하지 않는다. 삭제한 청취자는 판정 대상에서 빠진다',t=>{
  const {poll,fan,store,change,engine,msgs}=setup(t);
  change(r=>engine.ensurePlayer(r,fan.id,fan.nickname));
  poll([fan,{id:'other',nickname:'꽃'},{id:'third',nickname:'봄'}]);poll();
  deleteListener(store,'a',fan.id);
  assert.ok(!JSON.stringify(store.load('a').departureWatch).includes(fan.nickname));
  poll();
  assert.equal(msgs().length,1);assert.match(msgs()[0].text,/2분/);
  assert.doesNotMatch(msgs()[0].text,/달빛|꽃|봄/);
});

test('모의 스푼 스트림이 잘못된 이벤트를 건너뛰고 실제 follow 프레임을 처리한다',async t=>{
  const {store,engine,fan,msgs}=setup(t);
  const spoon=new Spoon(store,engine,{TOKEN_KEY:'aa'.repeat(32)});
  const c=new AbortController();
  spoon.access=async()=>'test';spoon.ensureFollow=async()=>{};spoon.kickOutbox=()=>{};
  const data='event: follow\ndata: '+JSON.stringify({user:fan,time:'2027-01-02T00:00:00Z'})+'\n\n';
  t.mock.method(globalThis,'fetch',async()=>new Response('event: follow\ndata: {}\n\n'+data+data+
    'event: end\ndata: {"reason":"DUPLICATE_CONNECTION"}\n\n',{headers:{'Content-Type':'text/event-stream'}}));
  spoon.running.set('a',c);await spoon.loop('a',c);
  assert.equal(msgs().length,1);assert.match(msgs()[0].text,/새 팬/);
  assert.equal(store.logs('a').filter(x=>x.type==='stream-invalid-event').length,1);
});
