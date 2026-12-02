// 내 신청곡 순번(!내순번), 추천곡 투표(!투표), DJ 방송 요약(!방송요약), 도움말 2쪽 테스트.
import test from 'node:test';
import assert from 'node:assert/strict';
import {Store,Engine} from '../core.mjs';
import {deleteListener} from '../privacy.mjs';

function setup(){
  const store=new Store();store.create('r','방');let now=Date.parse('2026-11-16T03:00:00Z'),n=0;
  const engine=new Engine(store,{now:()=>now});
  const say=(message,id='u',isDj=false)=>{now+=21000;return engine.handle('r',{id:`e${++n}`,message,isDj,user:{id,nickname:id}});};
  for(const id of ['u','v','w'])say('!내정보 생성',id);
  return {store,engine,say,advance:ms=>now+=ms,now:()=>now,room:()=>store.load('r')};
}

test('!내순번은 내 대기곡의 순서와 앞에 있는 곡 수를 알려 준다',()=>{
  const f=setup();
  assert.match(f.say('!내순번').text,/대기 중인 내 신청곡이 없어요/);
  f.say('!신청곡 가수 - 곡1','u');f.say('!신청곡 가수 - 곡2','v');f.say('!신청곡 가수 - 곡3','u');
  const mine=f.say('!내순번','u').text;
  assert.match(mine,/1번째\(앞에 0곡\) 가수 - 곡1/);assert.match(mine,/3번째\(앞에 2곡\) 가수 - 곡3/);assert.match(mine,/전체 대기 3곡/);
  assert.match(f.say('!내순번','v').text,/2번째\(앞에 1곡\)/);
  assert.match(f.say('!내순번 더','u').text,/사용법/);
  f.say('!신청취소','v');assert.match(f.say('!순번','v').text,/대기 중인 내 신청곡이 없어요/);
});

test('투표: DJ만 열고 닫으며 한 사람이 한 표, 바꿔 투표 가능, 동점·무참여 안내',()=>{
  const f=setup();
  assert.match(f.say('!투표').text,/진행 중인 투표가 없습니다/);
  assert.match(f.say('!투표 시작 A|B','u').text,/DJ 전용/);
  assert.match(f.say('!투표 시작 A','dj',true).text,/사용법/);
  assert.match(f.say('!투표 시작 A|A','dj',true).text,/사용법/);
  assert.match(f.say('!투표 시작 곡A | 곡B | 곡C','dj',true).text,/투표 시작.*1\.곡A.*3\.곡C/);
  assert.match(f.say('!투표 2','u').text,/2번 곡B 투표 완료! \(현재 1표\)/);
  assert.match(f.say('!투표 2','u').text,/이미 2번/);
  assert.match(f.say('!투표 1','u').text,/바꿨어요/);
  assert.match(f.say('!투표 3','v').text,/투표 완료/);
  assert.match(f.say('!투표 9','w').text,/1~3번/);
  assert.match(f.say('!투표 abc','w').text,/사용법/);
  assert.match(f.say('!투표 결과','w').text,/진행 중 🗳 1\.곡A 1표 · 2\.곡B 0표 · 3\.곡C 1표/);
  assert.match(f.say('!투표 종료','u').text,/DJ 전용/);
  assert.match(f.say('!투표 종료','dj',true).text,/동점: 곡A · 곡C/);
  assert.match(f.say('!투표 1','w').text,/진행 중인 투표가 없습니다/);
  assert.match(f.say('!투표 시작 X|Y','dj',true).text,/투표 시작/);
  assert.match(f.say('!투표 종료','dj',true).text,/참여한 사람이 없어요/);
});

test('투표는 30분이 지나면 마감되고, 청취자 삭제는 그 사람의 표를 되돌린다',()=>{
  const f=setup();f.say('!투표 시작 A|B','dj',true);f.say('!투표 1','u');f.say('!투표 1','v');
  deleteListener(f.store,'r','u');
  const poll=f.room().poll;assert.equal(poll.options[0].votes,1);assert.equal(poll.votes.u,undefined);
  f.advance(31*60000);assert.match(f.say('!투표 1','w').text,/진행 중인 투표가 없습니다/);assert.match(f.say('!투표 결과','w').text,/마감/);
});

test('!방송요약은 DJ 전용이며 방송 시작 후 신청곡·후원(중복 제외)·최고 후원자를 집계한다',()=>{
  const f=setup();
  assert.match(f.say('!방송요약','dj',true).text,/아직 집계된 방송이 없어요/);
  f.store.transaction('r',r=>{f.engine.liveStart(r,f.now());r.live=true;});
  f.say('!신청곡 가수 - 곡1','u');f.say('!신청곡 가수 - 곡2','v');
  const don=(id,amount,uid,name)=>f.engine.processDonation('r',{id,data:{amount,user:{id:uid,nickname:name}}});
  don('d1',120,'v','브이');don('d1',120,'v','브이');don('d2',30,'u','유');don('d3',40,'v','브이');
  f.advance(65*60000);f.store.transaction('r',r=>f.engine.liveMaintain(r,f.now()));
  assert.match(f.say('!방송요약','u').text,/DJ 전용/);
  const text=f.say('!방송요약','dj',true).text;
  assert.match(text,/이번 방송 1시간 6분/);assert.match(text,/신청 2곡/);assert.match(text,/후원 3건 · 190스푼/);assert.match(text,/최고 후원 브이 160스푼/);assert.ok([...text].length<=200);
  f.store.transaction('r',r=>{r.live=false;f.engine.liveEnd(r,f.now());});
  assert.match(f.say('!방송요약','dj',true).text,/지난 방송/);
  // 새 방송이 시작되면 집계가 처음부터 다시 시작된다.
  f.advance(10*60000);f.store.transaction('r',r=>{f.engine.liveMaintain(r,f.now());});
  f.advance(10*60000);f.store.transaction('r',r=>{f.engine.liveStart(r,f.now());r.live=true;});
  assert.match(f.say('!방송요약','dj',true).text,/신청 0곡.*후원 0건 · 0스푼/);
});

test('도움말은 200자 안으로 유지하고 2쪽에서 새 명령을 안내한다',()=>{
  const f=setup();f.store.transaction('r',r=>Object.assign(r.settings,{fishing:true,odd:true,roulette:true,rps:true,dice:true,numberGuess:true,quiz:true}));
  const page1=f.say('!도움말').text;assert.ok([...page1].length<=200);assert.match(page1,/!도움말 2/);
  const page2=f.say('!도움말 2').text;assert.match(page2,/!내순번/);assert.match(page2,/!투표/);assert.match(page2,/!방송요약/);assert.ok([...page2].length<=200);
});
