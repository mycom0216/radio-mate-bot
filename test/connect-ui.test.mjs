import test from 'node:test';
import assert from 'node:assert/strict';
import {connectStartUrl,inAppBrowser,chromeIntentUrl,externalBrowserUrl,autoExternal,inviteHandle,inviteLink,inviteMessage,stepStates,waitingMeta} from '../public/connect-ui.mjs';
import {connectionView,djLabel,WRONG_ACCOUNT_HINT_AFTER} from '../connection-state.mjs';

test('connect start url carries the handle and returns to the helper page',()=>{
  assert.equal(connectStartUrl(''),'/oauth/start?return_to=invite');
  assert.equal(connectStartUrl(' @nrnyrzj '),'/oauth/start?return_to=invite&handle=nrnyrzj');
  assert.throws(()=>connectStartUrl('bad handle'),/아이디/);
});
test('in-app browsers are detected and android gets a chrome intent',()=>{
  assert.equal(inAppBrowser('Mozilla/5.0 (Linux; Android 14) KAKAOTALK 10.0'),true);
  assert.equal(inAppBrowser('Mozilla/5.0 (iPhone) Instagram 300'),true);
  assert.equal(inAppBrowser('Mozilla/5.0 (Windows NT 10.0) Chrome/131'),false);
  assert.equal(chromeIntentUrl('https://a.example/invite?x=1','Android 14'),'intent://a.example/invite?x=1#Intent;scheme=https;package=com.android.chrome;end');
  assert.equal(chromeIntentUrl('https://a.example/invite','iPhone'),null);
});
test('in-app browsers get a way out to Chrome or Safari, including KakaoTalk on iPhone',()=>{
  const page='https://a.example/start?dj=radio';
  const iphoneKakao='Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 25.1.0';
  assert.equal(externalBrowserUrl(page,iphoneKakao),'kakaotalk://web/openExternal?url='+encodeURIComponent(page));
  assert.equal(externalBrowserUrl(page,'Mozilla/5.0 (Linux; Android 14) KAKAOTALK 10.0'),'kakaotalk://web/openExternal?url='+encodeURIComponent(page));
  assert.equal(externalBrowserUrl(page,'Mozilla/5.0 (iPhone) Safari Line/14.0.0'),'https://a.example/start?dj=radio&openExternalBrowser=1');
  assert.equal(externalBrowserUrl(page,'Mozilla/5.0 (Linux; Android 14) Instagram 300'),'intent://a.example/start?dj=radio#Intent;scheme=https;package=com.android.chrome;end');
  assert.equal(externalBrowserUrl(page,'Mozilla/5.0 (iPhone) Instagram 300'),null,'iPhone Instagram has no external-open link: fall back to copy');
  assert.equal(autoExternal(iphoneKakao),true);assert.equal(autoExternal('Mozilla/5.0 (iPhone) Instagram 300'),false);assert.equal(autoExternal('Mozilla/5.0 (Windows NT 10.0) Chrome/131'),false);
});
test('personal invite links prefill the DJ handle and the message names the account to log in with',()=>{
  assert.equal(inviteHandle('?dj=radio_1'),'radio_1');
  assert.equal(inviteHandle('?dj=%40radio.dj'),'radio.dj');
  assert.equal(inviteHandle('?handle=radio'),'radio');
  assert.equal(inviteHandle('?dj=bad handle'),'');
  assert.equal(inviteHandle('?dj=<script>'),'');
  assert.equal(inviteHandle(''),'');
  assert.equal(inviteLink('https://a.example',' @radio '),'https://a.example/start?dj=radio');
  assert.equal(inviteLink('https://a.example',''),'https://a.example/start');
  assert.throws(()=>inviteLink('https://a.example','bad handle'),/아이디/);
  const message=inviteMessage('https://a.example/start?dj=radio','radio');
  assert.match(message,/https:\/\/a\.example\/start\?dj=radio/);assert.match(message,/@radio 계정으로 로그인/);assert.match(message,/Chrome이나 Safari/);
  assert.match(inviteMessage('https://a.example/start'),/방송하는 본인 계정으로 로그인/);
});
test('steps follow the connection phase',()=>{
  assert.equal(stepStates({signedIn:false}).consent,'current');
  assert.deepEqual(stepStates({signedIn:true,phase:'waiting'}),{consent:'done',live:'current',connected:'',command:'',manager:''});
  assert.equal(stepStates({signedIn:true,phase:'connected'}).connected,'done');
  assert.equal(stepStates({signedIn:true,phase:'reconsent'}).consent,'current');
  assert.equal(waitingMeta({phase:'waiting',waitingSeconds:75}),'방송을 기다린 시간: 1분 15초 · 3초마다 자동으로 확인해요.');
  assert.equal(waitingMeta({phase:'connected',waitingSeconds:5}),'');
});
test('dj label prefers the entered handle, then the chat profile, then the room name',()=>{
  assert.equal(djLabel({name:'DJ jLeiwl'}),'DJ jLeiwl');
  assert.equal(djLabel({name:'DJ jLeiwl',djProfile:{nickname:'라디오'}}),'라디오');
  assert.equal(djLabel({name:'DJ jLeiwl',djProfile:{nickname:'라디오',tag:'radio'}}),'@radio');
  assert.equal(djLabel({name:'x',spoonHandle:'nrnyrzj',djProfile:{tag:'radio'}}),'@nrnyrzj');
});
test('waiting too long suggests the wrong account was used',()=>{
  const r={name:'DJ x',spoonHandle:'nrnyrzj'},now=1e6;
  let v=connectionView(r,{phase:'waiting',since:now-10000},now);assert.equal(v.phase,'waiting');assert.equal(v.waitingSeconds,10);assert.equal(v.hint,undefined);
  v=connectionView(r,{phase:'waiting',since:now-WRONG_ACCOUNT_HINT_AFTER*1000},now);assert.match(v.hint,/@nrnyrzj/);
  assert.equal(connectionView({...r,live:true},{phase:'waiting',since:0},now).phase,'connected');
  assert.equal(connectionView(r,{phase:'blocked'},now).phase,'blocked');
  assert.equal(connectionView(r,null,now).phase,'starting');
});
