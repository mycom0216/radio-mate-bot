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
 now+=119_999;
 await tick();
 assert.equal(sent.length,0);
 engine.conversation.noteActivity('dj',now);
 now+=119_999;
 await tick();
 assert.equal(sent.length,0);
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

test('opener settings default to on every 3 minutes and accept a bounded idle interval',()=>{
 const settings=defaults();
 delete settings.chatOpenerEnabled;
 delete settings.chatOpenerMinutes;
 validateSettings(settings);
 assert.equal(settings.chatOpenerEnabled,true);
 assert.equal(settings.chatOpenerMinutes,3);
 assert.throws(()=>validateSettings({...settings,chatOpenerMinutes:1}),/2~30/);
});
