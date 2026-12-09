// [profile-bridge.mjs] 실제 스푼 봇 프로필(이름·사진) 변경을 "운영 PC의 브라우저 확장"에 맡기는 작업 대기열.
// 주요 export: ProfileBridge 클래스 (authorize / enqueue / claim / finish / status / forget).
// 흐름: DJ가 관리 화면에서 저장 -> enqueue(pending) -> 확장이 주기적으로 claim(applying) -> 스푼에서 적용 후 finish(succeeded|failed).
// 연결: server.mjs의 프로필 관련 라우트가 호출하고, 확장 소스는 extensions/profile-bridge/ 에 있습니다(profile-extension-zip.mjs가 ZIP으로 배포).
// 보안:
//  - 확장은 PROFILE_BRIDGE 설정의 key를 Bearer 토큰으로 보내 인증하며, 비교는 timingSafeEqual 입니다.
//  - 작업은 한 번에 1건(slot=1 한 행)만 처리해 서로 다른 방의 요청이 섞이지 않게 합니다.
//  - 실패 원인에 인증 헤더가 섞일 수 있으므로 원본 오류를 저장하지 않고 고정 문구만 저장합니다.
import {randomUUID,timingSafeEqual} from 'node:crypto';
// status가 붙은 Error를 만드는 헬퍼(server.mjs가 HTTP 상태로 변환).
const fail=(message,status=400)=>Object.assign(Error(message),{status});

export class ProfileBridge {
  // config: {botId, key} 또는 null(기능 꺼짐). botId는 숫자 문자열, key는 64자 hex만 허용합니다. seen은 확장이 마지막으로 인증한 시각(온라인 표시용).
  constructor(store,config=null,{now=Date.now}={}){
    this.store=store;this.now=now;this.seen=0;this.config=config;
    if(config&&(!/^[1-9]\d{0,14}$/.test(config.botId)||!/^[a-f0-9]{64}$/.test(config.key)))throw Error('프로필 연결 설정을 확인하세요.');
    store.db.exec('CREATE TABLE IF NOT EXISTS profile_bridge_job (slot INTEGER PRIMARY KEY CHECK(slot=1), data TEXT NOT NULL)');
  }
  // 운영자가 프로필 연결을 설정했는지 여부.
  get enabled(){return !!this.config;}
  // Authorization 헤더의 Bearer 키를 상수 시간 비교로 검증합니다. 길이가 다르면 timingSafeEqual이 예외를 던지므로 길이를 먼저 비교합니다. 성공하면 "확장 온라인" 시각을 갱신합니다.
  authorize(header){
    const value=String(header||'').replace(/^Bearer /,'');
    const a=Buffer.from(value),b=Buffer.from(this.config?.key||'');
    if(!this.enabled||a.length!==b.length||!timingSafeEqual(a,b))throw fail('프로필 연결 인증이 필요합니다.',401);
    this.seen=this.now();
  }
  // 현재 작업(없으면 null)을 DB에서 읽습니다.
  read(){const row=this.store.db.prepare('SELECT data FROM profile_bridge_job WHERE slot=1').get();return row?JSON.parse(row.data):null;}
  // 현재 작업을 upsert 합니다(항상 slot=1).
  write(job){this.store.db.prepare('INSERT INTO profile_bridge_job VALUES(1,?) ON CONFLICT(slot) DO UPDATE SET data=excluded.data').run(JSON.stringify(job));}
  // 방을 삭제할 때 그 방의 대기 작업이 남지 않게 지웁니다.
  forget(room){if(this.read()?.room===room)this.store.db.prepare('DELETE FROM profile_bridge_job WHERE slot=1').run();}
  // 스푼 연결에 동의(토큰 보관)한 방인지 확인합니다. 연결되지 않은 방은 실제 프로필 변경을 허용하지 않습니다.
  connected(room){return !!this.store.load(room)&&!!this.store.db.prepare('SELECT 1 FROM tokens WHERE room=?').get(room);}
  // 화면에 보여 줄 상태. 확장은 90초 안에 접속했으면 online, applying이 3분 넘게 끝나지 않으면 결과를 알 수 없음(uncertain)으로 표시합니다. 다른 방의 작업 내용은 노출하지 않습니다(own 확인).
  status(room){
    const job=this.read(),own=job?.room===room;
    return {enabled:this.enabled,online:this.enabled&&this.seen>0&&this.now()-this.seen<90000,botId:this.config?.botId||'',state:own?(job.status==='applying'&&this.now()-job.started>180000?'uncertain':job.status):'idle',busy:!!job&&['pending','applying'].includes(job.status),message:own?job.message||'':'',updatedAt:own?job.updated:0};
  }
  // 새 변경 요청을 등록하고 작업 ID를 돌려줍니다. 기능이 꺼져 있으면 503, 미연결 방이면 403, 앞선 작업이 처리 중이면 409.
  enqueue(room,profile){
    if(!this.enabled)throw fail('운영자가 실제 스푼 프로필 연결을 먼저 설정해야 합니다.',503);
    if(!this.connected(room))throw fail('연결된 DJ 계정에서만 실제 스푼 프로필을 변경할 수 있습니다.',403);
    const old=this.read();if(old&&['pending','applying'].includes(old.status))throw fail('앞선 스푼 프로필 변경이 처리 중입니다. 결과 확인 후 다시 저장해주세요.',409);
    const now=this.now(),job={id:randomUUID(),room,profile,status:'pending',updated:now};this.write(job);return job.id;
  }
  // 확장이 가져갈 작업을 하나 꺼내 applying으로 표시합니다. 그 사이 DJ 연결이 해제됐으면 사진 데이터를 버리고 실패로 마감합니다.
  claim(){
    const job=this.read();if(!job||job.status!=='pending')return null;
    if(!this.connected(job.room)){this.write({...job,profile:undefined,status:'failed',message:'DJ 연결이 해제되어 취소했습니다.',updated:this.now()});return null;}
    const started=this.now();this.write({...job,status:'applying',started,updated:started});
    return {id:job.id,botId:this.config.botId,profile:job.profile};
  }
  // 확장이 결과(ok 여부)를 보고합니다. 이미 마감된 같은 작업의 중복 보고는 무시(멱등)하고, 처리 중이 아닌 작업이면 409. 프로필 원본 데이터는 마감 시 지웁니다.
  finish(input){
    const job=this.read();if(job?.id===input.id&&['succeeded','failed'].includes(job.status))return;
    if(!job||job.id!==input.id||job.status!=='applying')throw fail('처리 중인 프로필 요청이 아닙니다.',409);
    const result=input.ok===true;
    // Do not persist raw browser/network errors, which may include authentication headers.
    this.write({...job,profile:undefined,status:result?'succeeded':'failed',message:result?'스푼에서 저장을 확인했습니다.':'스푼 저장을 확인하지 못했습니다. 운영 PC의 확장 기능에서 연결 상태를 확인해주세요.',updated:this.now()});
  }
}
