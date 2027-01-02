// [spoon.mjs] 스푼(Spoon) 라디오 OpenAPI 연결의 핵심: OAuth 토큰 관리, 실시간 이벤트(SSE) 수신 루프, 채팅 전송, 주기 작업(tick).
// 주요 export:
//  - Spoon 클래스: connect(OAuth 코드 교환) / access(토큰 갱신) / disconnect / start·stop·loop(방송 이벤트 수신) / send·sendDetailed·kickOutbox(채팅 전송) / tick(1초 단위 스케줄러) / botApp 관련 메서드
//  - seal/unseal: 토큰을 AES-256-GCM으로 봉인/해제 (TOKEN_KEY 필요, sessions.mjs·backup.mjs 등도 재사용)
//  - frames: SSE 스트림을 {id,event,data} 프레임으로 쪼개는 async 제너레이터
//  - apiBase/spoonRegion: 지역(kr/jp)별 API 주소 결정, liveRetryDelay: 재연결 대기시간 계산
// 연결: core.mjs(Store/Engine: 방 상태와 명령 처리), outbox.mjs(전송 대기열), screen-capture.mjs·donation-voice.mjs(후원 이벤트 부가 기능), bot-follow/bot-tag/bot-app.mjs(봇 연결 보조), server.mjs(HTTP 라우트가 이 클래스를 호출).
// 보안·주의:
//  - 스푼 access/refresh 토큰은 DB(tokens 테이블)에 항상 봉인된 상태로만 저장하고, 로그·응답·주석에 평문을 남기지 않습니다. TOKEN_KEY를 잃으면 모든 연결을 다시 동의받아야 합니다.
//  - 토큰 갱신은 방마다 한 번에 하나만(refreshes Map) 수행해, 갱신 토큰(refresh token)이 동시에 두 번 쓰여 무효화되는 사고를 막습니다.
//  - 같은 방송에는 SSE 연결이 하나만 허용됩니다. 두 번째 연결이 생기면 스푼이 먼저 연결을 끊으므로(DUPLICATE_CONNECTION) 재연결을 멈춥니다.
//  - 채팅 전송은 "중복 발송 방지"가 최우선입니다. 결과가 불확실하면 자동 재전송하지 않습니다(outbox.mjs 참고).
import {greetOnce,greetingIsCurrent} from './broadcast-greetings.mjs';
import {hasScope,followResult,followDone,oauthScope} from './bot-follow.mjs';
import {fetchAllDonations,summarizeDonations,NO_SCOPE_MESSAGE} from './donation-stats.mjs';
import {setAutomation} from './automation.mjs';
import {Outbox} from './outbox.mjs';
import {taggedMessage} from './bot-tag.mjs';
import {expireQuizRounds,autoQuizCandidate,autoQuizDelivered} from './quiz.mjs';
import {autoChatCandidate} from './extras.mjs';
import {takeDueTimers,timerDoneText} from './dj-tools.mjs';
import {ScreenCapture} from './screen-capture.mjs';
import {DonationVoice} from './donation-voice.mjs';
import {expandWeatherTokens,hasWeatherTokens} from './weather-extras.mjs';
import {isQuietHeldKey} from './bot-volume.mjs';
import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'node:crypto';
// 방송 시작 전(404)에는 최대 10초 간격으로 다시 확인해 DJ가 방송을 켜면 10초 안에 연결합니다.
// 오류로 실패한 경우에만 간격을 최대 60초까지 늘립니다.
export const LIVE_WAIT_MAX=10000;
// 사용 예: backoff(오류가 계속될수록 커지는 대기시간)가 30000이어도, 방송 대기 중(waitingForLive=true)이면 10000(=10초)으로 잘라 씁니다. 방송을 켠 DJ를 빨리 따라잡기 위함입니다.
// (백오프 = 실패가 반복될 때 재시도 간격을 점점 늘려 서버·네트워크에 부담을 주지 않는 기법)
export function liveRetryDelay(backoff,waitingForLive){return waitingForLive?Math.min(backoff,LIVE_WAIT_MAX):backoff;}
// 스푼 OpenAPI 서버 주소(국가별). SPOON_REGION 환경값으로 선택합니다.
const REGIONS={kr:'https://kr-openapi.spooncast.net',jp:'https://jp-openapi.spooncast.net'};
// SPOON_REGION(kr|jp)을 검증해 소문자 지역 코드를 돌려줍니다. 허용되지 않은 값이면 서버 시작 단계에서 바로 오류가 나도록 합니다.
export function spoonRegion(env={}){const region=String(env.SPOON_REGION||'kr').toLowerCase();if(!REGIONS[region])throw Error('SPOON_REGION은 kr 또는 jp여야 합니다.');return region;}
// SPOON_API_BASE exists only so tests can point at a local mock; it is ignored in production.
// API 주소를 결정합니다. SPOON_API_BASE는 테스트에서 가짜 서버로 돌릴 때만 쓰며, 운영(production)에서는 무시해 실수·악용으로 토큰이 다른 서버로 가지 않게 합니다.
export function apiBase(env={}){if(env.SPOON_API_BASE&&env.NODE_ENV!=='production')return String(env.SPOON_API_BASE).replace(/\/$/,'');return REGIONS[spoonRegion(env)];}
// data(객체)를 JSON으로 만들어 AES-256-GCM으로 암호화하고 "IV(12)+인증태그(16)+암호문"을 base64 문자열로 돌려줍니다. key는 64자 hex(TOKEN_KEY). 호출마다 새 IV를 씁니다. 인증태그 덕분에 DB 값이 변조되면 unseal이 예외를 던집니다.
// 용어: AES-256-GCM = 암호화와 변조 검출(인증태그)을 함께 하는 방식, IV(초기화 벡터) = 같은 키로 매번 다르게 암호화되도록 섞는 12바이트 난수(비밀은 아니며 값과 같이 저장).
// 저장 형식 [IV 12B][태그 16B][암호문...]을 unseal이 subarray(0,12)/(12,28)/(28)로 그대로 나눠 읽습니다. Buffer.from(key,'hex')는 64자 hex → 32바이트(=256비트) 키입니다.
export function seal(data,key){const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',Buffer.from(key,'hex'),iv);const encrypted=Buffer.concat([c.update(JSON.stringify(data),'utf8'),c.final()]);return Buffer.concat([iv,c.getAuthTag(),encrypted]).toString('base64');}
// seal의 반대. 키가 틀리거나 값이 변조되면 예외(복호화 실패)가 납니다. 호출하는 쪽은 try/catch로 "유효하지 않음"으로 처리해야 합니다.
export function unseal(text,key){const b=Buffer.from(text,'base64'),c=createDecipheriv('aes-256-gcm',Buffer.from(key,'hex'),b.subarray(0,12));c.setAuthTag(b.subarray(12,28));return JSON.parse(Buffer.concat([c.update(b.subarray(28)),c.final()]).toString('utf8'));}
// SSE(Server-Sent Events) 본문 스트림을 읽어 빈 줄로 구분된 프레임마다 {id, event, data}를 내보냅니다. ":"로 시작하는 줄은 keep-alive 주석이라 무시, data가 여러 줄이면 줄바꿈으로 이어 JSON 파싱합니다. 버퍼가 1MB를 넘으면 비정상 스트림으로 보고 중단합니다. 종료 시 reader를 반드시 정리합니다.
// SSE(Server-Sent Events) = 서버가 연결을 열어 둔 채 이벤트를 계속 흘려 보내는 HTTP 방식. 한 이벤트는 "event: chat\n id: 1\n data: {...}" 같은 줄들이며 빈 줄(\n\n)이 이벤트의 끝입니다.
// async function*(비동기 제너레이터)는 호출하는 쪽이 `for await (const f of frames(...))`로 프레임이 완성될 때마다 하나씩 받게 해 줍니다. 네트워크 조각(chunk)은 프레임 경계와 무관하게 잘려 오므로 buffer에 이어 붙이다가 빈 줄이 보이면 한 프레임으로 자릅니다.
// 줄 해석: "field: value"에서 첫 ':' 앞이 필드 이름, 뒤의 맨 앞 공백 한 칸은 규격상 값에 포함하지 않아 제거합니다. event 기본값은 'message'입니다.
export {frames} from './event-stream.mjs';
import {frames} from './event-stream.mjs';
import {createStreamWatchdog, retryAfterMs, retryDelayWithJitter, STREAM_IDLE_MS} from './stream-health.mjs';
// 한 서버가 여러 DJ 방의 연결을 동시에 관리합니다. 방(room)은 DJ의 스푼 userId입니다. 상태용 Map들(running/status/phases/refreshes/authEpochs/sendTimes/sendEpochs/greeted/timers)은 모두 메모리 값이라 서버를 재시작하면 초기화됩니다.
export class Spoon {
  // store: 방 상태 저장소, engine: 명령 처리 엔진, env: 환경변수. 시작할 때 "sending" 상태로 남은 아웃박스 메시지는 서버가 중간에 죽었던 것이라 전송 여부를 알 수 없으므로 uncertain으로 바꿔 자동 재전송하지 않습니다.
  constructor(store,engine,env){this.store=store;this.engine=engine;this.env=env;this.base=apiBase(env);this.outbox=new Outbox(store);this.captures=new ScreenCapture(store);this.donationVoice=new DonationVoice();this.store.db.exec("UPDATE outbox SET status='uncertain' WHERE status='sending'");this.running=new Map();this.status=new Map();this.phases=new Map();this.refreshes=new Map();this.authEpochs=new Map();this.sendTimes=new Map();this.sendEpochs=new Map();this.greeted=new Set();this.timers=new Map();}
  // 스푼 연동에 필요한 설정(Client ID/Secret, 64자 hex TOKEN_KEY)이 모두 있는지 확인합니다. 값 자체는 노출하지 않습니다.
  configured(){return !!(this.env.SPOON_CLIENT_ID&&this.env.SPOON_CLIENT_SECRET&&/^[a-fA-F0-9]{64}$/.test(this.env.TOKEN_KEY||''));}
  // DJ별 봇 계정 앱 (bot-app.mjs). 없으면 서버 공용 앱(공용 봇 계정)을 씁니다.
  botApp(room){this.store.db.exec('CREATE TABLE IF NOT EXISTS bot_apps(room TEXT PRIMARY KEY,data TEXT NOT NULL)');const row=this.store.db.prepare('SELECT data FROM bot_apps WHERE room=?').get(room);return row?unseal(row.data,this.env.TOKEN_KEY):null;}
  // DJ별 봇 앱 정보(Client Secret 포함)를 TOKEN_KEY로 봉인해 저장합니다. 먼저 botApp()을 호출해 테이블이 없으면 만들고 기존 값이 깨져 있지 않은지 확인합니다.
  saveBotApp(room,app){this.botApp(room);this.store.db.prepare('INSERT INTO bot_apps VALUES(?,?) ON CONFLICT(room) DO UPDATE SET data=excluded.data').run(room,seal(app,this.env.TOKEN_KEY));}
  // 저장된 DJ별 봇 앱 정보를 삭제합니다.
  removeBotApp(room){this.botApp(room);this.store.db.prepare('DELETE FROM bot_apps WHERE room=?').run(room);}
  // 토큰 요청에 쓸 앱 자격증명을 고릅니다. own이 true면 DJ가 등록한 개인 앱, 아니면 서버 공용 앱입니다. 개인 앱 정보가 없으면 DJ가 다시 연결하도록 안내 오류를 냅니다.
  creds(room,own){if(!own)return {id:this.env.SPOON_CLIENT_ID,secret:this.env.SPOON_CLIENT_SECRET};const app=this.botApp(room);if(!app)throw Error('내 봇 계정 앱 정보가 없습니다. 관리 화면에서 다시 연결해주세요.');return {id:app.clientId,secret:app.clientSecret};}
  // 지금 연결이 DJ 봇 계정 앱으로 된 것인지 (토큰에 app:'own' 표시)
  usesOwnApp(room){const row=this.store.db.prepare('SELECT data FROM tokens WHERE room=?').get(room);if(!row)return false;try{return unseal(row.data,this.env.TOKEN_KEY).app==='own';}catch{return false;}}
  // 화면 표시용 요약. Secret은 절대 내보내지 않고 Client ID 앞 4글자 힌트만 줍니다. active는 지금 연결이 개인 앱으로 된 것인지 여부.
  botAppStatus(room){const app=this.botApp(room);return {saved:!!app,hint:app?app.clientId.slice(0,4)+'…':'',active:this.usesOwnApp(room)};}
  // 스푼 /v1/oauth/token 호출(인증 코드 교환 또는 refresh_token 갱신). Basic 인증으로 Client ID:Secret을 보내며 15초 타임아웃. 실패 시 사용자에게 보일 안내 문구만 던지고 응답 본문(토큰 정보)은 에러에 싣지 않습니다.
  // OAuth = 비밀번호를 넘기지 않고 "이 앱이 내 계정 일부에 접근해도 좋다"고 동의해 토큰(임시 출입증)을 받는 표준 절차. 두 가지 호출: grant_type=authorization_code(동의 직후 받은 일회용 code → 토큰) / refresh_token(만료된 access_token을 새로 교환).
  // expiresAt=현재+3600000ms(1시간)은 응답에 만료 정보가 없을 때의 기본값이고, saveToken에서 응답의 expires_in(초)이 있으면 그것으로 다시 계산합니다.
  async tokenRequest(fields,creds={id:this.env.SPOON_CLIENT_ID,secret:this.env.SPOON_CLIENT_SECRET}){
    const res=await fetch(`${this.base}/v1/oauth/token`,{
      method:'POST',
      headers:{Authorization:`Basic ${Buffer.from(`${creds.id}:${creds.secret}`).toString('base64')}`,'Content-Type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams(fields),signal:AbortSignal.timeout(15000)
    });
    if(!res.ok){
      const error=Error(`Spoon 인증 실패 (${res.status}). 새로 연결해주세요.`);
      // 갱신 권한이 만료된 경우에만 재동의를 요청한다. 응답 원문이나 토큰은 기록하지 않는다.
      if(fields.grant_type==='refresh_token'&&res.status===400){
        const body=await res.json().catch(()=>null);
        if(body?.error==='invalid_grant')error.code='SPOON_RECONSENT';
      }
      throw error;
    }
    return {...await res.json(),expiresAt:Date.now()+3600000};
  }
  // 토큰을 지역·만료 시각과 함께 봉인해 tokens 테이블에 upsert 합니다. 진행 중이던 갱신 약속(refreshes)은 지워 새 값이 곧바로 쓰이게 합니다.
  saveToken(room,t){t.region=spoonRegion(this.env);t.expiresAt=Date.now()+(t.expires_in||3600)*1000;this.store.db.prepare('INSERT INTO tokens VALUES(?,?) ON CONFLICT(room) DO UPDATE SET data=excluded.data').run(room,seal(t,this.env.TOKEN_KEY));this.refreshes.delete(room);}
  // 방의 유효한 access_token을 돌려줍니다. 만료 5분 전부터 refresh_token으로 갱신하며, 같은 방의 동시 호출은 하나의 Promise를 공유합니다. 갱신 도중 다른 곳(다른 프로세스 등)에서 이미 새 토큰이 저장됐다면 그것을 사용하고, 그 사이 연결이 해제(authEpochs 변경·tokens 삭제)됐다면 저장하지 않고 오류를 냅니다(해제된 계정이 되살아나는 것 방지). 지역 설정이 바뀐 토큰은 거부합니다.
  async access(room){
    if(this.refreshes.has(room))return this.refreshes.get(room);
    const row=this.store.db.prepare('SELECT data FROM tokens WHERE room=?').get(room);if(!row)throw Error('스푼 연결이 필요합니다.');const t=unseal(row.data,this.env.TOKEN_KEY);const authEpoch=this.authEpochs.get(room)||0;if((t.region||'kr')!==spoonRegion(this.env))throw Error('스푼 지역이 변경되었습니다. 계정을 다시 연결하세요.');
    // 300000ms = 5분: 만료 직전에 쓰다가 요청 도중 만료되는 일을 피하려고 "만료 5분 전"부터 미리 갱신합니다. 아직 여유가 있으면 DB의 토큰을 그대로 돌려줍니다.
    // 이 아래는 갱신 절차(refresh): ① replacement = 내가 요청하는 동안 다른 곳이 먼저 새 토큰을 저장했는지 확인하는 함수(refresh_token은 한 번 쓰면 무효가 될 수 있어 충돌을 피함)
    // ② tokenRequest 실패해도 replacement가 있으면 그것을 사용, 없으면 오류 ③ 갱신 중 disconnect가 일어났다면(authEpochs 변화 또는 tokens 행 삭제) 저장하지 않고 중단 ④ 성공하면 saveToken.
    // 마지막 줄: 진행 중 Promise를 refreshes에 등록해 같은 방의 동시 호출이 이를 공유하게 하고, 끝나면(finally) 자기 것일 때만 지웁니다.
    if(Date.now()<t.expiresAt-300000)return t.access_token;
    const replacement=()=>{const current=this.store.db.prepare('SELECT data FROM tokens WHERE room=?').get(room);if(current&&current.data!==row.data){const newer=unseal(current.data,this.env.TOKEN_KEY);if(newer.expiresAt>Date.now())return newer.access_token;}return null;};
    const p=(async()=>{let next;try{next=await this.tokenRequest({grant_type:'refresh_token',refresh_token:t.refresh_token},this.creds(room,t.app==='own'));}catch(error){const newer=replacement();if(newer)return newer;throw error;}const newer=replacement();if(newer)return newer;if((this.authEpochs.get(room)||0)!==authEpoch||!this.store.db.prepare('SELECT 1 FROM tokens WHERE room=?').get(room))throw Error('스푼 연결이 해제되었습니다.');if(t.app)next.app=t.app;this.saveToken(room,next);return next.access_token;})();this.refreshes.set(room,p);try{return await p;}finally{if(this.refreshes.get(room)===p)this.refreshes.delete(room);}
  }
  // DJ 연결을 완전히 끊습니다. 순서: 진행 중 작업 무효화(authEpochs) -> 이벤트 수신 중지 -> 토큰·호출 링크·캡처 토큰·대기 메시지 삭제 -> 스푼에 토큰 폐기(revoke) 요청(실패해도 로컬 삭제는 이미 끝남). 반환 revoked는 스푼 쪽 폐기 성공 여부입니다.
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
  // connect는 OAuth 콜백에서 받은 code를 토큰으로 바꾸고, /v1/me로 DJ의 userId를 확인해 방을 만들거나 갱신한 뒤 이벤트 수신을 시작합니다. 반환값은 방 ID(userId).
  async connect(code,{handle,ownRoom=''}={}){
    const token=await this.tokenRequest({grant_type:'authorization_code',code,redirect_uri:`${this.env.PUBLIC_URL}/oauth/callback`},this.creds(ownRoom,!!ownRoom));
    const res=await fetch(`${this.base}/v1/me`,{headers:{Authorization:`Bearer ${token.access_token}`},signal:AbortSignal.timeout(15000)});
    if(!res.ok)throw Error('DJ 정보를 확인할 수 없습니다. me.read 권한을 확인하세요.');
    const identity=await res.json(),{userId}=identity;
    if(!userId)throw Error('DJ ID가 없습니다.');
    if(ownRoom&&String(userId)!==String(ownRoom))throw Error('내 봇 계정으로 연결하려면 스푼 로그인 창에서 이 방송의 DJ 계정(봇 계정 말고 방송하는 본인 계정)으로 로그인해야 합니다.');
    if(ownRoom)token.app='own';
    this.store.create(userId,`DJ ${userId.slice(0,6)}`);
    // /v1/me 응답이 닉네임을 제공한 경우에만 저장하며, 없으면 실제 DJ 채팅 이벤트가 도착할 때 갱신한다.
    if(typeof identity.nickname==='string'&&identity.nickname.trim())this.rememberDj(userId,{id:userId,nickname:identity.nickname,tag:identity.tag});
    const enableAutomation=this.env.AUTO_OPERATIONS==='1'&&this.store.load(userId).automation===undefined;
    // @아이디는 DJ가 입력한 표시용 값입니다. 연결 권한과 방송은 스푼에서 확인한 userId로 결정합니다.
    if(handle||enableAutomation)this.store.transaction(userId,r=>{
      if(handle)r.spoonHandle=handle;
      if(enableAutomation)setAutomation(r,true);
    });
    this.store.transaction(userId,r=>{r.ownBot=!!ownRoom;if(ownRoom)r.settings.botNameTag=false;}); // 내 봇 계정이면 스푼 닉네임이 곧 봇 이름이라 이름표가 필요 없음
    this.stop(userId);this.saveToken(userId,token);this.start(userId);return userId;
  }
  // 간단한 전송 래퍼: 메시지가 실제로 보내졌으면 true.
  async send(room,message){return (await this.sendDetailed(room,message)).kind==='sent';}
  // "봇 호출" 기능에서 연결을 다시 시도시킵니다. 토큰을 먼저 확인하고, 이미 방송에 연결돼 있으면 건드리지 않으며(새 스트림을 열면 기존 것이 끊김), 아니면 중지 후 다시 시작합니다.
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
  // 채팅 이벤트 하나를 engine에 넘겨 처리합니다(위 설명 참고). 방별 처리 중 작업 집합(inflight)으로 폭주를 제한합니다.
  async runChatEvent(room,payload){
    this.inflight??=new Map();
    const running=this.inflight.get(room)??new Set();this.inflight.set(room,running);
    if(running.size>=6)await Promise.race([...running]);
    const task=(async()=>{
      try{
        const out=await this.engine.handleAsync(room,payload);
        // 방송 오버레이에는 실방의 명령 이름만 전달합니다. 모듈 안에서 인수·닉네임·답변은 제거합니다.
        if(payload.delivery)try{this.broadcastOverlay?.recordCommand(room,payload,out);}catch{/* 공개 화면 기록 오류가 명령 처리를 막지 않게 합니다. */}
        // 자연스러운 대화 답은 타자 시간만큼 기다린 뒤 대기열을 비우고, 일반 명령은 바로 보냅니다.
        if(out.text||out.queuedGreeting){if(out.humanDelayMs>0)setTimeout(()=>this.kickOutbox(room),out.humanDelayMs+50).unref?.();else this.kickOutbox(room);}
      }
      catch(error){try{this.store.log(room,'system','chat-handle-error',{message:String(error?.message||error).slice(0,120)});}catch{/* 기록 실패가 처리를 막지 않게 */}}
      finally{running.delete(task);}
    })();
    running.add(task);
  }
  // 전송 대기열을 기다리지 않고 비우기 시작합니다. 이벤트 처리를 막지 않으려고 await 없이 두며, 쌓인 메시지는 간격을 지키며 이어서 보냅니다.
  // 생일 축하는 다른 메시지처럼 전송 대기열에 넣어 응답 간격을 지키며 보냅니다.
  // 생일인 청취자가 있으면 축하 문장을 대기열에 넣습니다. 이벤트 키(birthday:사용자:날짜(KST))로 하루 한 번만 쌓이며, 큐에 넣었으면 true.
  queueBirthday(room,user){
    try{const text=this.engine.birthdayGreeting(room,user,Date.now());if(text){this.outbox.enqueue(room,`birthday:${user.id}:${new Date(Date.now()+9*3600000).toISOString().slice(0,10)}`,text);this.kickOutbox(room);return true;}}catch{}
    return false;
  }
  // 방의 대기열을 비우는 작업을 시작만 하고 기다리지 않습니다(void). 최대 8개를 이어서 보내며 오류는 삼킵니다(다음 tick에서 다시 시도).
  // 조용 모드(settings.quiet)에서는 먼저 하는 말·환영·후원 감사 등(isQuietHeldKey)을 대기열에 남겨 둔 채 직접 답변만 내보냅니다.
  // (조용 모드를 끄면 아직 10분이 안 지난 보류 메시지는 다음 전송 때 나갑니다.)
  kickOutbox(room){
    const quiet=this.store.load(room)?.settings.quiet===true;
    void this.outbox.flush(room,(text,row)=>this.deliverOutbox(room,text,row),Date.now(),{max:8,allow:quiet?row=>!isQuietHeldKey(row.event_key):null}).catch(()=>{});
  }
  // Outbox.flush가 부르는 실제 전송 함수. 봇이 꺼져 있으면 취소, 일반 문장은 간격을 지켜 전송, "봇이 먼저 말 거는 글(chat-opener)"은 전송 직전 조건(분위기가 아직 유효한지)을 한 번 더 확인합니다.
  async deliverOutbox(room,text,row){
    // 봇이 꺼져 있는 동안 쌓인 메시지(환영·후원 감사·안내 등)는 보내지 않고 버립니다. 켜기/끄기 확인 메시지만 보냅니다.
    if(!row.event_key.startsWith('bot-power:')&&this.store.load(room)?.settings.botOff)return {kind:'cancelled'};
    if(row.event_key.startsWith('presence:')&&!greetingIsCurrent(this.store.load(room),row,Date.now()))return {kind:'cancelled'};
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
  // 채팅 한 건을 스푼으로 전송하고 결과 종류를 돌려줍니다. kind: sent(성공) / deferred(방송 중 아님·간격 미달·연결 교체로 보류) / cancelled / retry(429) / ambiguous(5xx·네트워크 오류: 도착 여부 불확실) / failed. 200자 초과는 말줄임 처리하고, 전송 중 연결이 바뀌었으면(sendEpochs) 보내지 않습니다.
  async sendDetailed(room,message,{wait=false,openerCreated}={}){
    if(!message)return {kind:'failed'};
    let now=Date.now(),r;
    for(let guard=0;guard<6;guard++){
      now=Date.now();r=this.store.load(room);if(!r?.live)return {kind:'deferred'};
      // 앞 메시지와의 최소 간격(responseGap 설정)이 지나기까지 남은 시간(ms).
      // responseGap은 초 단위 설정이라 *1000으로 ms로 바꿉니다. 이 for문은 최대 6번(guard) 다시 확인하며, 기다리지 않는 호출·남은 시간이 10초(10000ms) 초과·마지막 시도이면 보내지 않고 deferred(보류)로 돌려줍니다.
      // setTimeout의 remain+15는 시계 오차로 간격이 아주 조금 모자라 다시 기다리게 되는 일을 줄이는 여유(15ms)입니다.
      const remain=(this.sendTimes.get(room)||0)+r.settings.responseGap*1000-now;
      if(remain<=0)break;
      if(!wait||remain>10000||guard===5){this.store.log(room,'system','chat-suppressed',{reason:'response-gap'});return {kind:'deferred'};}
      await new Promise(resolve=>setTimeout(resolve,remain+15));
    }
    this.sendTimes.set(room,now);
    const epoch=this.sendEpochs.get(room)||0;
    // A single concise message; never flood a room to paginate a long result.
    // DJ가 '봇 이름 표시'를 켜면 채팅 앞에 [봇이름]을 붙입니다.
    const tagged=taggedMessage(r.settings,message),clipped=tagged.length>200?tagged.slice(0,196).replace(/[\uD800-\uDBFF]$/,'')+'…':tagged;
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
  // 방의 이벤트 수신을 중지하고 방송 중 표시를 끕니다. sendEpochs를 올려 전송 대기 중인 작업이 중지 후에 몰래 전송되지 않게 합니다.
  stop(room){this.sendEpochs.set(room,(this.sendEpochs.get(room)||0)+1);this.running.get(room)?.abort();this.running.delete(room);this.donationVoice.clear(room);if(this.store.load(room))this.setLive(room,false);this.status.set(room,'연결 중지');}
  // 연결 단계(waiting·connected·reconsent·blocked·replaced·retrying)와 그 단계가 시작된 시각·마지막 확인 시각을 기억합니다.
  setPhase(room,phase){const prev=this.phases.get(room),now=Date.now();this.phases.set(room,{phase,since:prev?.phase===phase?prev.since:now,lastCheck:now});}
  // 화면용 연결 단계 정보(connection-state.mjs가 문장으로 바꿈).
  connectionInfo(room){return this.phases.get(room)||null;}
  // 방송 채팅에 DJ 본인이 말하면 스푼이 보내 준 닉네임(과 @아이디가 있으면 그것)을 기억해, 어떤 계정이 연결됐는지 화면에 보여 줍니다.
  rememberDj(room,user){
    if(String(user?.id)!==String(room))return;
    const nickname=typeof user.nickname==='string'?user.nickname.trim().slice(0,40):'',tag=typeof user.tag==='string'?user.tag.trim().replace(/^@/,'').slice(0,40):'';
    if(!nickname&&!tag)return;const r=this.store.load(room);if(!r)return;
    const profile={...r.djProfile,...(nickname?{nickname}:{}),...(tag?{tag}:{})};
    if((r.djProfile?.nickname||'')===(profile.nickname||'')&&(r.djProfile?.tag||'')===(profile.tag||''))return;
    this.store.transaction(room,x=>{x.djProfile=profile;});
  }
  // 이벤트 수신 루프를 백그라운드로 시작합니다. 이미 실행 중이거나, 설정이 없거나, 연결 동의(토큰)가 없으면 아무것도 하지 않습니다.
  start(room){if(this.running.has(room)||!this.configured()||!this.store.db.prepare('SELECT 1 FROM tokens WHERE room=?').get(room))return;const controller=new AbortController();this.running.set(room,controller);void this.loop(room,controller).catch(()=>{});}
  // 방송 이벤트(SSE) 수신 루프. 연결이 끊기면 재시도하며, abort 신호가 오면 종료합니다. 한 번 연결의 최대 길이는 65분입니다. 오류 재시도 대기는 5초에서 시작해 1.5배씩 늘어 최대 60초입니다(방송 대기 중에는 최대 10초).
  async loop(room,controller){let backoff=5000;const signal=controller.signal;
    // 전체 구조: 바깥 while이 "접속 → 이벤트 처리 → (끊기면) 대기 → 재접속"을 중지(abort) 신호가 올 때까지 반복합니다. signal은 stop()이 호출하는 AbortController의 신호입니다.
    // status(화면 문구)와 phase(내부 단계)는 별개입니다. phase 종류: waiting(방송 시작 대기) / connected(연결됨) / reconsent(재동의·권한 필요) / blocked(봇 차단됨) / replaced(다른 서버가 연결을 가져감) / retrying(오류로 재시도 중).
    // backoff: 오류 재시도 대기 시간(ms)이며 5000에서 시작해 실패마다 ×1.5(최대 60000), 연결에 성공하면 5000으로 되돌립니다. 맨 아래 finally는 루프가 끝날 때 방송 중 표시를 끄고 running 목록에서 자신을 지웁니다.
    try{while(!signal.aborted){
      let waitingForLive=false, openedAt=0, retryAfter=0;
      try{
        this.status.set(room,'방송 대기 / 연결 중');
        const token=await this.access(room);if(signal.aborted)return;
        // AbortSignal.any([...]): 둘 중 하나라도 발동하면 요청을 끊습니다 — stop()의 중지 신호 또는 65분(65*60*1000ms) 타임아웃. 스트림은 원래 오래 열어 두는 연결이라 요청 자체의 타임아웃은 길게 잡고, 끊기면 바깥 while이 자동으로 다시 연결합니다.
        // Accept: text/event-stream은 "SSE로 보내 달라"는 헤더, Bearer는 access_token을 실어 보내는 인증 방식입니다.
        const idleController=new AbortController(), headersController=new AbortController();
        const headersTimer=setTimeout(()=>headersController.abort(Error('Spoon event stream handshake timeout')),15000);
        let res;
        try{res=await fetch(`${this.base}/v1/live/events`,{headers:{Authorization:`Bearer ${token}`,Accept:'text/event-stream'},signal:AbortSignal.any([signal,idleController.signal,headersController.signal,AbortSignal.timeout(65*60*1000)])});}
        finally{clearTimeout(headersTimer);}
        if(signal.aborted)return;
        // 404 = 아직 방송이 시작되지 않음. 오류가 아니므로 짧은 간격으로 다시 확인합니다.
        if(res.status===404){await res.body?.cancel().catch(()=>{});this.setLive(room,false);this.status.set(room,'방송 시작 대기');this.setPhase(room,'waiting');waitingForLive=true;}
        else if(res.status===401||res.status===403){let body='';try{body=(await res.text()).slice(0,2000);}catch{}const blocked=res.status===403&&body.includes('OAPI_MNGR_0209');this.setLive(room,false);this.setPhase(room,blocked?'blocked':'reconsent');this.status.set(room,blocked?'봇 차단됨 — 차단을 풀면 자동으로 다시 연결':`재연결 또는 권한 확인 필요 (${res.status})`);
          // 강퇴·차단된 봇은 DJ가 차단을 풀 때까지 403이 옵니다. 멈추지 않고 방송 대기와 같은 간격(최대 10초)으로 계속 확인해, 풀리면 바로 다시 붙습니다.
          if(!blocked)return;waitingForLive=true;}
        else if(!res.ok){retryAfter=retryAfterMs(res.headers.get('retry-after'));await res.body?.cancel().catch(()=>{});throw Error(`API ${res.status}`);}
        else {
          openedAt=Date.now();this.setLive(room,true);this.status.set(room,'방송 연결됨');this.setPhase(room,'connected');void this.ensureFollow(room).catch(()=>{});
          // 연결에 성공해 이벤트 프레임을 하나씩 처리하는 부분. 이벤트 종류: end(종료/중복연결), chat, presence(입장), like, donation.
          const watchdog=createStreamWatchdog({timeoutMs:STREAM_IDLE_MS,onTimeout:()=>idleController.abort(Error('Spoon event stream idle timeout'))});
          let lastMalformedAt=0;
          const reportMalformed=()=>{const now=Date.now();if(!lastMalformedAt||now-lastMalformedAt>=60000){lastMalformedAt=now;this.store.log(room,'system','stream-invalid-event',{});}};
          try{for await(const f of frames(res.body,{onActivity:watchdog.touch,onMalformed:reportMalformed})){
            if(signal.aborted)return;
            if(!f.data||typeof f.data!=='object'||(['chat','presence','like','donation','follow'].includes(f.event)&&f.data.user?.id==null)){reportMalformed();continue;}
            // 서버가 보낸 종료 신호. DUPLICATE_CONNECTION이면 다른 서버가 이 방송을 잡은 것이므로 재연결하지 않습니다. LIVE_ENDED면 입장 인사 기록을 초기화합니다.
            if(f.event==='end'){
              this.donationVoice.clear(room);
              if(f.data.reason==='DUPLICATE_CONNECTION'){this.status.set(room,'다른 서버가 연결됨 — 재연결 중지');this.setLive(room,false);this.setPhase(room,'replaced');return;}
              if(f.data.reason==='LIVE_ENDED'){for(const k of this.greeted)if(k.startsWith(room+':'))this.greeted.delete(k);this.store.transaction(room,r=>{r.introDueAt=null;if(r.liveSession)r.liveSession.ended=true;});}
              break;
            }
            // 채팅 처리: 금칙어 검사 -> DJ 본인 여부 판별 -> 대화 분위기 기록 -> 이벤트 ID를 해시로 만들어(스푼 id가 없으면 내용으로 대체) engine에 전달합니다. 해시 ID로 같은 이벤트가 재전송돼도 한 번만 처리되게 합니다.
            if(f.event==='chat'){
              const {data}=f;const cfg=this.store.load(room).settings;
              const banned=cfg.bannedWords.some(w=>String(data.message).includes(w));
              if(banned)this.store.log(room,data.user.id,'banned-word',{message:data.message});
              if(!banned){
                const fromDj=data.isDj===true||String(data.user.id)===String(room);
                if(cfg.chatOpenerEnabled&&(!fromDj||!this.engine.isBotEcho(room,data.message,Date.now())))this.engine.conversation.noteActivity(room,Date.now());
                if(!fromDj)this.engine.conversation.noteSpeaker(room,data.user.id,data.user.nickname,Date.now());
                if(!fromDj){this.queueBirthday(room,data.user);try{this.engine.visit(room,data.user,Date.now(),{greet:false});}catch{}}
                // 해시(SHA-256) = 입력이 같으면 항상 같은 고정 길이 문자열이 나오는 단방향 변환. 여기서는 "스푼 이벤트 id(없으면 시각:사용자:내용)"를 해시해 채팅 한 건의 고유 번호로 쓰고, 같은 이벤트가 다시 와도 한 번만 처리되게 합니다.
                const chat={...data,id:createHash('sha256').update(f.id||`${data.sentTime}:${data.user.id}:${data.message}`).digest('hex'),delivery:true};
                this.donationVoice.chat(room,chat);
                this.engine.noteSeen(room,data.user);if(fromDj)this.rememberDj(room,data.user);await this.runChatEvent(room,chat);
              }
            // 입장 알림: 방문 기록 -> 입장 인사(첫 입장 때만, 생일 축하가 나갔으면 생략) 대기열 등록. 조용 모드(quiet)면 쌓아 두기만 하고 즉시 전송은 하지 않습니다.
            }else if(f.event==='presence'){
              if(f.data.type&&f.data.type!=='JOIN')continue;
              // 입장 인사에는 청취자 이름이 포함될 수 있으므로 고정된 이벤트 종류만 공개합니다.
              try{this.broadcastOverlay?.recordSignal(room,'청취자 입장');}catch{/* 오버레이 오류는 스푼 이벤트 처리를 막지 않습니다. */}
              this.engine.recordSpoonTemperature(room,f.data);
              try{this.engine.trackJoin(room,{...f.data.user,isManager:f.data.isManager===true},Date.now());}catch{}
              const birthday=this.queueBirthday(room,f.data.user);
              // 방문은 입장 인사보다 먼저, noteSeen보다도 먼저 기록해야 오늘 첫 입장인지·처음 보는 청취자인지 알 수 있습니다.
              let welcome=null;try{welcome=this.engine.visit(room,f.data.user,Date.now());}catch{}
              this.engine.noteSeen(room,f.data.user);const key=`${room}:${f.data.user.id}`;if(!this.greeted.has(key)){this.greeted.add(key);const s=this.store.load(room).settings;
              // 생일 축하를 보냈으면 같은 사람에게 입장 인사를 한 번 더 하지 않습니다.
              welcome??=(s.welcome||'').replaceAll('{name}',f.data.user.nickname||'청취자'); // 방문 기록에 실패해도 기본 인사는 합니다.
              if(s.welcomeEnabled&&welcome&&!birthday){this.outbox.enqueue(room,'presence:'+createHash('sha256').update(f.id||`${f.data.time}:${f.data.user.id}`).digest('hex'),welcome);if(!s.quiet)this.kickOutbox(room);}}
            }else if(f.event==='follow'){
              // 승인된 events.follow와 매니저 권한이 있는 방송의 신규 팬 이벤트만 처리한다.
              if(this.store.transaction(room,r=>greetOnce(this.engine,r,'follow',f.data.user,Date.now())))this.kickOutbox(room);
            // 좋아요 인사: 전송에 성공했을 때만 기록(recordLike)해, 실패한 인사가 "보낸 것"으로 처리되지 않게 합니다.
            }else if(f.event==='like'){
              // 좋아요 수량·보낸 사람을 제외하고 활동 종류만 방송 화면에 표시합니다.
              try{this.broadcastOverlay?.recordSignal(room,'좋아요 도착');}catch{/* 오버레이 오류는 스푼 이벤트 처리를 막지 않습니다. */}
              const out=this.engine.likeGreeting(room,{...f.data,id:f.id||`${f.data.time}:${f.data.user.id}`},{commit:false});
              if(out.text&&await this.send(room,out.text))this.engine.recordLike(room,out.receipt);
            // 후원 처리: 화면 캡처 대상 기록, 공통 후원 로직(engine.processDonation), 음성 읽기 큐 등록 순으로 진행합니다.
            }else if(f.event==='donation'){
              // 후원자 이름과 스푼 수는 공개하지 않고 후원 도착 사실만 표시합니다.
              try{this.broadcastOverlay?.recordSignal(room,'후원 도착');}catch{/* 오버레이 오류는 스푼 이벤트 처리를 막지 않습니다. */}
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
          }}finally{watchdog.stop();}
          if(signal.aborted)return;
          this.setLive(room,false);this.status.set(room,'연결 재시도 중');this.setPhase(room,'retrying');
        }
      }catch(e){
        if(signal.aborted)return;
        this.setLive(room,false);
        if(e.code==='SPOON_RECONSENT'){
          // 기존 방과 설정을 남겨 둔다. 같은 DJ가 다시 동의하면 connect()가 수신을 재개한다.
          this.status.set(room,'스푼 연결 만료 — 같은 방송 계정으로 다시 연결해 주세요.');
          this.setPhase(room,'reconsent');
          this.store.log(room,'system','connection-reauth-required',{reason:'invalid_grant'});
          return;
        }
        this.status.set(room,'연결 재시도 중');this.setPhase(room,'retrying');this.store.log(room,'system','connection-error',{message:e.message});
      }
      // 다음 재시도까지 대기합니다. 중지(abort) 신호가 오면 타이머를 즉시 해제하고 깨어납니다.
      // 순서 주의: 대기 시간은 "현재 backoff"로 계산한 뒤, 줄 끝에서 backoff를 ×1.5 올립니다(5000→7500→11250→…→60000). 정상 연결 때는 위에서 backoff=5000으로 초기화됩니다.
      if(openedAt&&Date.now()-openedAt>=60000)backoff=5000;
      const wait=waitingForLive?liveRetryDelay(backoff,true):Math.max(retryDelayWithJitter(backoff),retryAfter);
      await new Promise(resolve=>{const timer=setTimeout(done,wait);function done(){clearTimeout(timer);signal.removeEventListener('abort',done);resolve();}signal.addEventListener('abort',done,{once:true});});backoff=Math.min(60000,backoff*1.5);
    }}finally{if(this.running.get(room)===controller&&this.store.load(room)){this.setLive(room,false);this.running.delete(room);}}
  }
  // 방의 방송 중 상태를 바꿉니다. 상태가 바뀔 때 청취자 스냅샷·대화 시작 상태를 초기화하고, 방송 시작 시 공지 타이머와 첫 소개 시각을 맞추며, 방송 시간 집계를 열고 닫습니다. 모두 하나의 트랜잭션입니다.
  setLive(room,live){this.store.transaction(room,r=>{this.engine.syncBuffs(r);if(r.live!==live){r.listenerSnapshot={};delete r.departureWatch;this.engine.conversation.resetOpener(room);}if(live&&r.live!==true)for(const key of this.timers.keys())if(key.startsWith(room+':'))this.timers.set(key,Date.now()); /* 방송 시작 때 공지가 한꺼번에 나가지 않도록 */ r.live=live;this.engine.syncBuffs(r);if(live&&!r.introDueAt)r.introDueAt=Date.now()+600000;
    // 방송일수·방송시간 집계: 연결되면 방송 세션을 열고, 끊기면 닫습니다.
    if(live)this.engine.liveStart(r,Date.now());else this.engine.liveEnd(r,Date.now());});}
  // 봇 계정이 DJ를 팔로우해 두면 DJ가 스푼 앱에서 봇을 고정 매니저로 바로 지정할 수 있습니다. (dj.follow 권한이 있을 때 한 번만)
  // 봇이 DJ를 한 번만 자동으로 팔로우합니다(dj.follow 권한이 있고 아직 종료 상태가 아닐 때). 결과는 botFollow에 저장해 followed/blocked/no-permission이면 다시 시도하지 않습니다.
  async ensureFollow(room){
    const r=this.store.load(room);if(!r||followDone(r.botFollow))return;
    const row=this.store.db.prepare('SELECT data FROM tokens WHERE room=?').get(room);if(!row)return;
    if(!hasScope(unseal(row.data,this.env.TOKEN_KEY),'dj.follow')){
      // 서버는 dj.follow 를 요청하도록 설정돼 있는데(SPOON_EXTRA_SCOPES) 이 DJ 는 그 설정 전에 동의해서 토큰에 권한이 없는 경우:
      // 'needs-consent' 로 기록해 화면이 "한 번 다시 연결해 주세요"라고 안내하게 합니다. 종료 상태가 아니라서 재동의 뒤 다음 연결 때 바로 팔로우해요.
      // 서버에 dj.follow 설정이 없으면(기본) 아무것도 기록하지 않습니다. DJ 가 할 수 있는 일이 없기 때문이에요.
      if(oauthScope(this.env).split(' ').includes('dj.follow')&&r.botFollow?.status!=='needs-consent')this.store.transaction(room,rr=>{rr.botFollow={status:'needs-consent',at:Date.now()};});
      return;
    }
    const token=await this.access(room),res=await fetch(`${this.base}/v1/live/follow`,{method:'POST',headers:{Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(10000)});
    let body='';if(res.status!==204){try{body=(await res.text()).slice(0,500);}catch{}}
    const status=followResult(res.status,body);
    this.store.transaction(room,rr=>{rr.botFollow={status,at:Date.now()};});
  }
  // 청취 자동 보상용으로 현재 청취자 목록을 모두 읽어 engine에 스냅샷으로 넘깁니다. 페이지(cursor) 순환·100페이지 초과를 방어하고, 하나라도 실패하면 이번 시간 적립을 하지 않도록 스냅샷을 비워(보상 오지급 방지) 사유를 상태에 남깁니다.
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
      if(listeners.some(x=>!x||typeof x.id!=='string'||!x.id))throw Error('청취자 목록을 온전히 확인하지 못했습니다.');
      if(this.store.load(room)?.live&&this.engine.listenerSnapshot(room,listeners))this.kickOutbox(room);
    }catch(error){if(this.store.load(room))this.store.transaction(room,r=>{r.listenerSnapshot={};delete r.departureWatch;r.listeningStatus=error.message;});}
  }
  // 이번 방송 후원 합계(관리 화면 "이번 방송 후원" 카드): 스푼 GET /v1/live/donations 를 모두 읽어 요약합니다. 권한 donations.read 가 없으면 안내 문장으로 실패합니다.
  // 읽기 전용이라 방 데이터는 바꾸지 않습니다. 방송 중이 아니면(404) 오류 대신 {live:false} 를 돌려줍니다.
  async donationSummary(room){
    const row=this.store.db.prepare('SELECT data FROM tokens WHERE room=?').get(room);if(!row)throw Error('스푼 연결이 필요합니다.');
    if(!hasScope(unseal(row.data,this.env.TOKEN_KEY),'donations.read'))throw Error(NO_SCOPE_MESSAGE);
    try{
      const {donations,truncated}=await fetchAllDonations({base:this.base,token:await this.access(room)});
      return {live:true,truncated,...summarizeDonations(donations)};
    }catch(error){if(error.notLive)return {live:false};throw error;}
  }
  // 주기 스케줄러(서버가 1초 단위로 호출). 방마다 격리해서 처리합니다: 청취자 확인(60초마다) -> 방 상태 정리·후원 대결 종료·DJ 타이머·퀴즈 만료 -> 보낼 공지 선택(소개 > 자동 퀴즈 > 자동 대화 > 주기 공지 > 먼저 말 걸기) -> 대기열 비우기 -> 선택된 공지를 실제 전송하고 성공했을 때만 "보냄" 상태를 저장. 겹쳐 실행되지 않도록 ticking 플래그로 막습니다.
  async tick(){
    if(this.ticking)return;this.ticking=true;
    try{for(const id of this.store.ids()){try{ // 한 방의 오류가 뒤따르는 다른 방의 처리를 막지 않도록 방마다 격리합니다.
      const listeningRoom=this.store.load(id);if(!listeningRoom)continue;const pollKey='listeners:'+id;
      if(this.configured()&&listeningRoom.live&&(listeningRoom.settings.listenRewards||listeningRoom.settings.hitRunEnabled||listeningRoom.settings.farewellEnabled)&&Date.now()-(this.timers.get(pollKey)||0)>=60000){this.timers.set(pollKey,Date.now());await this.pollListeners(id);}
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
        // 방송 소개(intro): introDueAt(ms 시각)에 도달하면 소개 문구를 보냅니다. 방송이 시작될 때 +10분(600000ms)으로 예약되고, 보낸 뒤에도 +10분으로 다시 잡습니다(맨 아래 isIntro 처리).
        // 위 return 조건은 우선순위입니다: 방송 중이 아니거나 조용 모드·봇 꺼짐이거나 마지막 응답 후 responseGap(초) 안이면 이번 tick에서는 아무 공지도 고르지 않습니다.
        if(r.settings.introEnabled){if(!r.introDueAt)r.introDueAt=Date.now()+600000;if(Date.now()>=r.introDueAt){notice=r.settings.introText;isIntro=true;return;}}
        quiz=autoQuizCandidate(this.engine,r,Date.now());if(quiz)return;
        autoChat=autoChatCandidate(r,Date.now(),(min,max)=>this.engine.int(min,max));if(autoChat){notice=autoChat.text;return;}
        for(const a of r.settings.announcements){
          // 주기 공지: timers Map(메모리)에 "마지막으로 보낸 시각"을 둡니다. 처음 보는 공지는 지금을 기준 시각으로 등록만 하고(서버 재시작 직후 한꺼번에 나가는 것 방지) 다음 주기부터 보냅니다. a.minutes는 분 단위라 *60000으로 ms로 바꿉니다.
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
