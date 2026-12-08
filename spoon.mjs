import {hasScope,followResult,followDone} from './bot-follow.mjs';
import {setAutomation} from './automation.mjs';
import {Outbox} from './outbox.mjs';
import {taggedMessage} from './bot-tag.mjs';
import {expireQuizRounds,autoQuizCandidate,autoQuizDelivered} from './quiz.mjs';
import {autoChatCandidate} from './extras.mjs';
import {takeDueTimers,timerDoneText} from './dj-tools.mjs';
import {ScreenCapture} from './screen-capture.mjs';
import {DonationVoice} from './donation-voice.mjs';
import {expandWeatherTokens,hasWeatherTokens} from './weather-extras.mjs';
import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'node:crypto';
// 방송 시작 전(404)에는 최대 10초 간격으로 다시 확인해 DJ가 방송을 켜면 10초 안에 연결합니다.
// 오류로 실패한 경우에만 간격을 최대 60초까지 늘립니다.
export const LIVE_WAIT_MAX=10000;
export function liveRetryDelay(backoff,waitingForLive){return waitingForLive?Math.min(backoff,LIVE_WAIT_MAX):backoff;}
const REGIONS={kr:'https://kr-openapi.spooncast.net',jp:'https://jp-openapi.spooncast.net'};
export function spoonRegion(env={}){const region=String(env.SPOON_REGION||'kr').toLowerCase();if(!REGIONS[region])throw Error('SPOON_REGION은 kr 또는 jp여야 합니다.');return region;}
// SPOON_API_BASE exists only so tests can point at a local mock; it is ignored in production.
export function apiBase(env={}){if(env.SPOON_API_BASE&&env.NODE_ENV!=='production')return String(env.SPOON_API_BASE).replace(/\/$/,'');return REGIONS[spoonRegion(env)];}
export function seal(data,key){const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',Buffer.from(key,'hex'),iv);const encrypted=Buffer.concat([c.update(JSON.stringify(data),'utf8'),c.final()]);return Buffer.concat([iv,c.getAuthTag(),encrypted]).toString('base64');}
export function unseal(text,key){const b=Buffer.from(text,'base64'),c=createDecipheriv('aes-256-gcm',Buffer.from(key,'hex'),b.subarray(0,12));c.setAuthTag(b.subarray(12,28));return JSON.parse(Buffer.concat([c.update(b.subarray(28)),c.final()]).toString('utf8'));}
export async function* frames(body){
  const reader=body.pipeThrough(new TextDecoderStream()).getReader();let buffer='';
  try{for(;;){const {value,done}=await reader.read();if(done)break;buffer+=value;let match;while((match=/\r?\n\r?\n/.exec(buffer))){const block=buffer.slice(0,match.index);buffer=buffer.slice(match.index+match[0].length);const frame={id:'',event:'message',data:[]};for(const line of block.split(/\r?\n/)){if(line.startsWith(':'))continue;const p=line.indexOf(':');if(p<0)continue;const field=line.slice(0,p),v=line.slice(p+1).replace(/^ /,'');if(field==='data')frame.data.push(v);else if(field==='event'||field==='id')frame[field]=v;}if(frame.data.length)yield {...frame,data:JSON.parse(frame.data.join('\n'))};}if(buffer.length>1000000)throw Error('SSE frame too large');}}
  finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
export class Spoon {
  constructor(store,engine,env){this.store=store;this.engine=engine;this.env=env;this.base=apiBase(env);this.outbox=new Outbox(store);this.captures=new ScreenCapture(store);this.donationVoice=new DonationVoice();this.store.db.exec("UPDATE outbox SET status='uncertain' WHERE status='sending'");this.running=new Map();this.status=new Map();this.phases=new Map();this.refreshes=new Map();this.authEpochs=new Map();this.sendTimes=new Map();this.sendEpochs=new Map();this.greeted=new Set();this.timers=new Map();}
  configured(){return !!(this.env.SPOON_CLIENT_ID&&this.env.SPOON_CLIENT_SECRET&&/^[a-fA-F0-9]{64}$/.test(this.env.TOKEN_KEY||''));}
  // DJ별 봇 계정 앱 (bot-app.mjs). 없으면 서버 공용 앱(공용 봇 계정)을 씁니다.
  botApp(room){this.store.db.exec('CREATE TABLE IF NOT EXISTS bot_apps(room TEXT PRIMARY KEY,data TEXT NOT NULL)');const row=this.store.db.prepare('SELECT data FROM bot_apps WHERE room=?').get(room);return row?unseal(row.data,this.env.TOKEN_KEY):null;}
  saveBotApp(room,app){this.botApp(room);this.store.db.prepare('INSERT INTO bot_apps VALUES(?,?) ON CONFLICT(room) DO UPDATE SET data=excluded.data').run(room,seal(app,this.env.TOKEN_KEY));}
  removeBotApp(room){this.botApp(room);this.store.db.prepare('DELETE FROM bot_apps WHERE room=?').run(room);}
  creds(room,own){if(!own)return {id:this.env.SPOON_CLIENT_ID,secret:this.env.SPOON_CLIENT_SECRET};const app=this.botApp(room);if(!app)throw Error('내 봇 계정 앱 정보가 없습니다. 관리 화면에서 다시 연결해주세요.');return {id:app.clientId,secret:app.clientSecret};}
  // 지금 연결이 DJ 봇 계정 앱으로 된 것인지 (토큰에 app:'own' 표시)
  usesOwnApp(room){const row=this.store.db.prepare('SELECT data FROM tokens WHERE room=?').get(room);if(!row)return false;try{return unseal(row.data,this.env.TOKEN_KEY).app==='own';}catch{return false;}}
  botAppStatus(room){const app=this.botApp(room);return {saved:!!app,hint:app?app.clientId.slice(0,4)+'…':'',active:this.usesOwnApp(room)};}
  async tokenRequest(fields,creds={id:this.env.SPOON_CLIENT_ID,secret:this.env.SPOON_CLIENT_SECRET}){const res=await fetch(`${this.base}/v1/oauth/token`,{method:'POST',headers:{Authorization:`Basic ${Buffer.from(`${creds.id}:${creds.secret}`).toString('base64')}`,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(fields),signal:AbortSignal.timeout(15000)});if(!res.ok)throw Error(`Spoon 인증 실패 (${res.status}). 새로 연결해주세요.`);return {...await res.json(),expiresAt:Date.now()+3600000};}
  saveToken(room,t){t.region=spoonRegion(this.env);t.expiresAt=Date.now()+(t.expires_in||3600)*1000;this.store.db.prepare('INSERT INTO tokens VALUES(?,?) ON CONFLICT(room) DO UPDATE SET data=excluded.data').run(room,seal(t,this.env.TOKEN_KEY));this.refreshes.delete(room);}
  async access(room){
    if(this.refreshes.has(room))return this.refreshes.get(room);
    const row=this.store.db.prepare('SELECT data FROM tokens WHERE room=?').get(room);if(!row)throw Error('스푼 연결이 필요합니다.');const t=unseal(row.data,this.env.TOKEN_KEY);const authEpoch=this.authEpochs.get(room)||0;if((t.region||'kr')!==spoonRegion(this.env))throw Error('스푼 지역이 변경되었습니다. 계정을 다시 연결하세요.');
    if(Date.now()<t.expiresAt-300000)return t.access_token;
    const replacement=()=>{const current=this.store.db.prepare('SELECT data FROM tokens WHERE room=?').get(room);if(current&&current.data!==row.data){const newer=unseal(current.data,this.env.TOKEN_KEY);if(newer.expiresAt>Date.now())return newer.access_token;}return null;};
    const p=(async()=>{let next;try{next=await this.tokenRequest({grant_type:'refresh_token',refresh_token:t.refresh_token},this.creds(room,t.app==='own'));}catch(error){const newer=replacement();if(newer)return newer;throw error;}const newer=replacement();if(newer)return newer;if((this.authEpochs.get(room)||0)!==authEpoch||!this.store.db.prepare('SELECT 1 FROM tokens WHERE room=?').get(room))throw Error('스푼 연결이 해제되었습니다.');if(t.app)next.app=t.app;this.saveToken(room,next);return next.access_token;})();this.refreshes.set(room,p);try{return await p;}finally{if(this.refreshes.get(room)===p)this.refreshes.delete(room);}
  }
  async disconnect(room){
    const row=this.store.db.prepare('SELECT data FROM tokens WHERE room=?').get(room);
    this.authEpochs.set(room,(this.authEpochs.get(room)||0)+1);this.stop(room);this.refreshes.delete(room);
    this.store.db.prepare('DELETE FROM tokens WHERE room=?').run(room);
    if(this.store.load(room))this.store.transaction(room,r=>{delete r.botCall;delete r.screenCapture;});
    this.store.db.prepare("DELETE FROM outbox WHERE room=?").run(room);
    let revoked=!row;
    if(row)try{const t=unseal(row.data,this.env.TOKEN_KEY),c=this.creds(room,t.app==='own');const res=await fetch(this.base+'/v1/oauth/revoke',{method:'POST',headers:{Authorization:'Basic '+Buffer.from(c.id+':'+c.secret).toString('base64'),'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({token:t.refresh_token||t.access_token,token_type_hint:t.refresh_token?'refresh_token':'access_token'}),signal:AbortSignal.timeout(10000)});revoked=res.ok;}catch{}
    for(const key of this.greeted)if(key.startsWith(room+':'))this.greeted.delete(key);
    for(const key of this.timers.keys())if(key.startsWith(room+':'))this.timers.delete(key);
    return {revoked};
  }
  // ownRoom: DJ가 자기 봇 계정 앱으로 다시 연결할 때 그 방송 ID (같은 DJ 계정으로 로그인해야 함)
  async connect(code,{handle,ownRoom=''}={}){
    const token=await this.tokenRequest({grant_type:'authorization_code',code,redirect_uri:`${this.env.PUBLIC_URL}/oauth/callback`},this.creds(ownRoom,!!ownRoom));
    const res=await fetch(`${this.base}/v1/me`,{headers:{Authorization:`Bearer ${token.access_token}`},signal:AbortSignal.timeout(15000)});
    if(!res.ok)throw Error('DJ 정보를 확인할 수 없습니다. me.read 권한을 확인하세요.');
    const {userId}=await res.json();
    if(!userId)throw Error('DJ ID가 없습니다.');
    if(ownRoom&&String(userId)!==String(ownRoom))throw Error('내 봇 계정으로 연결하려면 스푼 로그인 창에서 이 방송의 DJ 계정(봇 계정 말고 방송하는 본인 계정)으로 로그인해야 합니다.');
    if(ownRoom)token.app='own';
    this.store.create(userId,`DJ ${userId.slice(0,6)}`);
    const enableAutomation=this.env.AUTO_OPERATIONS==='1'&&this.store.load(userId).automation===undefined;
    // @아이디는 DJ가 입력한 표시용 값입니다. 연결 권한과 방송은 스푼에서 확인한 userId로 결정합니다.
    if(handle||enableAutomation)this.store.transaction(userId,r=>{
      if(handle)r.spoonHandle=handle;
      if(enableAutomation)setAutomation(r,true);
    });
    this.store.transaction(userId,r=>{r.ownBot=!!ownRoom;if(ownRoom)r.settings.botNameTag=false;}); // 내 봇 계정이면 스푼 닉네임이 곧 봇 이름이라 이름표가 필요 없음
    this.stop(userId);this.saveToken(userId,token);this.start(userId);return userId;
  }
  async send(room,message){return (await this.sendDetailed(room,message)).kind==='sent';}
  async summon(room){
    if(!this.configured())throw Error('서버의 스푼 연결 설정을 확인해주세요.');
    await this.access(room);
    // Keep an active stream: opening a second stream would evict the first one.
    if(this.running.has(room)&&this.store.load(room)?.live)return {connected:true};
    this.stop(room);this.start(room);return {connected:false};
  }
  // 스푼 채팅 한 건을 처리합니다. AI 답을 기다리는 몇 초 동안 뒤에 온 채팅·후원·입장 알림이 줄을 서지 않도록 처리 끝을 기다리지 않고(백그라운드) 바로 다음 이벤트로 넘어갑니다.
  // 한 방에서 처리 중인 채팅이 6개 이상 밀리면 그때만 하나가 끝날 때까지 잠깐 기다려 한꺼번에 몰리는 것을 막습니다.
  // 오류는 연결 루프를 끊지 않고 운영 기록에만 남깁니다.
  async runChatEvent(room,payload){
    this.inflight??=new Map();
    const running=this.inflight.get(room)??new Set();this.inflight.set(room,running);
    if(running.size>=6)await Promise.race([...running]);
    const task=(async()=>{
      try{const out=await this.engine.handleAsync(room,payload);if(out.text)this.kickOutbox(room);}
      catch(error){try{this.store.log(room,'system','chat-handle-error',{message:String(error?.message||error).slice(0,120)});}catch{/* 기록 실패가 처리를 막지 않게 */}}
      finally{running.delete(task);}
    })();
    running.add(task);
  }
  // 전송 대기열을 기다리지 않고 비우기 시작합니다. 이벤트 처리를 막지 않으려고 await 없이 두며, 쌓인 메시지는 간격을 지키며 이어서 보냅니다.
  // 생일 축하는 다른 메시지처럼 전송 대기열에 넣어 응답 간격을 지키며 보냅니다.
  queueBirthday(room,user){
    try{const text=this.engine.birthdayGreeting(room,user,Date.now());if(text){this.outbox.enqueue(room,`birthday:${user.id}:${new Date(Date.now()+9*3600000).toISOString().slice(0,10)}`,text);this.kickOutbox(room);return true;}}catch{}
    return false;
  }
  kickOutbox(room){void this.outbox.flush(room,(text,row)=>this.deliverOutbox(room,text,row),Date.now(),{max:8}).catch(()=>{});}
  async deliverOutbox(room,text,row){
    // 봇이 꺼져 있는 동안 쌓인 메시지(환영·후원 감사·안내 등)는 보내지 않고 버립니다. 켜기/끄기 확인 메시지만 보냅니다.
    if(!row.event_key.startsWith('bot-power:')&&this.store.load(room)?.settings.botOff)return {kind:'cancelled'};
    if(!row.event_key.startsWith('chat-opener:'))return this.sendDetailed(room,text,{wait:true});
    const conversation=this.engine.conversation;
    if(!conversation.canDeliverOpener(this.store.load(room),row.created,Date.now()))return {kind:'cancelled'};
    const result=await this.sendDetailed(room,text,{openerCreated:row.created});
    if(result.kind==='sent'&&this.store.load(room)?.live){
      const now=Date.now();
      conversation.openerDelivered(room,text,now);
      this.store.transaction(room,r=>{r.lastResponse=now;this.store.log(room,'system','chat-opener',{},now);});
    }
    return result;
  }
  // wait가 true이면 앞 메시지와의 최소 간격(응답 간격)이 지날 때까지 잠깐 기다렸다가 보냅니다. (쌓인 답장을 버리거나 5초씩 미루지 않고 바로 이어서 내보내기 위해)
  async sendDetailed(room,message,{wait=false,openerCreated}={}){
    if(!message)return {kind:'failed'};
    let now=Date.now(),r;
    for(let guard=0;guard<6;guard++){
      now=Date.now();r=this.store.load(room);if(!r?.live)return {kind:'deferred'};
      const remain=(this.sendTimes.get(room)||0)+r.settings.responseGap*1000-now;
      if(remain<=0)break;
      if(!wait||remain>10000||guard===5){this.store.log(room,'system','chat-suppressed',{reason:'response-gap'});return {kind:'deferred'};}
      await new Promise(resolve=>setTimeout(resolve,remain+15));
    }
    this.sendTimes.set(room,now);
    const epoch=this.sendEpochs.get(room)||0;
    // A single concise message; never flood a room to paginate a long result.
    // DJ가 '봇 이름 표시'를 켜면 채팅 앞에 [봇이름]을 붙입니다.
    const tagged=taggedMessage(r.settings,message),clipped=tagged.length>200?tagged.slice(0,196)+'…':tagged;
    try{
      const token=await this.access(room);
      if((this.sendEpochs.get(room)||0)!==epoch||!this.store.load(room)?.live)return {kind:'deferred'};
      if(openerCreated!==undefined&&!this.engine.conversation.canDeliverOpener(this.store.load(room),openerCreated,Date.now()))return {kind:'cancelled'};
      const res=await fetch(`${this.base}/v1/live/chat`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({message:clipped}),signal:AbortSignal.timeout(10000)});
      // 응답 간격은 스푼에 실제로 도착한 때부터 셉니다. (보내기 시작한 때부터 세면, PC가 느려 앞 전송이 오래 걸릴 때 다음 메시지가 1초도 안 돼 붙어서 도착함)
      if((this.sendTimes.get(room)||0)===now)this.sendTimes.set(room,Date.now());
      if(!res.ok)this.store.log(room,'system','chat-send-failed',{status:res.status});return {kind:res.ok?'sent':res.status===429?'retry':res.status>=500?'ambiguous':'failed'};
    }catch{if((this.sendEpochs.get(room)||0)===epoch)this.store.log(room,'system','chat-send-failed',{reason:'connection-or-authentication'});return {kind:'ambiguous'};}
  }
  stop(room){this.sendEpochs.set(room,(this.sendEpochs.get(room)||0)+1);this.running.get(room)?.abort();this.running.delete(room);this.donationVoice.clear(room);if(this.store.load(room))this.setLive(room,false);this.status.set(room,'연결 중지');}
  // 연결 단계(waiting·connected·reconsent·blocked·replaced·retrying)와 그 단계가 시작된 시각·마지막 확인 시각을 기억합니다.
  setPhase(room,phase){const prev=this.phases.get(room),now=Date.now();this.phases.set(room,{phase,since:prev?.phase===phase?prev.since:now,lastCheck:now});}
  connectionInfo(room){return this.phases.get(room)||null;}
  // 방송 채팅에 DJ 본인이 말하면 스푼이 보내 준 닉네임(과 @아이디가 있으면 그것)을 기억해, 어떤 계정이 연결됐는지 화면에 보여 줍니다.
  rememberDj(room,user){
    if(String(user?.id)!==String(room))return;
    const nickname=typeof user.nickname==='string'?user.nickname.trim().slice(0,40):'',tag=typeof user.tag==='string'?user.tag.trim().replace(/^@/,'').slice(0,40):'';
    if(!nickname&&!tag)return;const r=this.store.load(room);if(!r||(r.djProfile?.nickname||'')===nickname&&(r.djProfile?.tag||'')===tag)return;
    this.store.transaction(room,x=>{x.djProfile={...(nickname?{nickname}:{}),...(tag?{tag}:{})};});
  }
  start(room){if(this.running.has(room)||!this.configured()||!this.store.db.prepare('SELECT 1 FROM tokens WHERE room=?').get(room))return;const controller=new AbortController();this.running.set(room,controller);void this.loop(room,controller).catch(()=>{});}
  async loop(room,controller){let backoff=5000;const signal=controller.signal;
    try{while(!signal.aborted){
      let waitingForLive=false;
      try{
        this.status.set(room,'방송 대기 / 연결 중');
        const token=await this.access(room);if(signal.aborted)return;
        const res=await fetch(`${this.base}/v1/live/events`,{headers:{Authorization:`Bearer ${token}`,Accept:'text/event-stream'},signal:AbortSignal.any([signal,AbortSignal.timeout(65*60*1000)])});
        if(signal.aborted)return;
        if(res.status===404){this.setLive(room,false);this.status.set(room,'방송 시작 대기');this.setPhase(room,'waiting');waitingForLive=true;}
        else if(res.status===401||res.status===403){let body='';try{body=(await res.text()).slice(0,2000);}catch{}const blocked=res.status===403&&body.includes('OAPI_MNGR_0209');this.setLive(room,false);this.setPhase(room,blocked?'blocked':'reconsent');this.status.set(room,blocked?'봇 차단됨 — 차단을 풀면 자동으로 다시 연결':`재연결 또는 권한 확인 필요 (${res.status})`);
          // 강퇴·차단된 봇은 DJ가 차단을 풀 때까지 403이 옵니다. 멈추지 않고 방송 대기와 같은 간격(최대 10초)으로 계속 확인해, 풀리면 바로 다시 붙습니다.
          if(!blocked)return;waitingForLive=true;}
        else if(!res.ok)throw Error(`API ${res.status}`);
        else {
          this.setLive(room,true);this.status.set(room,'방송 연결됨');this.setPhase(room,'connected');backoff=5000;void this.ensureFollow(room).catch(()=>{});
          for await(const f of frames(res.body)){
            if(signal.aborted)return;
            if(f.event==='end'){
              this.donationVoice.clear(room);
              if(f.data.reason==='DUPLICATE_CONNECTION'){this.status.set(room,'다른 서버가 연결됨 — 재연결 중지');this.setLive(room,false);this.setPhase(room,'replaced');return;}
              if(f.data.reason==='LIVE_ENDED'){for(const k of this.greeted)if(k.startsWith(room+':'))this.greeted.delete(k);this.store.transaction(room,r=>r.introDueAt=null);}
              break;
            }
            if(f.event==='chat'){
              const {data}=f;const cfg=this.store.load(room).settings;
              const banned=cfg.bannedWords.some(w=>String(data.message).includes(w));
              if(banned)this.store.log(room,data.user.id,'banned-word',{message:data.message});
              if(!banned){
                const fromDj=data.isDj===true||String(data.user.id)===String(room);
                if(cfg.chatOpenerEnabled&&(!fromDj||!this.engine.isBotEcho(room,data.message,Date.now())))this.engine.conversation.noteActivity(room,Date.now());
                if(!fromDj)this.engine.conversation.noteSpeaker(room,data.user.id,data.user.nickname,Date.now());
                if(!fromDj){this.queueBirthday(room,data.user);try{this.engine.visit(room,data.user,Date.now(),{greet:false});}catch{}}
                const chat={...data,id:createHash('sha256').update(f.id||`${data.sentTime}:${data.user.id}:${data.message}`).digest('hex'),delivery:true};
                this.donationVoice.chat(room,chat);
                this.engine.noteSeen(room,data.user);if(fromDj)this.rememberDj(room,data.user);await this.runChatEvent(room,chat);
              }
            }else if(f.event==='presence'){
              this.engine.recordSpoonTemperature(room,f.data);
              try{this.engine.trackJoin(room,{...f.data.user,isManager:f.data.isManager===true},Date.now());}catch{}
              const birthday=this.queueBirthday(room,f.data.user);
              // 방문은 입장 인사보다 먼저, noteSeen보다도 먼저 기록해야 오늘 첫 입장인지·처음 보는 청취자인지 알 수 있습니다.
              let welcome=null;try{welcome=this.engine.visit(room,f.data.user,Date.now());}catch{}
              this.engine.noteSeen(room,f.data.user);const key=`${room}:${f.data.user.id}`;if(!this.greeted.has(key)){this.greeted.add(key);const s=this.store.load(room).settings;
              // 생일 축하를 보냈으면 같은 사람에게 입장 인사를 한 번 더 하지 않습니다.
              welcome??=(s.welcome||'').replaceAll('{name}',f.data.user.nickname||'청취자'); // 방문 기록에 실패해도 기본 인사는 합니다.
              if(welcome&&!birthday){this.outbox.enqueue(room,'presence:'+createHash('sha256').update(f.id||`${f.data.time}:${f.data.user.id}`).digest('hex'),welcome);if(!s.quiet)this.kickOutbox(room);}}
            }else if(f.event==='like'){
              const out=this.engine.likeGreeting(room,{...f.data,id:f.id||`${f.data.time}:${f.data.user.id}`},{commit:false});
              if(out.text&&await this.send(room,out.text))this.engine.recordLike(room,out.receipt);
            }else if(f.event==='donation'){
              this.captures.record(room,f);
              this.engine.noteSeen(room,f.data.user);
              const s=this.store.load(room).settings;
              // 후원 한 건의 처리(대결 합산·감사 인사·후원 보상·큰 후원 복권)는 로컬 테스트의 '모의 후원'과 같은 코드(engine.processDonation)를 씁니다.
              const result=this.engine.processDonation(room,{id:f.id,data:f.data});
              this.donationVoice.donation(room,f,s.bannedWords);
              for(const message of result.messages)this.outbox.enqueue(room,message.key,message.text);
              // 조용 모드가 꺼져 있으면 쌓인 메시지를 간격을 지키며 이어서 보냅니다. (기다리지 않아 다음 이벤트 처리를 막지 않음)
              if(!s.quiet&&result.messages.length)this.kickOutbox(room);
            }
          }
          if(signal.aborted)return;
          this.setLive(room,false);
        }
      }catch(e){if(signal.aborted)return;this.setLive(room,false);this.status.set(room,'연결 재시도 중');this.setPhase(room,'retrying');this.store.log(room,'system','connection-error',{message:e.message});}
      const wait=liveRetryDelay(backoff,waitingForLive);
      await new Promise(resolve=>{const timer=setTimeout(done,wait);function done(){clearTimeout(timer);signal.removeEventListener('abort',done);resolve();}signal.addEventListener('abort',done,{once:true});});backoff=Math.min(60000,backoff*1.5);
    }}finally{if(this.running.get(room)===controller&&this.store.load(room)){this.setLive(room,false);this.running.delete(room);}}
  }
  setLive(room,live){this.store.transaction(room,r=>{this.engine.syncBuffs(r);if(r.live!==live){r.listenerSnapshot={};this.engine.conversation.resetOpener(room);}if(live&&r.live!==true)for(const key of this.timers.keys())if(key.startsWith(room+':'))this.timers.set(key,Date.now()); /* 방송 시작 때 공지가 한꺼번에 나가지 않도록 */ r.live=live;this.engine.syncBuffs(r);if(live&&!r.introDueAt)r.introDueAt=Date.now()+600000;
    // 방송일수·방송시간 집계: 연결되면 방송 세션을 열고, 끊기면 닫습니다.
    if(live)this.engine.liveStart(r,Date.now());else this.engine.liveEnd(r,Date.now());});}
  // 봇 계정이 DJ를 팔로우해 두면 DJ가 스푼 앱에서 봇을 고정 매니저로 바로 지정할 수 있습니다. (dj.follow 권한이 있을 때 한 번만)
  async ensureFollow(room){
    const r=this.store.load(room);if(!r||followDone(r.botFollow))return;
    const row=this.store.db.prepare('SELECT data FROM tokens WHERE room=?').get(room);if(!row)return;
    if(!hasScope(unseal(row.data,this.env.TOKEN_KEY),'dj.follow'))return;
    const token=await this.access(room),res=await fetch(`${this.base}/v1/live/follow`,{method:'POST',headers:{Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(10000)});
    let body='';if(res.status!==204){try{body=(await res.text()).slice(0,500);}catch{}}
    const status=followResult(res.status,body);
    this.store.transaction(room,rr=>{rr.botFollow={status,at:Date.now()};});
  }
  async pollListeners(room){
    try{
      const token=await this.access(room),listeners=[],seen=new Set();let cursor=null;
      do{
        const url=new URL(`${this.base}/v1/live/listeners`);if(cursor)url.searchParams.set('cursor',cursor);
        const res=await fetch(url,{headers:{Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(10000)});
        if(!res.ok)throw Error(res.status===403?'청취 자동 보상: listeners.read 권한으로 스푼을 다시 연결하세요.':`청취자 확인 실패 (${res.status}) · 이번 시간은 적립하지 않습니다.`);
        const page=await res.json();if(!Array.isArray(page.listeners)||page.nextCursor!==null&&typeof page.nextCursor!=='string')throw Error('청취자 응답 형식을 확인하지 못했습니다.');
        listeners.push(...page.listeners);cursor=page.nextCursor;
        if(cursor){if(seen.has(cursor)||seen.size>=100)throw Error('청취자 목록 전체를 확인하지 못했습니다.');seen.add(cursor);}
      }while(cursor);
      this.engine.listenerSnapshot(room,listeners);
    }catch(error){if(this.store.load(room))this.store.transaction(room,r=>{r.listenerSnapshot={};r.listeningStatus=error.message;});}
  }
  async tick(){
    if(this.ticking)return;this.ticking=true;
    try{for(const id of this.store.ids()){try{ // 한 방의 오류가 뒤따르는 다른 방의 처리를 막지 않도록 방마다 격리합니다.
      const listeningRoom=this.store.load(id);if(!listeningRoom)continue;const pollKey='listeners:'+id;
      if(this.configured()&&listeningRoom.live&&(listeningRoom.settings.listenRewards||listeningRoom.settings.hitRunEnabled)&&Date.now()-(this.timers.get(pollKey)||0)>=60000){this.timers.set(pollKey,Date.now());await this.pollListeners(id);}
      let notice=null,isIntro=false,autoChat=null,announcement=null,quiz=null;
      this.store.transaction(id,r=>{
        this.engine.reset(r);
        this.engine.liveMaintain(r,Date.now()); // 방송 시간 집계: 진행 중 확인 신호와 지난 세션 정산
        // 시간이 다 된 후원 대결을 끝내고 순위별 보상을 지급합니다. 방송 중이고 조용 모드가 아니면 결과를 채팅으로 알립니다.
        const battleEnded=this.engine.battleTick(r,Date.now());
        if(battleEnded&&r.live&&!r.settings.quiet)this.outbox.enqueue(id,'battle-end:'+battleEnded.id,battleEnded.text);
        // DJ 타이머: 시간이 되면 방송 중일 때 알립니다. (방송이 끝났거나 봇이 꺼져 있으면 조용히 지움)
        for(const timer of takeDueTimers(r,Date.now()))if(r.live&&!r.settings.botOff)this.outbox.enqueue(id,'timer:'+timer.id,timerDoneText(timer));
        if(r.live&&!r.settings.quiet)for(const expired of expireQuizRounds(this.engine,r,Date.now()))this.outbox.enqueue(id,expired.key,expired.text);
        if(!r.live||!r.settings.quiz||!r.settings.autoQuizEnabled)autoQuizCandidate(this.engine,r,Date.now());
        if(!r.live||r.settings.quiet||r.settings.botOff||Date.now()-r.lastResponse<r.settings.responseGap*1000)return;
        if(r.settings.introEnabled){if(!r.introDueAt)r.introDueAt=Date.now()+600000;if(Date.now()>=r.introDueAt){notice=r.settings.introText;isIntro=true;return;}}
        quiz=autoQuizCandidate(this.engine,r,Date.now());if(quiz)return;
        autoChat=autoChatCandidate(r,Date.now(),(min,max)=>this.engine.int(min,max));if(autoChat){notice=autoChat.text;return;}
        for(const a of r.settings.announcements){
          const key=`${id}:${a.id}`,last=this.timers.get(key);
          if(last===undefined){this.timers.set(key,Date.now());continue;}
          if(a.enabled&&Date.now()-last>=a.minutes*60000){notice=a.text;announcement={key,id:a.id,text:a.text,minutes:a.minutes};break;}
        }
        const now=Date.now();
        if(!notice&&r.settings.chatOpenerEnabled&&!(r.autoQuizRound?.expiresAt>now)&&
           !this.store.db.prepare("SELECT 1 FROM outbox WHERE room=? AND status IN ('pending','sending') LIMIT 1").get(id)){
          const text=this.engine.conversation.takeOpener(r,now);
          if(text)this.outbox.enqueue(id,'chat-opener:'+now,text,now);
        }
      });
      const current=this.store.load(id);if(current?.live&&!current.settings.quiet)this.kickOutbox(id);
      if(quiz){let result;try{result=await this.sendDetailed(id,quiz.text);}catch{result={kind:'ambiguous'};}this.store.transaction(id,r=>autoQuizDelivered(this.engine,r,quiz,result.kind,Date.now()));}
      if(notice){const text=hasWeatherTokens(notice)?await expandWeatherTokens(notice,request=>this.engine.lifestyle?.answer(request,{strict:true})):notice,sent=text?await this.send(id,text):true;/* 날씨 문구가 전부 비면 보내지 않고 다음 순서로 넘어갑니다 */if(announcement&&sent)this.store.transaction(id,r=>{const current=r.settings.announcements.find(a=>a.id===announcement.id);if(current?.enabled&&current.text===announcement.text&&current.minutes===announcement.minutes){this.timers.set(announcement.key,Date.now());r.lastResponse=Date.now();this.store.log(id,'system','announcement',{id:announcement.id});}});if(autoChat&&sent)this.store.transaction(id,r=>{if(r.autoChat?.signature===autoChat.signature){r.autoChat.index=autoChat.index+1;r.autoChat.dueAt=Date.now()+r.settings.autoChatMinutes*60000;r.lastResponse=Date.now();this.store.log(id,'system','auto-chat',{index:autoChat.index});}});if(isIntro&&sent)this.store.transaction(id,r=>{r.introDueAt=Date.now()+600000;r.lastResponse=Date.now();this.store.log(id,'system','program-intro',{});});}
    }catch(e){console.error('scheduler room:',e?.message||e);}}}finally{this.ticking=false;}
  }
}
