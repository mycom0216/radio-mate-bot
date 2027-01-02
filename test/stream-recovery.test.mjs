import test from 'node:test';
import assert from 'node:assert/strict';
import {Store,Engine} from '../core.mjs';
import {Spoon} from '../spoon.mjs';

test('separate DJ streams survive malformed events and stop on duplicate connection',async t=>{
  const store=new Store();
  const spoon=new Spoon(store,new Engine(store),{TOKEN_KEY:'11'.repeat(32)});
  const seen=[];
  try{
    for(const room of ['a','b'])store.create(room,room);
    spoon.access=async room=>room;
    spoon.ensureFollow=async()=>{};
    spoon.runChatEvent=async(room,data)=>{seen.push([room,data.message]);};
    t.mock.method(globalThis,'fetch',async(_url,options)=>{
      const room=options.headers.Authorization.slice('Bearer '.length);
      const chat={user:{id:'listener-'+room,nickname:'청취자'},message:'!도움말',sentTime:Date.now()};
      return new Response(': keepalive\n\ndata: broken\n\nevent: chat\ndata: {}\n\n'
        +'id: '+room+'\nevent: chat\ndata: '+JSON.stringify(chat)+'\n\n'
        +'event: end\ndata: {"reason":"DUPLICATE_CONNECTION"}\n\n',
        {headers:{'Content-Type':'text/event-stream'}});
    });
    const loops=['a','b'].map(room=>{
      const controller=new AbortController();spoon.running.set(room,controller);
      return spoon.loop(room,controller);
    });
    await Promise.all(loops);
    assert.deepEqual(seen.sort(),[['a','!도움말'],['b','!도움말']]);
    for(const room of ['a','b']){
      assert.equal(spoon.connectionInfo(room).phase,'replaced');
      assert.equal(store.load(room).live,false);
      assert.equal(spoon.running.has(room),false);
      assert.equal(store.logs(room).filter(x=>x.type==='stream-invalid-event').length,1);
    }
  }finally{for(const room of ['a','b'])spoon.stop(room);store.db.close();}
});
