import test from 'node:test';
import assert from 'node:assert/strict';
import {levelProgress,commandWait,suppressionMessage,parseTestHistory,sharedSettingsAction} from '../public/studio-state.mjs';

test('테스트 창도 명령별 대기 시간과 게임 변경 잠금을 반영한다',()=>{
  const room={lastResponse:28000,settings:{responseGap:2,cooldown:20,gameCooldowns:{fishing:0,dice:10,odd:5}},
    users:{u:{lastCommand:27000,lastKeepCommand:29250,gameTimes:{dice:25200,odd:26000}}}};
  const wait=message=>commandWait(room,'u',false,30000,message);
  assert.equal(wait('!출석'),17);assert.equal(wait('!낚시'),0);
  assert.equal(wait('!주사위 100'),6);assert.equal(wait('!주사위 on'),17);
  assert.equal(wait('!홀 10'),1);assert.equal(wait('!짝 10'),1);
  assert.equal(wait('!킵'),1);assert.equal(wait('!보상함'),1);
  assert.match(suppressionMessage({suppressed:'disabled'},true),/DJ에게/);
});

test('shared settings refresh across devices without replacing drafts or focused controls',()=>{
 const current={id:'dj',name:'Radio',settingsRevision:1,settings:{quiet:false,cooldown:20}},next={...current,settingsRevision:2,settings:{quiet:true,cooldown:5}};
 assert.equal(sharedSettingsAction(current,next),'reload');assert.equal(sharedSettingsAction(current,next,{dirty:true}),'conflict');assert.equal(sharedSettingsAction(current,next,{editing:true}),'defer');assert.equal(sharedSettingsAction(current,next,{busy:true}),'defer');
 assert.equal(sharedSettingsAction(current,structuredClone(current)),'none');
 assert.equal(sharedSettingsAction(current,{...current,settings:{...current.settings,quiet:true}}),'reload','chat-command changes without a revision must also synchronize');
 assert.equal(sharedSettingsAction(current,{...current,name:'New radio'}),'reload');
 assert.equal(current.settings.quiet,false,'the local draft object must not be mutated');
});
test('level progress handles level boundaries and large safe balances',()=>{
  assert.deepEqual(levelProgress(100,100),{level:2,current:0,required:100,remaining:100,percent:0});
  assert.equal(levelProgress(199,100).remaining,1);assert.equal(levelProgress(199,100).percent,99);
  assert.ok(Number.isSafeInteger(levelProgress(Number.MAX_SAFE_INTEGER,10000).level));
  assert.throws(()=>levelProgress(-1,100));assert.throws(()=>levelProgress(1,0));
});
test('readiness uses both cooldown clocks, rounds up, and permits DJ testing',()=>{
  const room={users:{u:{lastCommand:10000}},lastResponse:29000,settings:{cooldown:20,responseGap:3}};
  assert.equal(commandWait(room,'u',false,30000),2);assert.equal(commandWait(room,'guest',false,30001),2);
  assert.equal(commandWait(room,'u',true,30000),0);assert.equal(commandWait(room,'u',false,32000),0);
  assert.equal(commandWait(room,'constructor',false,32000),0);
  assert.match(suppressionMessage({suppressed:'cooldown',retryAfterMs:19001}),/20초/);
  assert.match(suppressionMessage({suppressed:'quiet'}),/조용 모드/);
  assert.match(suppressionMessage({suppressed:'disabled'}),/청취자도/);
});
test('saved test history tolerates malformed data and bounds restored input',()=>{
  assert.equal(parseTestHistory('bad'),null);assert.equal(parseTestHistory('null'),null);
  const result=parseTestHistory(JSON.stringify({chats:[null,...Array.from({length:101},()=>({text:'x'.repeat(3000),bot:'true'}))],identity:{user:'u',name:'팬',dj:false}}));
  assert.equal(result.chats.length,100);assert.equal(result.chats[0].text.length,2000);assert.equal(result.chats[0].bot,false);assert.equal(result.identity.dj,false);
});
