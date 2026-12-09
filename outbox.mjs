import { randomUUID } from 'node:crypto';
import { cuteText, aegyoText } from './cute-tone.mjs';
export class Outbox {
  constructor(store) { this.store=store;this.db=store.db;this.locks=new Set(); }
  enqueue(room,key,text,now=Date.now()) {
    if(!text)return;
    // 귀여운 말투: 방마다 !귀염 끄기 로 끌 수 있어요. 봇이 먼저 말 거는 글(chat-opener)은 매번 애교를 더해요. 봇 자신의 글이 되돌아와도 알아보도록 저장 문구를 바꿔서 보관해요.
    const roomData=this.store.load(room);
    if(roomData&&!roomData.cuteOff){const level=roomData.cuteLevel||'보통';text=String(key).startsWith('chat-opener:')?aegyoText(text,{level}):cuteText(text,{level});}
    this.db.prepare('INSERT OR IGNORE INTO outbox(id,room,event_key,text,created,due,attempts,status) VALUES(?,?,?,?,?,?,0,?)')
      .run(randomUUID(),room,key,[...text].slice(0,200).join(''),now,now,'pending');
  }
  list(room){return this.db.prepare("SELECT id,text,created,attempts,status,due FROM outbox WHERE room=? AND status!='sent' ORDER BY created LIMIT 100").all(room);}
  retry(room,id){this.db.prepare("UPDATE outbox SET status='pending',attempts=0,created=?,due=? WHERE room=? AND id=? AND status IN ('uncertain','failed','expired')").run(Date.now(),Date.now(),room,id);}
  cancel(room,id){this.db.prepare("UPDATE outbox SET status='cancelled' WHERE room=? AND id=? AND status IN ('pending','failed')").run(room,id);}
  // 대기열에서 보낼 메시지를 꺼내 보냅니다. 기본은 한 번에 1개이고, max를 늘리면 쌓여 있는 메시지를 이어서 보냅니다.
  // (이어 보낼 때 앞 메시지와의 간격은 send 함수가 알아서 기다립니다) 한 번이라도 '보냄'이 아니면 그 자리에서 멈춥니다.
  async flush(room,send,now=Date.now(),{max=1}={}) {
    // 동일 프로세스에서 같은 방의 전송 루프가 겹치지 않게 한다. 전송 함수가 실패해도 finally에서 방 잠금을 해제한다.
    if(this.locks.has(room))return;this.locks.add(room);
    try {
     for(let count=0;count<max;count++){
      const at=count?Date.now():now;
      this.db.prepare("UPDATE outbox SET status='expired' WHERE room=? AND status='pending' AND created<?").run(room,at-600000);
      const row=this.db.prepare("SELECT * FROM outbox WHERE room=? AND status='pending' AND due<=? ORDER BY created,rowid LIMIT 1").get(room,at);
      if(!row)return;
      // Reserve before awaiting: a crash or ambiguous delivery never silently resends a message.
      this.db.prepare("UPDATE outbox SET status='sending',attempts=attempts+1 WHERE id=?").run(row.id);
      let result;try{result=await send(row.text,row);}catch{result={kind:'ambiguous'};}
      // 전송 확인, 지연, 확인 불가를 다른 상태로 저장한다. 확인할 수 없는 결과를 자동으로 성공이나 실패라 단정하지 않아 중복 발송을 피한다.
      const kind=result?.kind||'ambiguous';
      if(kind==='sent')this.db.prepare("UPDATE outbox SET status='sent' WHERE id=? AND status='sending'").run(row.id);
      else if(kind==='deferred')this.db.prepare("UPDATE outbox SET status='pending',attempts=attempts-1,due=? WHERE id=? AND status='sending'").run(now+5000,row.id);
      else if(kind==='retry'&&row.attempts<4)this.db.prepare("UPDATE outbox SET status='pending',due=? WHERE id=? AND status='sending'").run(now+Math.min(60000,5000*2**row.attempts),row.id);
      else this.db.prepare("UPDATE outbox SET status=? WHERE id=? AND status='sending'").run(kind==='ambiguous'?'uncertain':kind==='cancelled'?'cancelled':'failed',row.id);
      if(kind!=='sent'&&kind!=='cancelled')return;
     }
    }finally{this.locks.delete(room);}
  }
}
