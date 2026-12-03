import {randomUUID,timingSafeEqual} from 'node:crypto';
const fail=(message,status=400)=>Object.assign(Error(message),{status});

export class ProfileBridge {
  constructor(store,config=null,{now=Date.now}={}){
    this.store=store;this.now=now;this.seen=0;this.config=config;
    if(config&&(!/^[1-9]\d{0,14}$/.test(config.botId)||!/^[a-f0-9]{64}$/.test(config.key)))throw Error('프로필 연결 설정을 확인하세요.');
    store.db.exec('CREATE TABLE IF NOT EXISTS profile_bridge_job (slot INTEGER PRIMARY KEY CHECK(slot=1), data TEXT NOT NULL)');
  }
  get enabled(){return !!this.config;}
  authorize(header){
    const value=String(header||'').replace(/^Bearer /,'');
    const a=Buffer.from(value),b=Buffer.from(this.config?.key||'');
    if(!this.enabled||a.length!==b.length||!timingSafeEqual(a,b))throw fail('프로필 연결 인증이 필요합니다.',401);
    this.seen=this.now();
  }
  read(){const row=this.store.db.prepare('SELECT data FROM profile_bridge_job WHERE slot=1').get();return row?JSON.parse(row.data):null;}
  write(job){this.store.db.prepare('INSERT INTO profile_bridge_job VALUES(1,?) ON CONFLICT(slot) DO UPDATE SET data=excluded.data').run(JSON.stringify(job));}
  forget(room){if(this.read()?.room===room)this.store.db.prepare('DELETE FROM profile_bridge_job WHERE slot=1').run();}
  connected(room){return !!this.store.load(room)&&!!this.store.db.prepare('SELECT 1 FROM tokens WHERE room=?').get(room);}
  status(room){
    const job=this.read(),own=job?.room===room;
    return {enabled:this.enabled,online:this.enabled&&this.seen>0&&this.now()-this.seen<90000,botId:this.config?.botId||'',state:own?(job.status==='applying'&&this.now()-job.started>180000?'uncertain':job.status):'idle',busy:!!job&&['pending','applying'].includes(job.status),message:own?job.message||'':'',updatedAt:own?job.updated:0};
  }
  enqueue(room,profile){
    if(!this.enabled)throw fail('운영자가 실제 스푼 프로필 연결을 먼저 설정해야 합니다.',503);
    if(!this.connected(room))throw fail('연결된 DJ 계정에서만 실제 스푼 프로필을 변경할 수 있습니다.',403);
    const old=this.read();if(old&&['pending','applying'].includes(old.status))throw fail('앞선 스푼 프로필 변경이 처리 중입니다. 결과 확인 후 다시 저장해주세요.',409);
    const now=this.now(),job={id:randomUUID(),room,profile,status:'pending',updated:now};this.write(job);return job.id;
  }
  claim(){
    const job=this.read();if(!job||job.status!=='pending')return null;
    if(!this.connected(job.room)){this.write({...job,profile:undefined,status:'failed',message:'DJ 연결이 해제되어 취소했습니다.',updated:this.now()});return null;}
    const started=this.now();this.write({...job,status:'applying',started,updated:started});
    return {id:job.id,botId:this.config.botId,profile:job.profile};
  }
  finish(input){
    const job=this.read();if(job?.id===input.id&&['succeeded','failed'].includes(job.status))return;
    if(!job||job.id!==input.id||job.status!=='applying')throw fail('처리 중인 프로필 요청이 아닙니다.',409);
    const result=input.ok===true;
    // Do not persist raw browser/network errors, which may include authentication headers.
    this.write({...job,profile:undefined,status:result?'succeeded':'failed',message:result?'스푼에서 이름과 사진 저장을 확인했습니다.':'스푼 저장을 확인하지 못했습니다. 운영 PC의 확장 기능에서 연결 상태를 확인해주세요.',updated:this.now()});
  }
}
