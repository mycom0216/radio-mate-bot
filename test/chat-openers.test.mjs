import test from 'node:test';
import assert from 'node:assert/strict';
import {defaults, Engine, Store, validateSettings} from '../core.mjs';
import {Spoon} from '../spoon.mjs';

test('a quiet live room gets an opener, then both the DJ and listeners can answer with context',async t=>{
 const store=new Store();
 t.after(()=>store.db.close());
 let now=Date.UTC(2026,11,8);
 t.mock.method(Date,'now',()=>now);
 const engine=new Engine(store,{now:()=>now,int:min=>min}),spoon=new Spoon(store,engine,{});
 const replies=[],sent=[];
 engine.lifestyle={converse:async (text,context)=>{
  replies.push({text,opener:context.opener,isDj:context.isDj});return {text:'같이 듣기 좋은 주제네요.'};
 }};
 spoon.sendDetailed=async(id,text)=>{sent.push({id,text});return {kind:'sent'};};
 store.create('dj','방송');
 store.transaction('dj',r=>Object.assign(r.settings,{
  chatOpenerEnabled:true,chatOpenerMinutes:2,chatMode:'call',quiet:false,introEnabled:false
 }));
 spoon.setLive('dj',true);
 const tick=async()=>{await spoon.tick();await new Promise(resolve=>setImmediate(resolve));};
 await tick();
 now+=59_999;
 await tick();
 assert.equal(sent.length,0,'첫 말은 방송 연결 후 채팅이 1분 조용할 때');
 now++;
 await tick();
 assert.equal(sent.length,1);
 const opener=sent[0].text;
 assert.match(opener,/DJ님.*어떤 분위기/);
 const say=(id,user,message)=>engine.handleAsync('dj',{id,user:{id:user,nickname:user},message,delivery:true});
 assert.equal((await say('echo','dj',opener)).text,null);
 assert.equal((await say('dj-reply','dj','오늘은 재즈로 가볼게요')).text,'같이 듣기 좋은 주제네요.');
 assert.equal((await say('fan-reply','fan','저는 잔잔한 음악이 좋아요')).text,'같이 듣기 좋은 주제네요.');
 assert.deepEqual(replies.map(reply=>[reply.opener,reply.isDj]),[[opener,true],[opener,false]]);
 now+=90_000;
 assert.equal(engine.conversation.recentOpener('dj',store.load('dj').settings,now),'');
 store.transaction('dj',r=>{r.settings.quiet=true;});
 now+=180_000;
 await tick();
 assert.equal(sent.length,1);
 spoon.setLive('dj',false);
 assert.equal(engine.conversation.openers.size,0);
});

test('a queued question is cancelled if someone speaks before it is sent',async t=>{
 const store=new Store();t.after(()=>store.db.close());
 const now=Date.now(),engine=new Engine(store,{now:()=>now,int:min=>min}),spoon=new Spoon(store,engine,{});
 store.create('dj','방송');
 store.transaction('dj',r=>{r.live=true;r.settings.chatOpenerEnabled=true;});
 engine.conversation.noteActivity('dj',now);
 spoon.sendDetailed=async()=>assert.fail('stale opener must not be sent');
 spoon.outbox.enqueue('dj','chat-opener:stale','기존 질문',now-1000);
 await spoon.outbox.flush('dj',(text,row)=>spoon.deliverOutbox('dj',text,row),now);
 assert.equal(spoon.outbox.list('dj')[0].status,'cancelled');
});

test('opener settings default to on every minute even when nobody talks to the bot, and accept a bounded idle interval',()=>{
 const settings=defaults();
 delete settings.chatOpenerEnabled;
 delete settings.chatOpenerMinutes;
 validateSettings(settings);
 assert.equal(settings.chatOpenerEnabled,true);
 assert.equal(settings.chatOpenerMinutes,1);
 assert.equal(settings.chatOpenerJoin,true);
 assert.throws(()=>validateSettings({...settings,chatOpenerMinutes:0}),/1~30/);
 assert.throws(()=>validateSettings({...settings,chatOpenerMinutes:31}),/1~30/);
});

test('in a busy chat where nobody talks to the bot, it calls a recent listener by name and is not cancelled by chatter',async t=>{
 const store=new Store();t.after(()=>store.db.close());
 let now=Date.UTC(2026,11,8,12);
 t.mock.method(Date,'now',()=>now);
 const engine=new Engine(store,{now:()=>now,int:min=>min}),spoon=new Spoon(store,engine,{});
 const sent=[];
 spoon.sendDetailed=async(id,text)=>{sent.push(text);return {kind:'sent'};};
 store.create('dj','방송');
 store.transaction('dj',r=>Object.assign(r.settings,{chatOpenerEnabled:true,chatOpenerMinutes:2,chatOpenerJoin:true,chatMode:'all',quiet:false,introEnabled:false}));
 spoon.setLive('dj',true);
 const conv=engine.conversation;
 const chatter=()=>{conv.noteActivity('dj',now);conv.noteSpeaker('dj','fan','하늘',now);};
 const tick=async()=>{await spoon.tick();await new Promise(resolve=>setImmediate(resolve));};
 store.transaction('dj',r=>{r.lastResponse=now;});
 // 채팅은 30초마다 계속 오가지만 봇은 말이 없음
 now+=30_000;chatter();await tick();
 assert.equal(sent.length,0,'봇이 말한 지 1분이 안 됐으면 기다림 (첫 말은 1분, 그다음은 설정 간격)');
 now+=30_000;chatter();await tick();
 assert.equal(sent.length,1);
 assert.match(sent[0],/^하늘님/);
 // 봇이 방금 말했으니 2분 동안은 다시 끼어들지 않음
 for(let i=0;i<3;i++){now+=30_000;chatter();await tick();}
 assert.equal(sent.length,1);
 // 봇이 누군가에게 답하고 있으면(최근 응답) 끼어들지 않음
 now+=30_000;chatter();store.transaction('dj',r=>{r.lastResponse=now-10_000;});await tick();
 assert.equal(sent.length,1);
});

test('busy-chat opener: with only the DJ chatting it talks to the DJ by name',()=>{
 const store=new Store();
 try{
  const engine=new Engine(store,{int:min=>min});let now=Date.UTC(2026,11,8,12);
  const room={id:'dj',live:true,lastResponse:0,djProfile:{nickname:'달빛'},settings:{chatOpenerEnabled:true,chatOpenerMinutes:2,chatMode:'all',quiet:false,chatOpenerJoin:true}};
  const conv=engine.conversation;
  conv.noteActivity('dj',now);
  now+=60_000;conv.noteActivity('dj',now);
  assert.match(conv.takeOpener(room,now),/^달빛님, /);
  room.settings.chatOpenerJoin=false;now+=120_000;conv.noteActivity('dj',now);
  assert.equal(conv.takeOpener(room,now),null,'끼어들기를 끄면 채팅 중에는 기다림');
 }finally{store.db.close();}
});
