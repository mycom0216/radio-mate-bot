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
  // 사전 검증: user가 문자열이고, 방 users에 있거나 화면 캡처 이벤트에 흔적이 있을 때만 진행합니다. 둘 다 없으면 '없는 청취자'로 오류(잘못된 ID로 다른 데이터가 지워지는 것을 방지).
  if(typeof user!=='string'||(!Object.hasOwn(store.load(room)?.users||{},user)&&!store.load(room)?.screenCapture?.events.some(event=>event.userId===user)))throw Error('등록된 청취자를 찾을 수 없습니다.');
  // 이 콜백 안의 변경은 하나의 트랜잭션으로 저장됩니다. 중간에 예외가 나면 전부 취소돼 '반쯤 지워진' 상태가 남지 않습니다.
  store.transaction(room,r=>{
    // 청취자 본인 정보, 좋아요 인사 기록, 화면 캡처 이벤트(userId 일치)를 지웁니다. touchQueue는 곡 대기열의 파생 값을 먼저 정리/갱신합니다.
    touchQueue(r);delete r.users[user];if(r.likeGreetings)delete r.likeGreetings[user];if(r.screenCapture)r.screenCapture.events=r.screenCapture.events.filter(event=>event.userId!==user);
    // 신청곡 목록에서 이 청취자의 곡을 제거(user는 닉네임/ID, userId는 ID 필드 - 두 형태 모두 검사).
    r.songs=r.songs.filter(s=>s.user!==user&&s.userId!==user);
    // 지금 재생 중/직전 곡이 이 청취자 것이면 null로 비웁니다.
    for(const key of ['current','previous'])if(r[key]?.user===user||r[key]?.userId===user)r[key]=null;
    // 특별 기록(special)과 달성자(achievers) 목록에서 제거.
    r.special=r.special.filter(x=>x.user!==user);r.achievers=r.achievers.filter(x=>x.user!==user);
    // 마지막 신청자가 이 청취자면 참조를 끊습니다.
    if(r.lastRequester===user)r.lastRequester=null;
    // 접속 기록·후원 대결·곡 기록에 남은 ID와 닉네임도 함께 지웁니다.
    if(r.seen)delete r.seen[user];
    if(r.departureWatch)r.departureWatch.members=r.departureWatch.members.filter(x=>x.id!==user);
    if(r.listenerSnapshot)delete r.listenerSnapshot[user];
    if(r.guided)delete r.guided[user];
    if(r.birthdays)delete r.birthdays[user];
    if(r.visits)delete r.visits[user];
    // 아래 forget* 함수들은 각 기능 모듈(사연/복권·추첨/히트앤런/채팅 레이스)이 가진 청취자 흔적을 지웁니다.
    removeUserStories(r,user);
    forgetChatter(r,user);
    forgetHitRun(r,user);
    forgetChatRace(r,user);
    // 투표: 이 청취자의 표를 제거하고 해당 선택지의 득표수를 1 줄입니다(0 밑으로는 내려가지 않음).
    if(r.poll?.votes&&Object.hasOwn(r.poll.votes,user)){const index=r.poll.votes[user];if(r.poll.options[index])r.poll.options[index].votes=Math.max(0,r.poll.options[index].votes-1);delete r.poll.votes[user];}
    // 후원 리포트/후원 대결 참가자/직전 대결 순위에서 제거.
    if(r.report?.donors)delete r.report.donors[user];
    if(r.battle?.participants)delete r.battle.participants[user];
    if(Array.isArray(r.lastBattle?.ranking))r.lastBattle.ranking=r.lastBattle.ranking.filter(x=>x.user!==user&&x.id!==user);
    // 곡 기록(songHistory)에서도 user/userId/id 어느 필드로 남았든 제거.
    if(Array.isArray(r.songHistory))r.songHistory=r.songHistory.filter(x=>x.user!==user&&x.userId!==user&&x.id!==user);
    // 곡 선택 상태가 이제 존재하지 않는 곡(대기열·현재·직전 어디에도 없음)을 가리키면 상태를 삭제합니다.
    if(r.songSelection&&!r.songs.some(s=>s.id===r.songSelection.id)&&r.current?.id!==r.songSelection.id&&r.previous?.id!==r.songSelection.id)delete r.songSelection;
    // 트랜잭션 안에서 방 단위 테이블을 정리합니다. audit(감사 로그)·outbox(발송 대기)는 사용자 구분 없이 방 전체를 비웁니다(닉네임이 남을 수 있어서 - 그 방의 다른 청취자 기록도 함께 사라짐).
    store.db.prepare('DELETE FROM audit WHERE room=?').run(room);
    // Keep event IDs to prevent old reward events from being replayed after erasure.
    store.db.prepare("UPDATE events SET result='{}' WHERE room=?").run(room);
    store.db.prepare('DELETE FROM outbox WHERE room=?').run(room);
  });
}
// 방 계정 전체 삭제. 파일을 먼저 지우고(실패 시 계정이 남아 재시도 가능), 그다음 DB 행들을 한 트랜잭션(BEGIN IMMEDIATE)으로 지웁니다. table 이름은 코드 안 고정 목록이라 SQL 문자열 조립이 안전합니다.
// 반환값 없음. 존재하지 않는 방이어도 오류 없이 지나갑니다(행이 없을 뿐). 음성 파일 삭제 실패는 예외로 전파되어 DB는 그대로 남습니다.
export function deleteRoom(store,voice,room){
  const ids=store.db.prepare('SELECT id FROM voice_cards WHERE room=?').all(room);
  // Delete physical files first; a failure leaves the account available for retry.
  // 파일 삭제를 DB 삭제보다 먼저 합니다. 반대로 하면 DB만 지워지고 파일이 고아로 남을 수 있습니다.
  for(const {id} of ids)removeFile(voice.dir,id);
  // BEGIN IMMEDIATE: 시작 즉시 쓰기 잠금을 잡아 다른 쓰기와 섞이지 않게 합니다. 아래 try에서 오류가 나면 ROLLBACK 후 예외를 다시 던집니다.
  store.db.exec('BEGIN IMMEDIATE');
  try{
    // 방에 딸린 모든 테이블 정리. 새 테이블에 room 컬럼으로 방 데이터를 저장하게 되면 이 목록에도 추가해야 합니다(빠뜨리면 삭제 후에도 데이터가 남음).
    for(const table of ['voice_cards','voice_links','tokens','outbox','events','audit','backups'])store.db.prepare(`DELETE FROM ${table} WHERE room=?`).run(room);
    for(const table of ['community_posts','community_directory','member_team','member_reviews','member_renewals'])if(store.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table))store.db.prepare(`DELETE FROM ${table} WHERE room=?`).run(room);
    store.db.prepare('DELETE FROM rooms WHERE id=?').run(room);store.db.exec('COMMIT');
  }catch(e){store.db.exec('ROLLBACK');throw e;}
}
// 보관 일수(days)가 지난 음성 카드를 삭제합니다. days가 0이면 "무기한 보관"이라 아무것도 하지 않습니다.
export function expireVoice(store,voice,days,now=Date.now()){
  // days는 0 이상의 안전한 정수여야 합니다(음수·소수·NaN 거절). 0=무기한(삭제 안 함).
  if(!Number.isSafeInteger(days)||days<0)throw Error('음성 보관 일수를 확인하세요.');
  if(!days)return;
  // created(밀리초 타임스탬프)가 '지금 - days일' 이전인 카드를 찾습니다. 86400000 = 하루(ms).
  const rows=store.db.prepare('SELECT id,room FROM voice_cards WHERE created<?').all(now-days*86400000);
  // voice.action(...,'delete')가 파일과 DB 행을 실제로 지웁니다.
  for(const row of rows)voice.action(row.room,row.id,'delete');
}
