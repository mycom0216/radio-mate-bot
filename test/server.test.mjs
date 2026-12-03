import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
test('HTTP login, CSRF, settings, DJ grant, backup ownership and logout',{timeout:30000},async()=>{
  const data=mkdtempSync(join(tmpdir(),'spoon-studio-test-'));
  const proc=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,HOST:'127.0.0.1',PORT:'0',DATA_DIR:data,NODE_ENV:'development',SPOON_CLIENT_ID:'',SPOON_CLIENT_SECRET:'',OPENAI_API_KEY:'',NAVER_CLIENT_ID:'',NAVER_CLIENT_SECRET:''},stdio:['ignore','pipe','pipe']});
  try{
    const address=await new Promise((resolve,reject)=>{let text='';const timer=setTimeout(()=>reject(Error('server start timeout')),10000);proc.stdout.on('data',chunk=>{text+=chunk;const m=text.match(/http:\/\/127\.0\.0\.1:\d+/);if(m){clearTimeout(timer);resolve(m[0]);}});proc.on('exit',c=>{clearTimeout(timer);reject(Error(`server exited ${c}`));});});
    let res=await fetch(address+'/api/room');assert.equal(res.status,401);
    res=await fetch(address+'/');assert.equal(res.status,200);assert.match(await res.text(),/Spoon Studio/);
    assert.match(res.headers.get('content-security-policy'),/script-src 'self'/);
    for(const asset of ['/dining-ui.mjs','/dining-guide.mjs']){const assetResponse=await fetch(address+asset);assert.equal(assetResponse.status,200);assert.match(assetResponse.headers.get('content-type'),/javascript/);}
    res=await fetch(address+'/android');assert.equal(res.status,200);assert.match(await res.text(),/Android APK/);
    res=await fetch(address+'/android/signing.properties');assert.equal(res.status,404);
    res=await fetch(address+'/api/android/exchange',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:'bad',verifier:'bad'})});assert.equal(res.status,400);
    res=await fetch(address+'/manifest.webmanifest');assert.match(res.headers.get('content-type'),/application\/manifest\+json/);const manifest=await res.json();assert.equal(manifest.display,'standalone');assert.equal(manifest.scope,'/');
    res=await fetch(address+manifest.icons[0].src);assert.equal(res.status,200);assert.match(res.headers.get('content-type'),/svg/);
    res=await fetch(address+'/sw.js');assert.equal(res.status,200);assert.match(res.headers.get('content-type'),/javascript/);assert.equal(res.headers.get('cache-control'),'no-cache');
    res=await fetch(address+'/api/demo',{method:'POST'});assert.equal(res.status,200);const cookie=res.headers.get('set-cookie').split(';')[0],{csrf}=await res.json();
    const headers={'Content-Type':'application/json',Cookie:cookie,'X-CSRF-Token':csrf};
    const request=(path,body,h=headers)=>fetch(address+path,{method:'POST',headers:h,body:JSON.stringify(body)});
    // A profile shares the DJ session, CSRF protection and settings revision.
    const profileRoom=await(await fetch(address+'/api/room',{headers})).json();
    const avatar='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a4i8AAAAASUVORK5CYII=';
    const profilePayload={settings:profileRoom.settings,expectedRevision:profileRoom.settingsRevision||0,botProfile:{name:'별이봇',avatar}};
    res=await request('/api/settings',profilePayload,{'Content-Type':'application/json'});assert.equal(res.status,401);
    res=await request('/api/settings',profilePayload,{'Content-Type':'application/json',Cookie:cookie});assert.equal(res.status,403);
    res=await request('/api/settings',profilePayload);assert.equal(res.status,200);
    let updatedProfile=await(await fetch(address+'/api/room',{headers})).json();assert.equal(updatedProfile.settings.chatName,'별이봇');assert.equal(updatedProfile.botAvatar,avatar);
    res=await request('/api/settings',profilePayload);assert.equal(res.status,409);
    profilePayload.expectedRevision=updatedProfile.settingsRevision;
    profilePayload.botProfile.avatar='data:image/svg+xml,<svg onload="alert(1)"/>';
    res=await request('/api/settings',profilePayload);assert.equal(res.status,400);
    updatedProfile=await(await fetch(address+'/api/room',{headers})).json();assert.equal(updatedProfile.botAvatar,avatar);assert.equal(updatedProfile.settingsRevision,profilePayload.expectedRevision);
    profilePayload.botProfile={name:'메이트',avatar:''};res=await request('/api/settings',profilePayload);assert.equal(res.status,200);
    updatedProfile=await(await fetch(address+'/api/room',{headers})).json();assert.equal(updatedProfile.botAvatar,'');assert.equal(updatedProfile.settings.chatName,'메이트');
    res=await fetch(address+'/bot-profile-ui.mjs');assert.equal(res.status,200);
    res=await fetch(address+'/api/ai',{headers});assert.equal(res.status,200);assert.equal((await res.json()).configured,false);
    res=await request('/api/ai-talk',{text:'안녕'});assert.equal(res.status,400);assert.match((await res.json()).error,/API 키/);
    res=await request('/api/ai-reset',{});assert.equal(res.status,200);
    res=await fetch(address+'/api/chat',{headers});assert.equal(res.status,200);assert.deepEqual((await res.json()).messages,[]);
    const chatMessageId='12345678-1234-1234-1234-123456789abc';res=await request('/api/chat-send',{text:'방송 채팅 테스트',id:chatMessageId});assert.equal(res.status,200);
    res=await fetch(address+'/api/chat',{headers});const chatData=await res.json();assert.equal(chatData.messages[0].role,'dj');assert.equal(chatData.messages[0].actor,undefined);
    res=await request('/api/chat-delete',{id:chatMessageId});assert.equal(res.status,200);
    res=await request('/api/chat-link',{action:'enable'});assert.equal(res.status,400);
    res=await request('/api/lifestyle',{kind:'places',kindPlace:'카페',region:'서울'});assert.equal(res.status,200);assert.equal((await res.json()).configured,false);
    res=await fetch(address+'/travel-ui.mjs');assert.equal(res.status,200);assert.match(res.headers.get('content-type'),/javascript/);
    res=await request('/api/lifestyle',{kind:'weather-locations'});assert.equal(res.status,200);const locations=await res.json();assert.equal(locations.total,257);assert.equal(locations.locations.filter(loc=>loc.province==='서울특별시').length,25);
    res=await request('/api/lifestyle',{kind:'weather',scope:'districts',period:'nextWeek',page:0});assert.equal(res.status,400);
    res=await request('/api/lifestyle',{kind:'travel',travelKind:'숙박',region:'서울 강남구'});assert.equal(res.status,200);const travel=await res.json();assert.equal(travel.sections[0].configured,false);assert.equal(travel.sections[0].items.length,0);
    res=await fetch(address+'/api/chat-public/'+'x'.repeat(43));assert.equal(res.status,404);
    res=await fetch(address+'/api/test',{method:'POST',headers,body:'null'});assert.equal(res.status,400);
    res=await fetch(address+'/api/test',{method:'POST',headers,body:JSON.stringify({message:'x'.repeat(256001)})});assert.equal(res.status,413);
    res=await request('/api/test',{message:'!내정보 생성',user:'a',name:'A'});assert.equal(res.status,200);
    res=await fetch(address+'/api/room',{headers});let r=await res.json();assert.equal(r.users.a.name,'A');
    for(const [count,replyText]of [[5,'5장 지급'],[-2,'2장 회수'],[0,'변경 없음'],[5000,'5,000장 지급'],[-5000,'5,000장 회수']]){res=await request('/api/test',{message:`!복권지급 @a ${count}`,user:'dj',name:'DJ',dj:true});assert.equal(res.status,200);assert.ok((await res.json()).text.includes(replyText));}
    res=await request('/api/grant',{user:'a',kind:'tickets',amount:0,reason:'0장 변경 없음 확인'});assert.equal(res.status,200);
    res=await request('/api/grant',{user:'a',kind:'tickets',amount:-4,reason:'초과 회수 거부'});assert.equal(res.status,400);
    res=await request('/api/grant',{user:'a',kind:'tickets',amount:0.5,reason:'소수 거부'});assert.equal(res.status,400);
    res=await fetch(address+'/api/room',{headers});assert.equal((await res.json()).users.a.tickets,3);
    // 웹 관리 화면의 '전체 지급': 복권만·1~1,000장 양수만 허용하고, 성공하면 등록된 모든 청취자에게 같은 수를 지급합니다.
    res=await fetch(address+'/api/room',{headers});const usersBeforeAll=(await res.json()).users;
    res=await request('/api/grant',{all:true,kind:'pt',amount:1,reason:'전체 PT 거부'});assert.equal(res.status,400);
    res=await request('/api/grant',{all:true,kind:'tickets',amount:-1,reason:'전체 회수 거부'});assert.equal(res.status,400);
    res=await request('/api/grant',{all:true,kind:'tickets',amount:1001,reason:'전체 상한 거부'});assert.equal(res.status,400);
    res=await request('/api/grant',{all:true,kind:'tickets',amount:2,reason:''});assert.equal(res.status,400);
    res=await request('/api/grant',{all:true,kind:'tickets',amount:2,reason:'전체 지급 확인'});assert.equal(res.status,200);assert.equal((await res.json()).people,Object.keys(usersBeforeAll).length);
    res=await fetch(address+'/api/room',{headers});const usersAfterAll=(await res.json()).users;
    // 다음 검증에 영향이 없도록, 확인이 끝나면 한 명씩 2장씩 회수해 원래대로 돌려 놓습니다.
    for(const id of Object.keys(usersBeforeAll)){assert.equal(usersAfterAll[id].tickets,usersBeforeAll[id].tickets+2);res=await request('/api/grant',{user:id,kind:'tickets',amount:-2,reason:'전체 지급 검증 원복'});assert.equal(res.status,200);}

    res=await request('/api/settings',{settings:r.settings},{...headers,'X-CSRF-Token':'wrong'});assert.equal(res.status,403);
    res=await request('/api/settings',{settings:r.settings},{...headers,Origin:'https://evil.example'});assert.equal(res.status,403);
    r.settings.cooldown=1;r.settings.responseGap=1;res=await request('/api/settings',{settings:r.settings,expectedRevision:r.settingsRevision||0,name:'테스트 라디오'});assert.equal(res.status,200);
    const beforeConflict=await (await fetch(address+'/api/room',{headers})).json();
    res=await request('/api/settings',{settings:r.settings,expectedRevision:0,name:'오래된 탭'});assert.equal(res.status,409);
    res=await request('/api/settings',{settings:r.settings});assert.equal(res.status,409);
    const afterConflict=await (await fetch(address+'/api/room',{headers})).json();
    assert.equal(afterConflict.name,'테스트 라디오');assert.equal(afterConflict.backups.length,beforeConflict.backups.length);
    res=await request('/api/grant',{user:'a',kind:'pt',amount:50000,reason:'테스트'});assert.equal(res.status,200);
    res=await fetch(address+'/api/room',{headers});r=await res.json();assert.equal(r.users.a.pt,50000);assert.equal(r.users.a.daily.totalPt,0);
    res=await request('/api/backup',{});const backup=await res.json();assert.ok(backup.id);
    res=await request('/api/restore',{id:'not-a-backup'});assert.equal(res.status,400);
    res=await request('/api/restore',{id:backup.id,expectedRevision:r.settingsRevision});assert.equal(res.status,200);
    res=await fetch(address+'/api/room',{headers});r=await res.json();
    // Preview must use draft inputs without silently persisting any settings.
    const draft=structuredClone(r.settings);draft.playlistTitle='저장하지 않은 초안';draft.requests=false;
    res=await request('/api/notice-draft',{settings:draft});assert.equal(res.status,200);
    assert.match((await res.json()).text,/저장하지 않은 초안/);
    res=await fetch(address+'/api/room',{headers});const afterDraft=await res.json();
    assert.equal(afterDraft.settings.playlistTitle,r.settings.playlistTitle);
    assert.equal(afterDraft.backups.length,r.backups.length);
    // Advancing an empty queue must never clear an existing current song.
    await new Promise(resolve=>setTimeout(resolve,1100));
    res=await request('/api/test',{message:'!게임 on',user:'a',name:'A'});assert.match((await res.json()).text,/게임 ON/);
    res=await fetch(address+'/api/room',{headers});assert.equal((await res.json()).settings.rps,true);
    await new Promise(resolve=>setTimeout(resolve,1100));
    res=await request('/api/test',{message:'!게임 off',user:'a',name:'A'});assert.match((await res.json()).text,/DJ 전용/);
    res=await request('/api/test',{message:'!게임 off',user:'a',name:'A',dj:true});assert.match((await res.json()).text,/게임 OFF/);
    await new Promise(resolve=>setTimeout(resolve,1100));
    res=await request('/api/test',{message:'!출석',user:'a',name:'A'});assert.match((await res.json()).text,/출석/);
    await new Promise(resolve=>setTimeout(resolve,1100));
    res=await request('/api/test',{message:'!복권 자동',user:'a',name:'A'});assert.match((await res.json()).text,/자동 복권 23장 사용/);
    res=await fetch(address+'/api/room',{headers});assert.equal((await res.json()).users.a.tickets,0);
    await new Promise(resolve=>setTimeout(resolve,1100));
    res=await request('/api/test',{message:'!신청곡 가수 - 첫 곡',user:'a',name:'A'});
    assert.equal(res.status,200);assert.match((await res.json()).text,/신청/);
    res=await request('/api/song',{action:'next'});assert.equal(res.status,200);
    res=await request('/api/song',{action:'next'});assert.equal(res.status,400);
    res=await fetch(address+'/api/room',{headers});assert.equal((await res.json()).current.title,'가수 - 첫 곡');
    res=await request('/api/song',{action:'remove',id:'missing'});assert.equal(res.status,400);
    res=await request('/api/song',{action:'finish'});assert.equal(res.status,200);
    res=await request('/api/song',{action:'finish'});assert.equal(res.status,400);
    res=await fetch(address+'/api/room',{headers});r=await res.json();assert.equal(r.previous.title,'가수 - 첫 곡');
    res=await request('/api/test',{message:'!이전곡',user:'a',name:'A',dj:true});assert.match((await res.json()).text,/이전곡: 가수 - 첫 곡.*선택됨/);
    res=await request('/api/test',{message:'!신청곡 https://youtu.be/M7lc1UVf-VE',user:'a',name:'A',dj:true});assert.equal(res.status,200);
    res=await request('/api/test',{message:'!다음곡',user:'a',name:'A',dj:true});assert.match((await res.json()).text,/선택됨/);
    res=await request('/api/song',{action:'start'});assert.equal(res.status,200);const playing=(await res.json()).room.current;assert.equal(playing.videoId,'M7lc1UVf-VE');
    res=await request('/api/song',{action:'start'});assert.equal((await res.json()).room.current.id,playing.id);
    res=await request('/api/song-resolve',{id:playing.id,url:'https://evil.example/watch?v=M7lc1UVf-VE'});assert.equal(res.status,400);
    res=await request('/api/song-resolve',{id:'missing',url:'https://youtu.be/M7lc1UVf-VE'});assert.equal(res.status,400);
    res=await request('/api/song-resolve',{id:playing.id,url:'https://youtu.be/dQw4w9WgXcQ'});assert.equal(res.status,200);assert.equal((await res.json()).room.current.videoId,'dQw4w9WgXcQ');
    res=await fetch(address+'/api/song-resolve',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});assert.equal(res.status,401);

    res=await request('/api/song',{action:'ended',expectedCurrentId:'stale',advance:true});assert.equal(res.status,409);
    res=await request('/api/song',{action:'ended',expectedCurrentId:playing.id,advance:true});assert.equal(res.status,200);const ended=(await res.json()).room;assert.equal(ended.current,null);assert.equal(ended.previous.id,playing.id);
    res=await request('/api/song',{action:'ended',expectedCurrentId:playing.id,advance:true});assert.equal(res.status,409);
    // Exercise the actual chat HTTP path, including a plain numeric follow-up.
    res=await request('/api/test',{message:'!이전곡 삭제',user:'dj',name:'DJ',dj:true});assert.match((await res.json()).text,/1\./);
    res=await request('/api/test',{message:'1',user:'dj',name:'DJ',dj:true});assert.match((await res.json()).text,/신청곡 삭제/);
    r=await (await fetch(address+'/api/room',{headers})).json();assert.notEqual(r.previous?.id,playing.id);assert.equal(r.songSelection,undefined);assert.equal(r.songDeletePrompt,undefined);assert.ok(!r.songHistory.some(song=>song.id===playing.id));
    res=await request('/api/test',{message:'!신청곡 HTTP 삭제 검증',user:'dj',name:'DJ',dj:true});assert.match((await res.json()).text,/신청 완료/);
    r=await (await fetch(address+'/api/room',{headers})).json();const purgeId=r.songs[0].id;
    res=await request('/api/song',{action:'start'});assert.equal(res.status,200);
    res=await request('/api/song',{action:'purge',id:purgeId});assert.equal(res.status,200);r=(await res.json()).room;assert.equal(r.current,null);assert.equal(r.playbackControl.action,'pause');assert.ok(!r.songHistory.some(song=>song.id===purgeId));
    res=await request('/api/test',{message:'!내정보',user:'nick-target',name:'콰앙별빛',dj:true});assert.equal(res.status,200);
    res=await request('/api/test',{message:'!복권지급 @콰앙 3',user:'dj',name:'DJ',dj:true});assert.match((await res.json()).text,/3장 지급/);
    r=await (await fetch(address+'/api/room',{headers})).json();assert.equal(r.users['nick-target'].tickets,3);
    res=await request('/api/identity-alias',{action:'set',user:'nick-target',alias:'fan_account',email:'fan@example.test'});assert.equal(res.status,200);
    res=await request('/api/test',{message:'!복권지급 fan@example.test 2',user:'dj',name:'DJ',dj:true});assert.match((await res.json()).text,/2장 지급/);
    res=await request('/api/grant',{target:'@fan_account',kind:'tickets',amount:1,reason:'연결 ID 지급 검증'});assert.equal(res.status,200);
    r=await (await fetch(address+'/api/room',{headers})).json();assert.equal(r.users['nick-target'].tickets,6);assert.ok(!JSON.stringify(r).includes('fan@example.test'));
    res=await request('/api/identity-alias',{action:'clear',user:'nick-target'});assert.equal(res.status,200);
    for(const text of [' 보상 ','보상']){res=await request('/api/keep',{action:'add',user:'a',text});assert.equal(res.status,200);}
    res=await request('/api/keep',{action:'use',user:'a',text:'보상',expectedCount:2});assert.equal(res.status,200);
    res=await request('/api/keep',{action:'use',user:'a',text:'보상',expectedCount:2});assert.equal(res.status,409);
    res=await fetch(address+'/api/room',{headers});r=await res.json();assert.deepEqual(r.users.a.keeps,['보상']);assert.equal(r.users.a.keepHistory[0].kind,'used');
    res=await fetch(address+'/playback.mjs');assert.equal(res.status,200);assert.match(res.headers.get('content-type'),/javascript/);
    res=await fetch(address+'/api/voice-inbox');assert.equal(res.status,401);
    res=await request('/api/voice-link',{action:'enable'});assert.equal(res.status,200);
    res=await fetch(address+'/api/voice-inbox',{headers});const inbox=await res.json();assert.equal(inbox.enabled,true);
    const voiceToken=new URL(inbox.url).pathname.split('/').at(-1),publicPath='/api/voice-public/'+voiceToken;
    assert.equal(voiceToken.length,43);
    for(const path of [new URL(inbox.url).pathname,'/voice/'+Buffer.from(voiceToken,'base64url').toString('hex')]){
      res=await fetch(address+path);assert.equal(res.status,200);assert.match(await res.text(),/voice-form/);
    }
    const audio=Buffer.alloc(60);audio.write('RIFF');audio.writeUInt32LE(52,4);audio.write('WAVEfmt ',8);audio.writeUInt32LE(16,16);audio.writeUInt16LE(1,20);audio.writeUInt16LE(1,22);audio.writeUInt32LE(8000,24);audio.writeUInt32LE(16000,28);audio.writeUInt16LE(2,32);audio.writeUInt16LE(16,34);audio.write('data',36);audio.writeUInt32LE(16,40);
    const uploadHeaders={'Content-Type':'audio/wav','X-Voice-Name':encodeURIComponent('방문자'),'X-Voice-Title':encodeURIComponent('음성 테스트'),'X-Voice-Request':'http-voice-request-001'};
    res=await fetch(address+publicPath,{method:'POST',headers:{...uploadHeaders,Origin:'https://evil.example'},body:audio});assert.equal(res.status,403);
    res=await fetch(address+publicPath,{method:'POST',headers:uploadHeaders,body:audio});assert.equal(res.status,201);const voiceCard=await res.json();
    res=await fetch(address+'/api/voice-file/'+voiceCard.id);assert.equal(res.status,401);
    res=await fetch(address+'/api/voice-file/'+voiceCard.id,{headers});assert.equal(res.status,200);assert.equal(res.headers.get('content-type'),'audio/wav');assert.deepEqual(Buffer.from(await res.arrayBuffer()),audio);

    res=await fetch(address+'/api/voice-file/'+voiceCard.id,{headers:{...headers,Range:'bytes=0-15'}});assert.equal(res.status,206);assert.equal(res.headers.get('content-range'),'bytes 0-15/60');assert.deepEqual(Buffer.from(await res.arrayBuffer()),audio.subarray(0,16));
    res=await fetch(address+'/api/voice-file/'+voiceCard.id,{headers:{...headers,Range:'bytes=-10'}});assert.equal(res.status,206);assert.deepEqual(Buffer.from(await res.arrayBuffer()),audio.subarray(50));
    res=await fetch(address+'/api/voice-file/'+voiceCard.id,{headers:{...headers,Range:'bytes=999-'}});assert.equal(res.status,416);
    res=await request('/api/voice-action',{id:voiceCard.id,action:'read'},{...headers,'X-CSRF-Token':'wrong'});assert.equal(res.status,403);
    res=await request('/api/voice-action',{id:voiceCard.id,action:'read'});assert.equal(res.status,200);
    res=await fetch(address+'/api/voice-inbox',{headers});assert.equal((await res.json()).cards[0].is_read,1);
    res=await request('/api/voice-link',{action:'disable'});assert.equal(res.status,200);
    res=await fetch(address+publicPath);assert.equal(res.status,404);
    res=await request('/api/test',{message:`!복권지급 @a ${Number.MAX_SAFE_INTEGER}`,user:'dj',name:'DJ',dj:true});assert.equal(res.status,200);
    res=await request('/api/grant',{user:'a',kind:'tickets',amount:10,reason:'정수 범위 보호 확인'});assert.equal(res.status,400);
    res=await fetch(address+'/api/room',{headers});assert.equal((await res.json()).users.a.tickets,Number.MAX_SAFE_INTEGER);
    res=await request('/api/test',{message:'!복권 초기화 @a',user:'a',name:'A',dj:false});assert.match((await res.json()).text,/DJ 전용/);
    res=await request('/api/test',{message:'!복권 초기화 @a',user:'dj',name:'DJ',dj:true});assert.match((await res.json()).text,/초기화/);
    res=await fetch(address+'/api/room',{headers});assert.equal((await res.json()).users.a.tickets,0);
    // An old shop tab must not restock a limited item after a listener buys it.
    res=await fetch(address+'/api/room',{headers});r=await res.json();
    const limited=structuredClone(r.settings);limited.items[0].stock=1;
    res=await request('/api/settings',{settings:limited,expectedRevision:r.settingsRevision||0});assert.equal(res.status,200);
    const oldShop=await (await fetch(address+'/api/room',{headers})).json();
    res=await request('/api/test',{message:'!아이템 구매 rare',user:'a',name:'A',dj:true});assert.match((await res.json()).text,/구매 완료/);
    res=await request('/api/settings',{settings:oldShop.settings,expectedRevision:oldShop.settingsRevision});assert.equal(res.status,409);
    assert.equal((await (await fetch(address+'/api/room',{headers})).json()).settings.items[0].stock,0);
    for(const [path,mime]of [['/request-json.mjs','javascript'],['/diagnostics-ui.mjs','javascript'],['/listener/','text/html'],['/listener/panel.mjs','javascript'],['/listener/icon.png','image/png']]){
      res=await fetch(address+path);assert.equal(res.status,200);assert.ok(res.headers.get('content-type').includes(mime));
    }
    const beforeDiagnosis=await (await fetch(address+'/api/room',{headers})).json();
    res=await fetch(address+'/api/diagnostics');assert.equal(res.status,401);
    res=await fetch(address+'/api/diagnostics',{headers});assert.equal(res.status,200);const diagnosis=await res.json();
    assert.equal(diagnosis.checks.length,11);assert.ok(diagnosis.checks.some(c=>c.id==='weather')); // 기본 날씨 출처(기상청) 점검이 포함됨assert.deepEqual(Object.keys(diagnosis).sort(),['checkedAt','checks']);assert.doesNotMatch(JSON.stringify(diagnosis),new RegExp(csrf));
    const afterDiagnosis=await (await fetch(address+'/api/room',{headers})).json();assert.equal(afterDiagnosis.settingsRevision,beforeDiagnosis.settingsRevision);assert.equal(afterDiagnosis.backups.length,beforeDiagnosis.backups.length);assert.deepEqual(afterDiagnosis.settings,beforeDiagnosis.settings);
    const queueSettingsRoom=await(await fetch(address+'/api/room',{headers})).json();
    res=await request('/api/settings',{settings:{...queueSettingsRoom.settings,cooldown:1,responseGap:1},expectedRevision:queueSettingsRoom.settingsRevision||0});assert.equal(res.status,200);
    await new Promise(r=>setTimeout(r,1100));await request('/api/test',{message:'!내정보 생성',user:'queue-owner',name:'신청자'});
    for(const title of ['순서 관리 첫 곡','순서 관리 둘째 곡']){await new Promise(r=>setTimeout(r,1100));res=await request('/api/test',{message:'!신청곡 '+title,user:'queue-owner',name:'신청자'});assert.match((await res.json()).text,/신청 완료/);}
    let queueRoom=await(await fetch(address+'/api/room',{headers})).json();const queueFirst=queueRoom.songs[0].id,queueSecond=queueRoom.songs[1].id,oldRevision=queueRoom.queueRevision;
    res=await request('/api/song',{action:'move',id:queueSecond,direction:-1,expectedQueueRevision:oldRevision});assert.equal(res.status,200);queueRoom=(await res.json()).room;assert.equal(queueRoom.songs[0].id,queueSecond);
    res=await request('/api/song',{action:'remove',id:queueFirst,expectedQueueRevision:oldRevision});assert.equal(res.status,409);
    res=await request('/api/song',{action:'remove',id:queueFirst,expectedQueueRevision:queueRoom.queueRevision});assert.equal(res.status,200);queueRoom=(await res.json()).room;assert.equal(queueRoom.songUndo.song.id,queueFirst);
    res=await request('/api/song',{action:'undo',expectedQueueRevision:queueRoom.queueRevision});assert.equal(res.status,200);assert.equal((await res.json()).room.songs[1].id,queueFirst);
    await new Promise(r=>setTimeout(r,1100));res=await request('/api/test',{message:'!신청취소 1',user:'queue-owner',name:'신청자'});assert.match((await res.json()).text,/신청 취소/);
    res=await fetch(address+'/privacy');assert.equal(res.status,200);assert.doesNotMatch(await res.text(),/\{\{VOICE_DAYS\}\}/);
    res=await fetch(address+'/api/export');assert.equal(res.status,401);
    res=await fetch(address+'/api/export',{headers});assert.equal(res.status,200);const exported=await res.json();assert.equal(exported.room.id,'demo');assert.equal(exported.version,1);assert.equal(exported.tokens,undefined);assert.equal(exported.room.voiceInboxUrl,undefined);
    res=await request('/api/listener-delete',{user:'a',confirm:'wrong'});assert.equal(res.status,400);
    res=await request('/api/listener-delete',{user:'a',confirm:'청취자 삭제'});assert.equal(res.status,200);assert.equal((await (await fetch(address+'/api/room',{headers})).json()).users.a,undefined);
    res=await request('/api/outbox-retry',{id:'missing',confirm:'wrong'});assert.equal(res.status,400);
    await new Promise(r=>setTimeout(r,1100));res=await request('/api/test',{message:'!킵',user:'fresh-keep',name:'청취자 킵',dj:false});assert.match((await res.json()).text,/보관 중인 킵이 없습니다/);
    res=await request('/api/keep',{action:'add',user:'fresh-keep',text:'청취자 보상'});assert.equal(res.status,200);
    await new Promise(r=>setTimeout(r,1100));res=await request('/api/test',{message:'!킵 사용 1',user:'fresh-keep',name:'청취자 킵',dj:false});assert.match((await res.json()).text,/킵 사용 완료/);
    let keepRoom=await(await fetch(address+'/api/room',{headers})).json();assert.deepEqual(keepRoom.users['fresh-keep'].keeps,[]);assert.equal(keepRoom.users['fresh-keep'].keepHistory[0].kind,'used');
    await new Promise(r=>setTimeout(r,1100));res=await request('/api/test',{message:'!킵 취소',user:'fresh-keep',name:'청취자 킵',dj:false});assert.match((await res.json()).text,/킵 사용 취소/);
    keepRoom=await(await fetch(address+'/api/room',{headers})).json();assert.deepEqual(keepRoom.users['fresh-keep'].keeps,['청취자 보상']);assert.equal(keepRoom.users['fresh-keep'].keepHistory[0].kind,'cancelled');
    res=await request('/api/grant',{user:'fresh-keep',kind:'pt',amount:20000,reason:'상점 구매 경로 검증'});assert.equal(res.status,200);
    await new Promise(r=>setTimeout(r,1100));res=await request('/api/test',{message:'!구매 exp',user:'fresh-keep',name:'청취자 킵'});assert.match((await res.json()).text,/구매 완료/);
    keepRoom=await(await fetch(address+'/api/room',{headers})).json();assert.equal(keepRoom.users['fresh-keep'].bag.exp,1);assert.equal(keepRoom.users['fresh-keep'].pt,0);
    res=await request('/api/test',{message:'!숙박정보',user:'travel-user',name:'여행',dj:true});assert.equal(res.status,200);assert.match((await res.json()).text,/지역을 입력/);
    res=await request('/api/test',{message:'서울 강남구',user:'travel-user',name:'여행',dj:true});assert.equal(res.status,200);assert.match((await res.json()).text,/숙박/);
    res=await request('/api/logout',{});assert.equal(res.status,200);
    res=await fetch(address+'/api/room',{headers});assert.equal(res.status,401);
  }finally{const exited=new Promise(resolve=>proc.once('exit',resolve));proc.kill();await exited;rmSync(data,{recursive:true,force:true});}
});
