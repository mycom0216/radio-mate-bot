import assert from 'node:assert/strict';
import {buildGateway} from '../tools/build-start-gateway.mjs';
const {gateway}=await import('data:text/javascript;base64,'+Buffer.from(buildGateway()).toString('base64'));
import {builtInTracks,formatTime,readId3,fileMetadata} from '../public/music-library.mjs';
const env={RAILWAY_ORIGIN:'https://example.up.railway.app',RADIOMATE_PROXY_KEY:'a'.repeat(64)};
const fetchAsset=(path,method='GET',headers={})=>gateway(new Request('https://radiomate.invalid'+path,{method,headers}),env,()=>{throw Error('unexpected upstream');});
assert.equal(builtInTracks.length,200);
assert.equal(new Set(builtInTracks.map(t=>t.url)).size,200);
assert.equal(new Set(builtInTracks.map(t=>t.id)).size,200);
assert.equal(new Set(builtInTracks.map(t=>t.title)).size,200);
assert.equal(builtInTracks.filter(t=>t.originOnly).length,195);
for(const track of builtInTracks.filter(t=>!t.originOnly)){
 const head=await fetchAsset(track.url,'HEAD');
 assert.equal(head.status,200);
 assert.equal(head.headers.get('content-type'),'audio/mpeg');
 assert.equal(head.headers.get('accept-ranges'),'bytes');
 const bytes=await fetchAsset(track.url,'GET',{range:'bytes=0-127'});
 assert.equal(bytes.status,206);
 assert.equal((await bytes.arrayBuffer()).byteLength,128);
 const bad=await fetchAsset(track.url,'GET',{range:'bytes=99999999-'});
 assert.equal(bad.status,416);
}
for(const path of ['/start','/dj-guide.mjs','/dj-guide.css','/music-library.mjs']){
 const r=await fetchAsset(path);
 assert.equal(r.status,200);
 assert.ok((await r.text()).length>100);
}
assert.equal(formatTime(79.9),'1:19');
assert.equal(formatTime(3661),'1:01:01');
function frame(id,value){
 const data=Buffer.concat([Buffer.from([3]),Buffer.from(value,'utf8')]);
 const header=Buffer.alloc(10);header.write(id);header.writeUInt32BE(data.length,4);return Buffer.concat([header,data]);
}
const frames=Buffer.concat([frame('TIT2','실제 제목'),frame('TPE1','태그 가수')]);
const header=Buffer.from(['I'.charCodeAt(0),'D'.charCodeAt(0),'3'.charCodeAt(0),3,0,0,0,0,frames.length>>7,frames.length&127]);
const bytes=Buffer.concat([header,frames]);
assert.deepEqual(readId3(bytes),{title:'실제 제목',artist:'태그 가수'});
const file=new File([bytes],'filename.mp3',{type:'audio/mpeg'});
assert.deepEqual(await fileMetadata(file),{title:'실제 제목',artist:'태그 가수',kind:'내 음악'});
const unknown=new File([Buffer.alloc(16)],'local song.wav',{type:'audio/wav'});
assert.deepEqual(await fileMetadata(unknown),{title:'local song',artist:'',kind:'내 음악'});
console.log('PASS: 5 audio routes, HEAD and range playback, 4 UI assets, track metadata, time formatting and unknown-artist fallback');

