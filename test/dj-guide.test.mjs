import test from 'node:test';
import assert from 'node:assert/strict';
import {guideContent,setupAudio} from '../public/dj-guide.mjs';
import {inviteMessage} from '../public/connect-ui.mjs';

test('미리보기와 계정 동의·방송 연결은 독립적이고, 임의로 단계를 완료하지 않습니다',()=>{
  const state={signedIn:true,phase:'waiting'};
  const waiting=guideContent(state);
  assert.equal(waiting.position,1);
  const preview=guideContent(state,4);
  assert.equal(preview.position,4);
  assert.deepEqual(preview.progress,waiting.progress);
  assert.equal(preview.complete,false);
  assert.match(guideContent({phase:'unconfigured'}).title,/설정/);
  assert.match(guideContent({signedIn:true,phase:'reconsent'}).title,/갱신/);
  for(const phase of ['blocked','replaced','retrying']){
    const view=guideContent({signedIn:true,phase,state:'테스트 안내'});
    assert.equal(view.text,'테스트 안내');
    assert.equal(view.progress.live,'');
    assert.equal(view.complete,false);
  }
  const ready={signedIn:true,phase:'connected',managerReady:true};
  assert.equal(guideContent(ready).current,3);
  assert.equal(guideContent({...ready,commandChecked:true}).complete,true);
  assert.equal(guideContent({...ready,commandChecked:true,phase:'waiting'}).progress.command,'');
  const message=inviteMessage('https://radio.example/start');
  assert.match(message,/4\).* !도움말/);
  assert.match(message,/5\).*선택/);
  assert.doesNotMatch(message,/10초/);
});

function fixture({voices=[{lang:'ko-KR',localService:true}],noTts=false}={}){
  const audio=Object.assign(new EventTarget(),{
    paused:true,currentTime:0,
    play(){this.paused=false;this.dispatchEvent(new Event('play'));return Promise.resolve();},
    pause(){this.paused=true;this.dispatchEvent(new Event('pause'));}
  });
  class Utterance{constructor(text){this.text=text;}}
  const synth={getVoices:()=>voices,speak(line){this.line=line;},cancel(){this.line=null;}};
  const ui={};
  const controls=setupAudio({audio,Utterance,synth:noTts?null:synth,display:(key,value)=>{ui[key]=value;}});
  return {audio,synth,ui,controls};
}

test('음악을 정지하면 처음으로, 안내를 들으면 일시정지, 음악을 다시 켜면 안내 취소',async()=>{
  const {audio,synth,ui,controls:c}=fixture();
  assert.equal(audio.paused,true);
  await c.toggleMusic();
  audio.currentTime=4.5;
  assert.equal(ui.playing,true);
  c.speak('!도움말을 보내세요');
  assert.equal(audio.paused,true);
  assert.equal(audio.currentTime,4.5);
  assert.equal(synth.line.lang,'ko-KR');
  assert.match(synth.line.text,/느낌표 도움말/);
  assert.equal(synth.line.voice.localService,true);
  assert.equal(ui.voice,true);
  await c.toggleMusic();
  assert.equal(synth.line,null);
  assert.equal(ui.voice,false);
  assert.equal(audio.currentTime,4.5);
  c.stop();
  assert.equal(audio.currentTime,0);
  assert.equal(ui.time,0);
  await c.toggleMusic();
  audio.currentTime=30;
  audio.dispatchEvent(new Event('ended'));
  assert.equal(audio.paused,true);
  assert.equal(audio.currentTime,0);
});

test('취소한 안내와 지연된 재생 실패가 다음 동작에 영향을 주지 않습니다',async()=>{
  const {audio,synth,ui,controls:c}=fixture();
  c.speak('첫 안내');
  const old=synth.line;
  c.speak('첫 안내');
  c.speak('다음 안내');
  old.onend();
  old.onerror();
  assert.equal(ui.voice,true);
  assert.equal(synth.line.text,'다음 안내');
  let reject;
  audio.play=()=>new Promise((_,fail)=>{reject=fail;});
  const pending=c.toggleMusic();
  c.stopAll();
  reject(Error('cancelled'));
  await pending;
  assert.equal(ui.playing,false);
  assert.equal(ui.message,'');
  assert.equal(synth.line,null);
});

test('음성 미지원·한국어 미설치·합성 실패·음원 오류 시 복구할 수 있습니다',async()=>{
  for(const setup of [{noTts:true},{voices:[{lang:'en-US'}]}]){
    const {controls,ui}=fixture(setup);
    controls.speak('안내');
    assert.match(ui.message,/한국어/);
    await controls.toggleMusic();
    assert.equal(ui.playing,true);
  }
  const {audio,controls,synth,ui}=fixture({voices:[]});
  controls.speak('안내');
  synth.line.onerror();
  assert.equal(ui.voice,false);
  assert.match(ui.message,/음성/);
  audio.play=async()=>{throw Error('offline');};
  await controls.toggleMusic();
  assert.equal(ui.playing,false);
  assert.match(ui.message,/음악/);
});
