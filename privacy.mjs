// [privacy.mjs] 개인정보 삭제·보관 만료 처리.
// 주요 export: deleteListener(청취자 1명 삭제), deleteRoom(방 계정 전체 삭제), expireVoice(보관 기간이 지난 음성 삭제).
// 연결: server.mjs의 삭제 라우트와 정기 정리 작업이 호출하며, 곡/이야기/추첨 등 각 기능 모듈의 forget* 함수를 불러 흔적을 지웁니다.
// 알아둘 점: 새 기능이 청취자 ID나 닉네임을 저장하게 되면 deleteListener에도 지우는 코드를 추가해야 합니다(빠뜨리면 삭제 후에도 개인정보가 남음).
import {touchQueue} from './song-queue.mjs';
import {removeUserStories} from './stories.mjs';
import {forgetChatter} from './raffle.mjs';
import {forgetHitRun} from './hit-run.mjs';
import {forgetChatRace} from './chat-race.mjs';
import {unlinkSync} from 'node:fs';
import {join} from 'node:path';
// 음성 파일 하나를 지웁니다. id가 UUID 형식이 아니면 거부(경로 조작 방지), 이미 없는 파일(ENOENT)은 성공으로 봅니다.
function removeFile(dir,id){if(!/^[a-f0-9-]{36}$/.test(id))throw Error('잘못된 파일 ID');try{unlinkSync(join(dir,id));}catch(e){if(e.code!=='ENOENT')throw e;}}
// 청취자 한 명의 기록을 방 데이터 전체에서 지웁니다(트랜잭션으로 한 번에). 등록 여부를 먼저 확인합니다. 방 단위 audit·outbox는 닉네임이 남아 있을 수 있어 통째로 비우고, events는 보상 재지급 방지를 위해 ID는 남기고 결과만 비웁니다.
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
// 방 계정 전체 삭제. 파일을 먼저 지우고(실패 시 계정이 남아 재시도 가능), 그다음 DB 행들을 한 트랜잭션(BEGIN IMMEDIATE)으로 지웁니다. table 이름은 코드 안 고정 목록이라 SQL 문자열 조립이 안전합니다.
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
// 보관 일수(days)가 지난 음성 카드를 삭제합니다. days가 0이면 "무기한 보관"이라 아무것도 하지 않습니다.
export function expireVoice(store,voice,days,now=Date.now()){
  if(!Number.isSafeInteger(days)||days<0)throw Error('음성 보관 일수를 확인하세요.');
  if(!days)return;
  const rows=store.db.prepare('SELECT id,room FROM voice_cards WHERE created<?').all(now-days*86400000);
  for(const row of rows)voice.action(row.room,row.id,'delete');
}
