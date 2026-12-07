import test from 'node:test';
import assert from 'node:assert/strict';
import {MusicLinkResolver,metaContent} from '../music-links.mjs';
import {musicPlatform,parseSongRequest} from '../public/song-utils.mjs';
import {Store,Engine} from '../core.mjs';

const page=(body,status=200,headers={})=>({status,ok:status>=200&&status<300,headers:{get:k=>headers[k.toLowerCase()]??null},text:async()=>body});
function fakeFetch(routes){const calls=[];const fetcher=async url=>{calls.push(url);const hit=Object.entries(routes).find(([k])=>url.startsWith(k));if(!hit)throw Error('unexpected '+url);return typeof hit[1]==='function'?hit[1](url):hit[1];};fetcher.calls=calls;return fetcher;}

test('music platform detection accepts only HTTPS links from known services',()=>{
 assert.equal(musicPlatform('https://www.melon.com/song/detail.htm?songId=36382580'),'melon');
 assert.equal(musicPlatform('https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC'),'spotify');
 assert.equal(musicPlatform('https://music.apple.com/kr/album/x/1?i=2'),'apple');
 assert.equal(musicPlatform('https://music.bugs.co.kr/track/6215338'),'bugs');
 assert.equal(musicPlatform('http://www.melon.com/song/detail.htm?songId=1'),null);
 assert.equal(musicPlatform('https://melon.com.evil.example/song'),null);
 assert.equal(musicPlatform('https://user:pw@open.spotify.com/track/x'),null);
});

test('unresolved music links ask for an artist and title instead of rejecting as non-YouTube',()=>{
 assert.throws(()=>parseSongRequest('https://www.melon.com/song/detail.htm?songId=1'),/멜론 링크에서 곡 정보를 읽지 못했습니다.*가수 - 제목/);
 assert.throws(()=>parseSongRequest('https://example.com/song'),/YouTube·멜론·스포티파이·애플뮤직/);
 assert.deepEqual(parseSongRequest('https://youtu.be/M7lc1UVf-VE 가수 - 제목'),{title:'가수 - 제목',videoId:'M7lc1UVf-VE'});
});

test('melon og:title "제목 - 가수" becomes "가수 - 제목" and entities are decoded',async()=>{
 const fetcher=fakeFetch({'https://www.melon.com/song/detail.htm':page('<meta property="og:title" content="헤어지자 말해요 - 박재정"><meta property="og:url" content="http://www.melon.com/song/detail.htm?songId=36382580">')});
 const r=new MusicLinkResolver({fetcher});
 assert.deepEqual(await r.resolve('https://www.melon.com/song/detail.htm?songId=36382580'),{platform:'melon',title:'박재정 - 헤어지자 말해요'});
 await r.resolve('https://www.melon.com/song/detail.htm?songId=36382580');assert.equal(fetcher.calls.length,1,'cached');
 assert.equal(metaContent('<meta property="og:title" content="Dear YES&gt;&lt;NO / May\\\'n">','og:title'),"Dear YES><NO / May'n");
});

test('short links follow redirects only inside the same service',async()=>{
 const ok=fakeFetch({'https://m2.melon.com/':page('',302,{location:'https://www.melon.com/song/detail.htm?songId=7'}),'https://www.melon.com/':page('<meta property="og:title" content="곡 - 가수">')});
 assert.equal((await new MusicLinkResolver({fetcher:ok}).resolve('https://m2.melon.com/song/detail.htm?songId=7')).title,'가수 - 곡');
 const evil=fakeFetch({'https://kko.to/':page('',302,{location:'http://127.0.0.1:4395/admin'})});
 await assert.rejects(new MusicLinkResolver({fetcher:evil}).resolve('https://kko.to/abc'),/음원 서비스 밖/);
 assert.deepEqual(evil.calls,['https://kko.to/abc']);
});

test('spotify uses oEmbed title and embed artists; apple uses iTunes lookup by track id',async()=>{
 const fetcher=fakeFetch({
  'https://open.spotify.com/oembed':page(JSON.stringify({title:'Never Gonna Give You Up'})),
  'https://open.spotify.com/embed/track/':page('..."artists":[{"name":"Rick Astley","uri":"x"}]...'),
  'https://itunes.apple.com/lookup?id=1624945512&country=kr':page(JSON.stringify({results:[{wrapperType:'track',kind:'song',artistName:'아이유',trackName:'좋은 날'}]})),
 });
 const r=new MusicLinkResolver({fetcher});
 assert.equal((await r.resolve('https://open.spotify.com/intl-ko/track/4uLU6hMCjMI75M1A2tKUQC?si=abc')).title,'Rick Astley - Never Gonna Give You Up');
 assert.equal((await r.resolve('https://music.apple.com/kr/album/x/1624945500?i=1624945512')).title,'아이유 - 좋은 날');
 await assert.rejects(r.resolve('https://music.apple.com/kr/playlist/x/pl.123'),/애플뮤직 곡 링크/);
});

test('chat !신청곡 with a music link queues "artist - title" with the YouTube video found for it',async()=>{
 const store=new Store();store.create('room','Room');const engine=new Engine(store);let seq=0,clock=Date.now();engine.now=()=>clock+=60000;
 for(const id of ['l1','l2','l3'])engine.handle('room',{id:'p-'+id,user:{id,nickname:id},message:'!내정보'});
 const searched=[];engine.resolveMusicLink=async url=>({platform:'melon',title:'박재정 - 헤어지자 말해요'});engine.searchSong=async q=>{searched.push(q);return 'M7lc1UVf-VE';};
 const out=await engine.handleAsync('room',{id:'m'+ ++seq,user:{id:'l1',nickname:'청취자'},delivery:true,message:'!신청곡 https://www.melon.com/song/detail.htm?songId=36382580'});
 assert.match(out.text,/신청 완료: 박재정 - 헤어지자 말해요/);assert.deepEqual(searched,['박재정 - 헤어지자 말해요']);
 const song=store.load('room').songs.at(-1);assert.equal(song.title,'박재정 - 헤어지자 말해요');assert.equal(song.videoId,'M7lc1UVf-VE');
 // 검색 키가 없어도 제목으로 접수하고, 곡 정보를 못 읽으면 다시 신청하는 방법을 안내합니다.
 engine.searchSong=async()=>{throw Error('no key');};engine.resolveMusicLink=async url=>({platform:'spotify',title:'Rick Astley - Never Gonna Give You Up'});
 await engine.handleAsync('room',{id:'m'+ ++seq,user:{id:'l2',nickname:'청취자2'},delivery:true,message:'!신청곡 https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC'});
 assert.equal(store.load('room').songs.at(-1).title,'Rick Astley - Never Gonna Give You Up');assert.equal(store.load('room').songs.at(-1).videoId,null);
 engine.resolveMusicLink=async()=>{throw Error('down');};
 const failed=await engine.handleAsync('room',{id:'m'+ ++seq,user:{id:'l3',nickname:'청취자3'},delivery:true,message:'!신청곡 https://music.apple.com/kr/song/x/1'});
 assert.match(failed.text,/애플뮤직 링크에서 곡 정보를 읽지 못했습니다/);
});
