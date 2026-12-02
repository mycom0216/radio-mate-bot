// 묵찌빠: 가위바위보로 공격권을 정하고 묵·찌·빠로 이어가는 게임(가위바위보 ON/OFF 설정을 그대로 따른다).
import test from 'node:test';
import assert from 'node:assert/strict';
import {Store,Engine} from '../core.mjs';

function setup(){
  const store=new Store();store.create('r','방');let now=Date.parse('2026-11-16T03:00:00Z'),n=0,pick=0;
  const engine=new Engine(store,{now:()=>now,int:()=>pick});
  const say=(message,id='u')=>{now+=21000;return engine.handle('r',{id:`e${++n}`,message,user:{id,nickname:id}});};
  say('!내정보 생성');
  return {store,engine,say,bot:v=>pick=v,advance:ms=>now+=ms,room:()=>store.load('r')};
}

test('가위바위보가 꺼져 있으면 묵찌빠도 꺼져 있다',()=>{
  const f=setup();assert.match(f.say('!묵찌빠 가위').text,/꺼져 있습니다/);
});

test('가위바위보 승리 → 공격권 → 같은 것을 내면 공격 성공으로 승리',()=>{
  const f=setup();f.store.transaction('r',r=>{r.settings.rps=true;});
  assert.match(f.say('!묵찌빠 묵').text,/사용법: !묵찌빠 가위\/바위\/보/);
  f.bot(0); // 봇: 가위 / 묵(0)
  assert.match(f.say('!묵찌빠 바위').text,/승리! 공격권은 당신/);
  assert.equal(f.room().users.u.mjp.attacker,'user');
  assert.match(f.say('!묵찌빠 가위').text,/사용법: !묵찌빠 묵\/찌\/빠 \(지금 당신의 공격권\)/);
  assert.match(f.say('!묵찌빠 빠').text,/봇: 묵 → 당신이 공격권! \(1\/10\)/); // 빠가 묵을 이긴다
  f.bot(2);assert.match(f.say('!묵찌빠 빠').text,/같아요! 공격 성공, 당신의 승리/);
  assert.equal(f.room().users.u.mjp,undefined);
});

test('봇이 공격권을 잡았을 때 같은 것을 내면 패배하고, 다르면 이긴 쪽이 공격권을 가져간다',()=>{
  const f=setup();f.store.transaction('r',r=>{r.settings.rps=true;});
  f.bot(2); // 봇: 보
  assert.match(f.say('!묵찌빠 바위').text,/패배… 봇이 공격권/);
  assert.match(f.say('!묵찌빠 찌').text,/봇: 빠 → 당신이 공격권/); // 찌가 빠를 이긴다
  f.bot(1);assert.match(f.say('!묵찌빠 빠').text,/봇: 찌 → 봇이 공격권/); // 찌가 빠를 이긴다
  f.bot(1);assert.match(f.say('!묵찌빠 찌').text,/같아요! 봇의 공격 성공, 패배/);
});

test('비기면 다시 시작하고, 10판 안에 승부가 안 나면 무승부이며 10분이 지나면 새로 시작한다',()=>{
  const f=setup();f.store.transaction('r',r=>{r.settings.rps=true;});
  f.bot(1);assert.match(f.say('!묵찌빠 바위').text,/비겼어요/);assert.equal(f.room().users.u.mjp,undefined);
  f.bot(0);f.say('!묵찌빠 바위'); // 승리, 공격권
  let last;for(let i=0;i<10;i++){f.bot(0);last=f.say('!묵찌빠 빠').text;} // 빠 vs 묵 → 계속 이김
  assert.match(last,/10판 동안 승부가 안 났어요\. 무승부/);assert.equal(f.room().users.u.mjp,undefined);
  f.bot(0);f.say('!묵찌빠 바위');f.advance(11*60000);
  assert.match(f.say('!묵찌빠 묵').text,/사용법: !묵찌빠 가위\/바위\/보/);
});

test('기존 가위바위보는 그대로이고 묵찌빠는 도움말 2쪽과 조용 모드에서도 일관된다',()=>{
  const f=setup();f.store.transaction('r',r=>{r.settings.rps=true;});
  f.bot(0);assert.match(f.say('!가위바위보 바위').text,/승리/);
  assert.match(f.say('!도움말 2').text,/!묵찌빠/);assert.ok([...f.say('!도움말 2').text].length<=200);
  f.store.transaction('r',r=>{r.settings.quiet=true;});assert.equal(f.say('!묵찌빠 가위').text,null);
});
