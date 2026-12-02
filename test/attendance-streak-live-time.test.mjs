// 출석 연속일수(!출석·!내정보·!출석랭킹)와 방송시간 안내(!방송시간) 테스트.
import test from 'node:test';
import assert from 'node:assert/strict';
import {Store,Engine,attendanceStreak} from '../core.mjs';

const DAY=86400000;
function setup(){
  const store=new Store();store.create('r','방');let now=Date.parse('2026-11-16T03:00:00Z'),n=0;
  const engine=new Engine(store,{now:()=>now});
  const say=(message,id='u')=>{now+=21000;return engine.handle('r',{id:`e${++n}`,message,user:{id,nickname:id}});};
  return {store,engine,say,advance:ms=>now+=ms,now:()=>now,room:()=>store.load('r')};
}

test('연속 출석은 하루씩 늘고 하루를 건너뛰면 1일부터 다시 시작하며 최고 기록은 남는다',()=>{
  const f=setup();f.say('!내정보 생성');
  assert.match(f.say('!출석').text,/복권 20장 지급 · 연속 1일/);
  assert.match(f.say('!출석').text,/이미 출석했습니다\. \(연속 1일\)/);
  f.advance(DAY);assert.match(f.say('!출석').text,/연속 2일/);
  f.advance(DAY);assert.match(f.say('!출석').text,/연속 3일/);
  f.advance(2*DAY);assert.match(f.say('!출석').text,/연속 1일/);
  const u=f.room().users.u;assert.equal(u.tickets,80);assert.equal(u.attendBest,3);
  assert.match(f.say('!내정보').text,/출석 연속 1일 \(최고 3일\)/);
});

test('연속 기록은 한국 시간 자정 기준으로 이어지고, 빠진 뒤에는 순위·내정보에서 0으로 본다',()=>{
  const f=setup();f.say('!내정보 생성');f.say('!출석');
  assert.equal(attendanceStreak(f.room().users.u,f.now()),1);
  assert.equal(attendanceStreak(f.room().users.u,f.now()+DAY),1,'어제 출석했으면 오늘 출석 전까지 유지');
  assert.equal(attendanceStreak(f.room().users.u,f.now()+2*DAY),0);
  f.advance(2*DAY);assert.match(f.say('!출석랭킹').text,/아직 출석 연속 기록이 없습니다/);
  assert.match(f.say('!내정보').text,/출석 연속 0일/);
});

test('!출석랭킹은 연속일수가 긴 순서로 보여 주고 이전에 출석한 기록이 없는 구버전 프로필도 1일로 시작한다',()=>{
  const f=setup();
  for(const id of ['a','b'])f.say('!내정보 생성',id);
  f.say('!출석','a');f.say('!출석','b');f.advance(DAY);f.say('!출석','a');
  const text=f.say('!출석랭킹','a').text;
  assert.match(text,/1\. a 2일/);assert.match(text,/2\. b 1일/);
  f.store.transaction('r',r=>{delete r.users.b.attendStreak;delete r.users.b.attendBest;});
  assert.match(f.say('!출석','b').text,/연속 2일/);
});

test('!방송시간은 방송 전·중·후 상태와 이번 방송·오늘·이번 달 시간을 안내하고 200자를 넘지 않는다',()=>{
  const f=setup();
  assert.match(f.say('!방송시간').text,/방송 중이 아니에요 \| 오늘 0분 \| 이번 달 0일 · 0분/);
  f.store.transaction('r',r=>{f.engine.liveStart(r,f.now());r.live=true;});
  f.advance(83*60000);f.store.transaction('r',r=>f.engine.liveMaintain(r,f.now()));
  const live=f.say('!방송시간').text;
  assert.match(live,/방송 중 · 이번 방송 1시간 2\d분/);assert.match(live,/오늘 1시간/);assert.ok([...live].length<=200);
  f.store.transaction('r',r=>{r.live=false;f.engine.liveEnd(r,f.now());});
  f.advance(60000);
  const done=f.say('!방송시간').text;
  assert.match(done,/방송 중이 아니에요 \| 오늘 1시간/);assert.match(done,/이번 달 1일/);
  assert.match(f.say('!방송시간 더').text,/사용법: !방송시간/);
  assert.match(f.say('!도움말').text,/!방송시간/);assert.match(f.say('!도움말').text,/!출석랭킹/);
});