const {MAX_LOCAL_TRACKS,MAX_TRACKS,PAGE_SIZE,libraryPage,shuffleIds,fileKey,isAudioFile}=await import('../public/music-library.mjs');
assert.equal(MAX_LOCAL_TRACKS,1000);
const synthetic=Array.from({length:1000},(_,i)=>({id:'local'+i,title:'Test '+String(i).padStart(4,'0'),artist:i%2?'TEST A':'TEST B',kind:'내 음악',blob:{size:1}}));
const all=[...builtInTracks,...synthetic];
assert.equal(all.length,MAX_TRACKS);
const first=libraryPage(all,{kind:'local',page:0});
assert.equal(first.total,1000);assert.equal(first.rows.length,PAGE_SIZE);assert.equal(first.pages,25);
const last=libraryPage(all,{kind:'local',page:24});assert.equal(last.rows.length,40);assert.equal(last.rows.at(-1).track.id,'local999');
const found=libraryPage(all,{query:'test 0999 test a'});assert.equal(found.total,1);assert.equal(found.rows[0].track.id,'local999');
assert.equal(libraryPage(all,{kind:'builtin'}).total,200);
assert.equal(MAX_TRACKS,1200);
const builtinFirst=libraryPage(all,{kind:'builtin',page:0});
assert.equal(builtinFirst.rows.length,40);assert.equal(builtinFirst.pages,5);
const builtinMiddle=libraryPage(all,{kind:'builtin',page:1});
assert.equal(builtinMiddle.rows.length,40);
const builtinThird=libraryPage(all,{kind:'builtin',page:2});
const builtinFourth=libraryPage(all,{kind:'builtin',page:3});
const builtinLast=libraryPage(all,{kind:'builtin',page:4});
assert.equal(builtinLast.rows.length,40);assert.equal(builtinLast.rows.at(-1).track.id,builtInTracks.at(-1).id);
assert.equal(new Set([...builtinFirst.rows,...builtinMiddle.rows,...builtinThird.rows,...builtinFourth.rows,...builtinLast.rows].map(r=>r.track.id)).size,200);
assert.equal(libraryPage(all,{kind:'builtin',query:'로파이'}).total,16);
assert.equal(libraryPage(all,{kind:'builtin',query:'별 내리는 겨울'}).total,1);
assert.equal(libraryPage(all,{kind:'local',page:999}).page,24);
assert.equal(libraryPage(all,{sort:'title',kind:'local'}).rows[0].track.id,'local0');
const shuffled=shuffleIds(all,'local999',()=>0.5);
assert.equal(shuffled.length,MAX_TRACKS-1);assert.equal(new Set(shuffled).size,MAX_TRACKS-1);assert.ok(!shuffled.includes('local999'));
assert.equal(fileKey('test.mp3',10,20),fileKey('test.mp3',10,20));
assert.ok(!isAudioFile(new File(['x'],'foo.pdf',{type:'application/pdf'})));
assert.ok(isAudioFile(new File(['x'],'foo.mp3',{type:'audio/mpeg'})));
console.log('PASS: 1,000 local-track catalog, 25-page pagination, filtering/sort, deduplication keys, and non-repeating shuffle');

const {memberDisplay}=await import('../public/portal.mjs');
for(const invalid of [null,{available:false,registeredDjs:3},{available:true,registeredDjs:-1},{available:true,registeredDjs:'1'},{available:true,registeredRooms:9}]){
  assert.equal(memberDisplay(invalid).value,'—');
}
assert.equal(memberDisplay({available:true,registeredDjs:0}).value,'0명');
assert.equal(memberDisplay({available:true,registeredDjs:1200}).value,'1,200명');
const request=new Request('https://radiomate.invalid/api/public/member-summary');
const result=await gateway(request,env,async req=>{
  assert.equal(new URL(req.url).pathname,'/api/public/member-summary');
  assert.equal(req.headers.get('authorization'),null);
  assert.equal(req.headers.get('x-radiomate-proxy'),env.RADIOMATE_PROXY_KEY);
  return Response.json({available:true,registeredDjs:2,checkedAt:123});
});
assert.deepEqual(await result.json(),{available:true,registeredDjs:2,checkedAt:123});
for(const path of ['/portal.mjs','/demo-dashboard.webp','/demo-mobile.webp','/demo-command.webp']){
  const res=await fetchAsset(path);
  assert.equal(res.status,200);assert.ok((await res.arrayBuffer()).byteLength>1000);
}
console.log('PASS: real-data-only membership status, aggregate-only source handling, UI module and three reviewed demo screenshots');

for(const track of builtInTracks.filter(t=>t.originOnly)){
 const response=await gateway(new Request('https://radiomate.invalid'+track.url,{headers:{range:'bytes=0-127'}}),env,async request=>{
   assert.equal(new URL(request.url).pathname,track.url);
   assert.equal(request.headers.get('range'),'bytes=0-127');
   assert.equal(request.headers.get('x-radiomate-proxy'),env.RADIOMATE_PROXY_KEY);
   return new Response(new Uint8Array(128),{status:206,headers:{'Content-Type':'audio/mpeg','Content-Range':'bytes 0-127/256','Accept-Ranges':'bytes'}});
 });
 assert.equal(response.status,206);assert.equal((await response.arrayBuffer()).byteLength,128);
}
console.log('PASS: 195 origin-backed music URLs, request forwarding and byte ranges');
