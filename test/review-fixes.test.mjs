// 코드 점검에서 찾은 결함의 회귀 테스트: 방 주인 DJ 판정, 오래된 곡 선택, 킵 기록 상한, 청취자 삭제 흔적, 백업 누락 파일.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store,Engine,defaults} from '../core.mjs';
import {deleteListener} from '../privacy.mjs';

function setup(){
  const store=new Store();store.create('own','방');let now=Date.parse('2026-11-16T00:00:00Z'),n=0,draw=999999;
  const engine=new Engine(store,{now:()=>now,int:()=>draw});
  const say=(message,{id='fan',name='팬',isDj,delivery}={})=>{now+=21000;return engine.handle('own',{id:`e-${++n}`,message,user:{id,nickname:name},...(isDj===undefined?{}:{isDj}),...(delivery?{delivery:true}:{})});};
  return {store,engine,say,room:()=>store.load('own'),draw:v=>draw=v};
}

test('방 주인이 보낸 delivery 이벤트는 isDj 필드가 없어도 DJ 전용 명령을 쓸 수 있다',()=>{
  const f=setup();f.say('!내정보 생성');f.say('!신청곡 가수 - 곡');assert.equal(f.room().songs.length,1);
  assert.match(f.say('!삭제 1',{id:'fan'}).text,/DJ 전용/);
  const owner={id:'own',name:'DJ',delivery:true};
  const reply=f.say('!삭제 1',owner);assert.doesNotMatch(reply.text,/DJ 전용/);
  // 다른 사용자가 delivery 값만 붙여서 DJ 행세를 할 수는 없다.
  assert.match(f.say('!삭제 1',{id:'other',delivery:true}).text,/DJ 전용/);
});

test('신청 취소로 사라진 곡이 선택돼 있어도 !재생은 오류 없이 처리된다',()=>{
  const f=setup();f.say('!내정보 생성');f.say('!신청곡 가수 - 곡');
  f.say('!다음곡',{id:'dj',isDj:true});assert.ok(f.room().songSelection);
  f.say('!신청취소');assert.equal(f.room().songs.length,0);assert.equal(f.room().songSelection,undefined);
  assert.doesNotThrow(()=>f.say('!재생',{id:'dj',isDj:true}));
});

test('꽝 기록은 100개까지만 보관하고 사용 완료 기록은 지우지 않는다',()=>{
  const f=setup();f.say('!내정보 생성');
  const settings=defaults();settings.roulette=true;settings.rouletteRewards=[{id:'win',name:'노래',weight:1,miss:false},{id:'miss',name:'꽝',weight:1,miss:true}];
  f.store.transaction('own',r=>{r.settings=settings;r.users.fan.keepHistory=[{id:'used-1',text:'사용',kind:'used',time:1,actor:'fan'}];});
  for(let i=0;i<130;i++)f.say('!룰렛');
  const history=f.room().users.fan.keepHistory;
  assert.equal(history.filter(k=>k.kind==='miss').length,100);
  assert.equal(history.filter(k=>k.kind==='used').length,1);
});

test('청취자 삭제는 접속 기록과 대결 참가 기록에서도 ID를 지운다',()=>{
  // '팬'은 기본 새 팬 인사 문구에도 등장한다. 실제로 지울 청취자의 고유 닉네임을 검사한다.
  const f=setup();f.say('!내정보 생성',{name:'초록별_1287'});
  f.store.transaction('own',r=>{r.seen={fan:{id:'fan',nickname:'초록별_1287'},keep:{id:'keep',nickname:'남음'}};r.battle={id:'b',status:'open',participants:{fan:{name:'초록별_1287',total:5},keep:{name:'남음',total:3}}};r.lastBattle={ranking:[{id:'fan',name:'초록별_1287',total:5},{id:'keep',name:'남음',total:3}]};});
  assert.match(JSON.stringify(f.room()),/초록별_1287/);
  deleteListener(f.store,'own','fan');
  const r=f.room();
  assert.equal(r.seen.fan,undefined);assert.ok(r.seen.keep);
  assert.equal(r.battle.participants.fan,undefined);assert.ok(r.battle.participants.keep);
  assert.deepEqual(r.lastBattle.ranking.map(x=>x.id),['keep']);
  assert.ok(!JSON.stringify(r).includes('초록별_1287'));
});

test('전체 백업은 이미 지워진 음성 파일 때문에 실패하지 않는다',async()=>{
  const {fullBackup}=await import('../backup.mjs');
  const dir=mkdtempSync(join(tmpdir(),'rm-backup-')),out=join(dir,'out.rmbak');
  try{
    mkdirSync(join(dir,'voice'));
    const {DatabaseSync}=await import('node:sqlite');
    const db=new DatabaseSync(join(dir,'studio.sqlite'));
    db.exec("CREATE TABLE voice_cards(id TEXT PRIMARY KEY, room TEXT)");
    db.prepare('INSERT INTO voice_cards VALUES (?,?)').run('00000000-0000-0000-0000-000000000001','r');
    db.close();
    const result=fullBackup(dir,out,'a'.repeat(64),{allowOwnServer:true});
    assert.equal(result.files,1);assert.ok(existsSync(out));
  }finally{rmSync(dir,{recursive:true,force:true});}
});
