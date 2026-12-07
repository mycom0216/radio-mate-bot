import test from 'node:test';
import assert from 'node:assert/strict';
import {Engine,Store} from '../core.mjs';

test('overall affinity shows the room total and all ranked listeners across pages',t=>{
 const store=new Store();
 t.after(()=>store.db.close());
 store.create('dj','방송');
 store.create('other','다른 방송');
 let now=Date.UTC(2026,11,8),sequence=0;
 const engine=new Engine(store,{now:()=>now});
 const say=(room,id,name,message)=>engine.handle(room,{id:'msg-'+(++sequence),user:{id,nickname:name},message});
 for(let i=1;i<=12;i++){
  const id='fan'+i,name='테스트청취자'+String(i).padStart(2,'0');
  now+=31_000;say('dj',id,name,'!내정보 생성');
  store.transaction('dj',r=>{r.users[id].listeningMs=i*60_000;r.users[id].chatAffinityPoints=0;});
 }
 now+=31_000;say('other','stranger','다른방손님','!내정보 생성');
 now+=31_000;
 const first=say('dj','dj','DJ','!전체 애청지수').text;
 assert.match(first,/전체 애청지수 · 78점/);
 assert.match(first,/1\. 테스트청취자12 12점/);
 assert.match(first,/다음: !전체 애청지수 2/);
 const pages=[first];
 for(let page=2;pages.at(-1).includes('다음:');page++){
  now+=31_000;pages.push(say('dj','dj','DJ','!전체 애청지수 '+page).text);
 }
 assert.ok(pages.every(page=>[...page].length<=200));
 assert.match(pages.at(-1),/12\. 테스트청취자01 1점/);
 assert.doesNotMatch(pages.join(' '),/다른방손님/);
 now+=31_000;assert.match(say('dj','dj','DJ','!전체 애청지수 0').text,/사용법/);
});
