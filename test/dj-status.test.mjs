// DJ 상태(자리비움·화장실·통화 중 등) 알림 기능을 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {Store,Engine} from '../core.mjs';

function setup(){
  const store=new Store();store.create('a','A');store.create('b','B');let time=Date.parse('2026-12-08T00:00:00Z'),n=0;
  const engine=new Engine(store,{now:()=>time});
  const send=(message,{dj=false,room='a',user='u'}={})=>{time+=21000;return engine.handle(room,{id:`e-${++n}`,message,isDj:dj,user:{id:dj?'dj':user,nickname:dj?'디제이':'팬'}});};
  return {store,send,advance:ms=>time+=ms};
}

test('DJ sets a status with a shortcut or free text and listeners can ask for it',()=>{
  const f=setup();
  assert.equal(f.send('!상태').text,'DJ는 지금 방송 중입니다.');
  assert.match(f.send('!화장실',{dj:true}).text,/^DJ 상태: 화장실 · 잠시만 기다려 주세요!/);
  f.advance(5*60000);
  assert.match(f.send('!상태').text,/^DJ 상태: 화장실 \(5분 전부터\)$/);
  // 청취자가 상태 이름을 입력해도 상태를 바꾸지 않고 지금 상태만 알려 줍니다.
  assert.match(f.send('!통화중',{user:'v'}).text,/^DJ 상태: 화장실/);
  assert.equal(f.store.load('a').djStatus.text,'화장실');
  // 다른 방송에는 영향이 없습니다.
  assert.equal(f.send('!상태',{room:'b'}).text,'DJ는 지금 방송 중입니다.');
  assert.match(f.send('!상태 편의점 다녀올게요',{dj:true}).text,/DJ 상태: 편의점 다녀올게요/);
  assert.match(f.send('!통화중',{dj:true}).text,/DJ 상태: 통화 중/);
  assert.match(f.send('!일중',{dj:true}).text,/DJ 상태: 일하는 중/);
});

test('DJ returns with !복귀 or !상태 해제, and stale statuses expire',()=>{
  const f=setup();
  f.send('!자리비움',{dj:true});f.advance(90*60000);
  assert.match(f.send('!복귀',{dj:true}).text,/^DJ 복귀했습니다! \(자리비움 · 1시간 3\d분\)$/);
  assert.equal(f.store.load('a').djStatus,undefined);
  assert.equal(f.send('!상태').text,'DJ는 지금 방송 중입니다.');
  assert.match(f.send('!복귀',{dj:true}).text,/설정된 DJ 상태가 없습니다/);
  f.send('!식사중',{dj:true});
  assert.match(f.send('!상태 해제',{dj:true}).text,/DJ 복귀했습니다! \(식사 중/);
  f.send('!화장실',{dj:true});f.advance(13*3600000);
  assert.equal(f.send('!상태').text,'DJ는 지금 방송 중입니다.','12시간이 지난 상태는 표시하지 않습니다.');
});

test('status works in quiet mode, rejects long text, and listeners cannot change it',()=>{
  const f=setup();
  f.store.transaction('a',r=>{r.settings.quiet=true;});
  assert.match(f.send('!화장실',{dj:true}).text,/DJ 상태: 화장실/);
  assert.match(f.send('!상태').text,/DJ 상태: 화장실/);
  assert.match(f.send('!상태 '+'가'.repeat(31),{dj:true}).text,/30자 이내/);
  f.send('!상태 다른 상태');f.send('!복귀');
  assert.equal(f.store.load('a').djStatus.text,'화장실');
});
