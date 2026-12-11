// [outbox.mjs] 봇 채팅 "발송 대기열(아웃박스)".
// 역할: 봇이 방송 채팅에 보낼 문장을 SQLite `outbox` 테이블에 쌓아 두고, 한 번에 하나씩 안전하게 내보냅니다.
// 주요 export: Outbox 클래스 (enqueue / list / retry / cancel / flush).
// 연결: store(상태 저장소, db 보유)를 받아 쓰고, 실제 전송 함수(send)는 호출하는 쪽(server.mjs/spoon.mjs)이 넘겨 줍니다.
//       말투 변환은 cute-tone.mjs가 담당합니다.
// 상태 흐름: pending -> sending -> sent | pending(재시도·지연) | uncertain(전송 여부 불확실) | failed | expired | cancelled
// 알아둘 점:
//  - 중복 발송이 "누락"보다 더 나쁘다고 보아, 전송 직전에 sending으로 먼저 표시합니다. 응답을 못 받은 경우(ambiguous)는 자동 재전송하지 않고 uncertain으로 두어 DJ가 직접 재시도하게 합니다.
//  - event_key가 같은 문장은 INSERT OR IGNORE 로 한 번만 쌓입니다(이벤트 중복 처리 방지).
import { randomUUID } from 'node:crypto';
import { cuteText, aegyoText } from './cute-tone.mjs';
import { styleText } from './speech-style.mjs';
import { isOptionalKey, capReached } from './bot-volume.mjs';
export class Outbox {
  // store: 상태 저장소. db는 같은 SQLite 연결, locks는 "지금 전송 중인 방" 집합입니다(같은 프로세스 내 중복 전송 루프 방지).
  constructor(store) { this.store=store;this.db=store.db;this.locks=new Set(); }
  // 대기열에 문장 1개를 넣습니다. key는 이벤트 고유 키(같은 key는 무시되어 중복 발송을 막음), 글자 수는 스푼 채팅 한도에 맞춰 200자로 자릅니다([...text]는 이모지를 한 글자로 세기 위함).
  // delayMs: 지금부터 이만큼(밀리초) 뒤에 보내도록 due(보낼 시각)를 미룹니다. 사람이 타자 치는 시간처럼 보이게 하는 용도(기본 0=바로).
  enqueue(room,key,text,now=Date.now(),{delayMs=0}={}) {
    if(!text)return;
    // 귀여운 말투: 방마다 !귀염 끄기 로 끌 수 있어요. 봇이 먼저 말 거는 글(chat-opener)은 매번 애교를 더해요. 봇 자신의 글이 되돌아와도 알아보도록 저장 문구를 바꿔서 보관해요.
    const roomData=this.store.load(room);
    // 시간당 발언 상한(!봇상한): 이미 찼으면 먼저 말 걸기·환영·레이스 알림 같은 선택적 문장은 쌓지 않습니다. 명령어 답변·후원 감사 등은 그대로 나갑니다.
    if(isOptionalKey(key)&&capReached(this.db,roomData,now))return;
    if(roomData&&!roomData.cuteOff){const level=roomData.cuteLevel||'보통';text=String(key).startsWith('chat-opener:')?aegyoText(text,{level}):cuteText(text,{level});}
    // 말씨(!말씨 존댓말·반말·반항·섞기): 귀염을 입힌 "다음에" 말끝을 바꿉니다. 기본(존댓말)이면 아무것도 바꾸지 않습니다.
    if(roomData?.speechStyle)text=styleText(text,roomData.speechStyle,{key:String(key),now,since:roomData.speechSince||0});
    this.db.prepare('INSERT OR IGNORE INTO outbox(id,room,event_key,text,created,due,attempts,status) VALUES(?,?,?,?,?,?,0,?)')
      .run(randomUUID(),room,key,[...text].slice(0,200).join(''),now,now+Math.max(0,Number(delayMs)||0),'pending');
  }
  // DJ 화면에 보여 줄 "아직 안 나간" 메시지 목록(최대 100개, 오래된 순).
  list(room){return this.db.prepare("SELECT id,text,created,attempts,status,due FROM outbox WHERE room=? AND status!='sent' ORDER BY created LIMIT 100").all(room);}
  // 불확실·실패·만료 상태의 메시지를 DJ가 수동으로 다시 대기(pending)로 돌립니다. 시도 횟수와 생성 시각을 초기화해 만료 기준(10분)에 바로 걸리지 않게 합니다.
  retry(room,id){this.db.prepare("UPDATE outbox SET status='pending',attempts=0,created=?,due=? WHERE room=? AND id=? AND status IN ('uncertain','failed','expired')").run(Date.now(),Date.now(),room,id);}
  // 아직 안 나간(pending) 또는 실패한 메시지를 취소합니다. 이미 전송 중(sending)인 것은 취소할 수 없습니다.
  cancel(room,id){this.db.prepare("UPDATE outbox SET status='cancelled' WHERE room=? AND id=? AND status IN ('pending','failed')").run(room,id);}
  // 대기열에서 보낼 메시지를 꺼내 보냅니다. 기본은 한 번에 1개이고, max를 늘리면 쌓여 있는 메시지를 이어서 보냅니다.
  // (이어 보낼 때 앞 메시지와의 간격은 send 함수가 알아서 기다립니다) 한 번이라도 '보냄'이 아니면 그 자리에서 멈춥니다.
  // allow(row): 선택 조건. 주어지면 이 조건을 통과하는 가장 오래된 메시지만 보내고, 통과하지 못한 메시지는 pending 으로 그대로 둡니다
  // (조용 모드가 "쌓아 두기만" 할 메시지를 지키는 용도, spoon.mjs kickOutbox 참고). 조건에 걸린 메시지가 앞에 있어도 뒤의 허용된 메시지는 막히지 않습니다.
  async flush(room,send,now=Date.now(),{max=1,allow=null}={}) {
    // 동일 프로세스에서 같은 방의 전송 루프가 겹치지 않게 한다. 전송 함수가 실패해도 finally에서 방 잠금을 해제한다.
    // 잠금이 이미 있으면 아무것도 하지 않고 반환합니다(대기하지 않음). 호출자는 다음 kickOutbox 때 다시 시도하게 됩니다.
    if(this.locks.has(room))return;this.locks.add(room);
    try {
     // 반복 한 번 = 메시지 1개 처리. 중간에 보냄/취소 외의 결과가 나오면 아래에서 return 으로 루프를 빠져나갑니다.
     for(let count=0;count<max;count++){
      // at: 첫 반복은 호출자가 준 now(테스트에서 시간 고정 가능), 이어 보내는 반복은 실제 현재 시각을 씁니다. 아래에서 10분(600000ms) 넘게 못 나간 대기 메시지는 오래된 소식이므로 만료 처리합니다.
      const at=count?Date.now():now;
      this.db.prepare("UPDATE outbox SET status='expired' WHERE room=? AND status='pending' AND created<?").run(room,at-600000);
      // 조건(allow)이 없으면 가장 오래된 1개, 있으면 오래된 순 50개 중 조건을 통과하는 첫 번째(50개면 충분: 10분 지난 것은 위에서 만료 처리됨).
      const row=allow
        ?this.db.prepare("SELECT * FROM outbox WHERE room=? AND status='pending' AND due<=? ORDER BY created,rowid LIMIT 50").all(room,at).find(allow)
        :this.db.prepare("SELECT * FROM outbox WHERE room=? AND status='pending' AND due<=? ORDER BY created,rowid LIMIT 1").get(room,at);
      // 보낼 메시지가 없으면(또는 allow 조건을 통과한 것이 없으면) 종료합니다.
      if(!row)return;
      // Reserve before awaiting: a crash or ambiguous delivery never silently resends a message.
      this.db.prepare("UPDATE outbox SET status='sending',attempts=attempts+1 WHERE id=?").run(row.id);
      // send(text,row) 는 {kind:'sent'|'deferred'|'retry'|'cancelled'|'failed'|'ambiguous'} 를 돌려줘야 합니다. 예외가 나면 '전달됐는지 모름'(ambiguous)으로 처리해 중복 발송을 피합니다.
      let result;try{result=await send(row.text,row);}catch{result={kind:'ambiguous'};}
      // 전송 확인, 지연, 확인 불가를 다른 상태로 저장한다. 확인할 수 없는 결과를 자동으로 성공이나 실패라 단정하지 않아 중복 발송을 피한다.
      // 결과 상태별 DB 갱신(모두 status='sending' 인 행만 바꿔 다른 경로가 먼저 바꾼 상태를 덮어쓰지 않음):
      //   sent: 보냄 완료.  deferred: 시도 횟수를 되돌리고 5초(5000ms) 뒤로 미룸(예: 전송 간격 제한).
      //   retry: attempts<4 일 때만 5초*2^시도횟수(최대 60초) 후 재시도, 4회째부터는 failed.  ambiguous: uncertain(자동 재전송 금지, DJ 가 수동 재시도).  cancelled/그 외: cancelled/failed.
      const kind=result?.kind||'ambiguous';
      if(kind==='sent')this.db.prepare("UPDATE outbox SET status='sent' WHERE id=? AND status='sending'").run(row.id);
      else if(kind==='deferred')this.db.prepare("UPDATE outbox SET status='pending',attempts=attempts-1,due=? WHERE id=? AND status='sending'").run(now+5000,row.id);
      else if(kind==='retry'&&row.attempts<4)this.db.prepare("UPDATE outbox SET status='pending',due=? WHERE id=? AND status='sending'").run(now+Math.min(60000,5000*2**row.attempts),row.id);
      else this.db.prepare("UPDATE outbox SET status=? WHERE id=? AND status='sending'").run(kind==='ambiguous'?'uncertain':kind==='cancelled'?'cancelled':'failed',row.id);
      // 보냄/취소가 아니면(지연·재시도·불확실·실패) 순서를 지키기 위해 뒤 메시지를 건너뛰지 않고 여기서 멈춥니다.
      if(kind!=='sent'&&kind!=='cancelled')return;
     }
    }finally{this.locks.delete(room);}
  }
}
