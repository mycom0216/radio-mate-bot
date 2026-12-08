import {touchQueue} from './song-queue.mjs';
import {removeUserStories} from './stories.mjs';
import {forgetChatter} from './raffle.mjs';
import {forgetHitRun} from './hit-run.mjs';
import {forgetChatRace} from './chat-race.mjs';
import {unlinkSync} from 'node:fs';
import {join} from 'node:path';
function removeFile(dir,id){if(!/^[a-f0-9-]{36}$/.test(id))throw Error('잘못된 파일 ID');try{unlinkSync(join(dir,id));}catch(e){if(e.code!=='ENOENT')throw e;}}
export function deleteListener(store,room,user){
  if(typeof user!=='string'||(!Object.hasOwn(store.load(room)?.users||{},user)&&!store.load(room)?.screenCapture?.events.some(event=>event.userId===user)))throw Error('등록된 청취자를 찾을 수 없습니다.');
  store.transaction(room,r=>{
    touchQueue(r);delete r.users[user];if(r.likeGreetings)delete r.likeGreetings[user];if(r.screenCapture)r.screenCapture.events=r.screenCapture.events.filter(event=>event.userId!==user);
    r.songs=r.songs.filter(s=>s.user!==user&&s.userId!==user);
    for(const key of ['current','previous'])if(r[key]?.user===user||r[key]?.userId===user)r[key]=null;
    r.special=r.special.filter(x=>x.user!==user);r.achievers=r.achievers.filter(x=>x.user!==user);
    if(r.lastRequester===user)r.lastRequester=null;
    // 접속 기록·후원 대결·곡 기록에 남은 ID와 닉네임도 함께 지웁니다.
    if(r.seen)delete r.seen[user];
    if(r.birthdays)delete r.birthdays[user];
    if(r.visits)delete r.visits[user];
    removeUserStories(r,user);
    forgetChatter(r,user);
    forgetHitRun(r,user);
    forgetChatRace(r,user);
    if(r.poll?.votes&&Object.hasOwn(r.poll.votes,user)){const index=r.poll.votes[user];if(r.poll.options[index])r.poll.options[index].votes=Math.max(0,r.poll.options[index].votes-1);delete r.poll.votes[user];}
    if(r.report?.donors)delete r.report.donors[user];
    if(r.battle?.participants)delete r.battle.participants[user];
    if(Array.isArray(r.lastBattle?.ranking))r.lastBattle.ranking=r.lastBattle.ranking.filter(x=>x.user!==user&&x.id!==user);
    if(Array.isArray(r.songHistory))r.songHistory=r.songHistory.filter(x=>x.user!==user&&x.userId!==user&&x.id!==user);
    if(r.songSelection&&!r.songs.some(s=>s.id===r.songSelection.id)&&r.current?.id!==r.songSelection.id&&r.previous?.id!==r.songSelection.id)delete r.songSelection;
    store.db.prepare('DELETE FROM audit WHERE room=?').run(room);
    // Keep event IDs to prevent old reward events from being replayed after erasure.
    store.db.prepare("UPDATE events SET result='{}' WHERE room=?").run(room);
    store.db.prepare('DELETE FROM outbox WHERE room=?').run(room);
  });
}
export function deleteRoom(store,voice,room){
  const ids=store.db.prepare('SELECT id FROM voice_cards WHERE room=?').all(room);
  // Delete physical files first; a failure leaves the account available for retry.
  for(const {id} of ids)removeFile(voice.dir,id);
  store.db.exec('BEGIN IMMEDIATE');
  try{
    for(const table of ['voice_cards','voice_links','tokens','outbox','events','audit','backups'])store.db.prepare(`DELETE FROM ${table} WHERE room=?`).run(room);
    store.db.prepare('DELETE FROM rooms WHERE id=?').run(room);store.db.exec('COMMIT');
  }catch(e){store.db.exec('ROLLBACK');throw e;}
}
export function expireVoice(store,voice,days,now=Date.now()){
  if(!Number.isSafeInteger(days)||days<0)throw Error('음성 보관 일수를 확인하세요.');
  if(!days)return;
  const rows=store.db.prepare('SELECT id,room FROM voice_cards WHERE created<?').all(now-days*86400000);
  for(const row of rows)voice.action(row.room,row.id,'delete');
}
