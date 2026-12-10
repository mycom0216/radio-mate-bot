// [screen-capture.mjs] 후원 순간 화면 캡처(사진·영상) 연동: 확장 인증 토큰, 후원 이벤트 기록, 파일 보관·조회·ZIP·정리.
// 주요 export: ScreenCapture 클래스, inspectPng, inspectVideo.
// 흐름: DJ가 연결 토큰 발급(issue, 12시간) -> 확장이 토큰으로 list를 폴링해 후원 이벤트 수신 -> 확장이 PNG/WebM 업로드(save/saveVideo) -> 서버가 data/captures 아래 보관 -> DJ가 관리 화면에서 보기·다운로드(file/zip)·삭제.
// 연결: server.mjs의 캡처 라우트, zip-store.mjs(ZIP), 확장 소스는 extensions/donation-capture/ 입니다.
// 보안:
//  - 확장 토큰은 해시(SHA-256)로만 저장하고, 비교는 timingSafeEqual 입니다. 토큰 형식(43자 base64url)을 먼저 검사합니다.
//  - 업로드 파일은 시그니처·크기를 직접 검사(inspectPng/inspectVideo)하고, 저장 경로는 서버가 만든 이름뿐이라 경로 탈출이 불가능합니다(읽을 때도 보관 폴더 안인지 재확인).
//  - 파일은 방(room) 단위로 분리되고 다른 방의 id로는 404입니다.
//  - 방마다 업로드 속도 제한(사진 분당 30, 영상 분당 6), 보관 한도(개수·용량·기간)를 둡니다.
import {randomBytes,createHash,timingSafeEqual} from 'node:crypto';
import {mkdirSync,writeFileSync,renameSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {join,resolve,sep} from 'node:path';
import {buildZip} from './zip-store.mjs';
// 문자열의 SHA-256 hex. 토큰과 후원 ID를 원문 대신 해시로 저장·비교할 때 씁니다.
const hash=value=>createHash('sha256').update(value).digest('hex');

// 서버는 후원 알림(트리거)을 확장 기능에 전달하고, 확장 기능이 올려 보낸 PNG 화면을 이 서버가 돌아가는 PC의 data/captures 폴더에 보관합니다.
// DJ는 관리 화면에서 보관된 캡처를 보고(태블릿·폰 브라우저 포함) 기기에 내려받습니다. 파일 이름은 서버가 만든 영문·숫자뿐이라 경로를 속일 수 없고,
// 파일은 그 DJ 방(room)에만 속하며 로그인한 해당 DJ에게만 보여 줍니다.
// PNG 파일의 시작 8바이트(시그니처)와 마지막 IEND 청크 12바이트. 위장 파일 검사에 씁니다.
// 시그니처(매직 넘버) = 파일 종류마다 맨 앞에 정해진 고정 바이트. 확장자(.png)는 이름만 바꾸면 속일 수 있지만 내용의 앞뒤 바이트까지 맞추기는 어려워 위장 파일 1차 방어가 됩니다.
// PNG_END의 앞 4바이트(0,0,0,0)는 IEND 청크의 데이터 길이(0), 'IEND'(0x49 45 4e 44) 뒤 4바이트는 CRC(체크섬)입니다.
const PNG_SIGNATURE=Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),PNG_END=Buffer.from([0,0,0,0,0x49,0x45,0x4e,0x44,0xae,0x42,0x60,0x82]);
// status가 붙은 Error를 만드는 헬퍼(예외로 던질 때 throw fail(...)).
const fail=(message,status=400)=>Object.assign(Error(message),{status});
// PNG 한 장이 정말 PNG인지(서명·IHDR 크기·IEND 끝)와 화면 크기가 상식적인지 확인하고 가로·세로를 돌려줍니다.
// 후원 순간 영상(WebM)인지 확인합니다: EBML 머리표(1A 45 DF A3)와 문서 종류 'webm', 크기 8KB~50MB.
export function inspectVideo(bytes){
 // 0x1a45dfa3 = EBML 머리표(WebM/Matroska 컨테이너의 시작 4바이트). 앞 64바이트 안에 문서 종류 문자열 'webm'이 있는지도 확인합니다. 영상 안 프레임까지 해석하지는 않아 {}(크기 정보 없음)를 돌려줍니다.
 // 두 번째 인자(413/400): 50MB 초과면 413(Payload Too Large), 그 밖의 크기 오류는 400, 형식이 틀리면 415(Unsupported Media Type)입니다.
 if(!Buffer.isBuffer(bytes)||bytes.length<8*1024||bytes.length>50*1024*1024)throw fail('영상 크기가 올바르지 않습니다. (8KB~50MB)',bytes?.length>50*1024*1024?413:400);
 if(bytes.readUInt32BE(0)!==0x1a45dfa3||!bytes.subarray(0,64).includes(Buffer.from('webm')))throw fail('올바른 WebM 영상이 아닙니다.',415);
 return {};
}
// PNG의 시그니처·IHDR·IEND와 크기(1KB~8MB, 100~10000px)를 검사하고 {width,height}를 돌려줍니다. 위의 주석 한 줄은 이 함수 설명입니다.
export function inspectPng(bytes){
 if(!Buffer.isBuffer(bytes)||bytes.length<1000||bytes.length>8*1024*1024)throw fail('PNG 크기가 올바르지 않습니다. (1KB~8MB)',bytes?.length>8*1024*1024?413:400);
 if(!bytes.subarray(0,8).equals(PNG_SIGNATURE)||bytes.readUInt32BE(8)!==13||bytes.toString('latin1',12,16)!=='IHDR'||!bytes.subarray(-12).equals(PNG_END))throw fail('올바른 PNG 이미지가 아닙니다.',415);
 // PNG 구조: 8바이트 시그니처 뒤에 [길이 4B][종류 4B][데이터][CRC 4B] 청크가 이어지고, 첫 청크는 항상 IHDR(길이 13)입니다. 그래서 offset 8=길이(13), 12~16='IHDR', 16~20=가로, 20~24=세로(모두 빅엔디언 4바이트 정수)를 읽습니다.
 const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20);
 if(width<100||height<100||width>10000||height>10000)throw fail('화면 크기가 올바르지 않습니다.');
 return {width,height};
}
// store: 상태 저장소. 아래 Map들(hits 등)은 방별 업로드 속도 제한·진단용 메모리 값이며 서버 재시작 시 초기화됩니다.
export class ScreenCapture {
 constructor(store,{now=Date.now}={}){
  Object.assign(this,{store,now,dir:null,maxFiles:1000,retentionDays:30,maxBytes:3*1024**3,hits:new Map(),videoHits:new Map(),lastPoll:new Map(),lastDonation:new Map()});
  // 서버에 보관한 캡처 목록(파일 내용은 data/captures 폴더, 여기에는 정보만)
  store.db.exec('CREATE TABLE IF NOT EXISTS capture_files(id TEXT PRIMARY KEY,room TEXT NOT NULL,created INTEGER NOT NULL,event_id TEXT NOT NULL,frame INTEGER NOT NULL,nickname TEXT NOT NULL,amount INTEGER NOT NULL,size INTEGER NOT NULL,width INTEGER NOT NULL,height INTEGER NOT NULL,path TEXT NOT NULL,UNIQUE(room,event_id,frame))');
  store.db.exec('CREATE INDEX IF NOT EXISTS capture_files_room ON capture_files(room,created)');
 }
 // 보관 폴더와 한도를 정합니다. 설정하지 않으면(공개 체험 등) 업로드를 받지 않습니다.
 configure({dir,maxFiles=1000,retentionDays=30,maxBytes=3*1024**3}={}){
  this.dir=dir?resolve(dir):null;Object.assign(this,{maxFiles,retentionDays,maxBytes});
  if(this.dir)mkdirSync(this.dir,{recursive:true});
 }
 // 스푼 연결에 동의(토큰 보관)한 방인지 확인합니다. 동의가 사라지면 캡처 연동도 자동 비활성화됩니다.
 authorized(room){return !!this.store.db.prepare('SELECT 1 FROM tokens WHERE room=?').get(room);}
 // 캡처 연동이 켜져 있는지(토큰이 있고 만료 전이며 방이 연결 상태인지)와 만료 시각.
 status(room){const data=this.store.load(room)?.screenCapture;return {enabled:!!data&&data.expiresAt>this.now()&&this.authorized(room),expiresAt:data?.expiresAt||null};}
 // 관리 화면용 진단: 확장이 서버에 마지막으로 접속한 시각과, 마지막으로 받은 후원이 왜 캡처 대상이 되었는지(되지 않았는지)를 보여 줍니다.
 // 둘 다 서버를 다시 시작하면 초기화되는 메모리 값입니다. 서버에 보관된 캡처 장수도 함께 돌려줍니다.
 diagnostics(room){return {...this.status(room),lastPollAt:this.lastPoll.get(room)||null,lastDonation:this.lastDonation.get(room)||null,stored:this.usage(room)};}
 // 확장용 토큰을 새로 발급합니다(이전 토큰은 무효가 됨). 평문 토큰은 이 반환값으로만 한 번 전달되고 저장소에는 해시만 남습니다.
 issue(room){
  if(!this.authorized(room))throw Error('실제 DJ 계정을 먼저 연결해주세요.');
  // randomBytes(32) = 암호학적으로 안전한 난수 32바이트(256비트) → base64url 인코딩하면 43자(= server.mjs의 {43} 정규식과 대응). 유효기간 12시간(12*3600000ms).
  // 같은 방에 다시 발급하면 r.screenCapture 전체가 새 객체로 교체되므로 이전 토큰과 대기 이벤트는 자동으로 무효가 됩니다.
  const token=randomBytes(32).toString('base64url'),expiresAt=this.now()+12*3600000;
  this.store.transaction(room,r=>{r.screenCapture={tokenHash:hash(token),expiresAt,events:[],sequence:0};});
  return {token,expiresAt,dj:this.store.load(room).name};
 }
 // 캡처 연동을 끊고 대기 중인 이벤트를 지웁니다.
 revoke(room){this.store.transaction(room,r=>{delete r.screenCapture;});}
 // 만료됐거나 동의가 사라진 방의 연동을 해제하고, 2분 넘은 오래된 이벤트를 정리합니다(주기적으로 호출).
 prune(){for(const room of this.store.ids()){const config=this.store.load(room)?.screenCapture;if(!config)continue;if(config.expiresAt<=this.now()||!this.authorized(room)){this.revoke(room);continue;}if(config.events.some(event=>this.now()-event.receivedAt>120000))this.store.transaction(room,r=>{r.screenCapture.events=r.screenCapture.events.filter(event=>this.now()-event.receivedAt<=120000);});}}
 // 확장이 보낸 토큰으로 방 ID를 찾습니다. 해시를 상수 시간 비교하고 만료·연결 상태까지 확인합니다. 없으면 null.
 resolve(token){
  // 저장된 해시와 입력 토큰의 해시를 timingSafeEqual(항상 같은 시간이 걸리는 비교)로 견줍니다. 일반 ===는 앞부분이 다르면 빨리 끝나 응답 시간 차이로 값을 추측당할 수 있는데(타이밍 공격), 이를 막기 위함입니다. 길이가 같아야 하므로 64자(hex) 검사를 먼저 합니다.
  if(typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token))return null;const key=hash(token);
  for(const room of this.store.ids()){const data=this.store.load(room)?.screenCapture;if(data?.expiresAt>this.now()&&typeof data.tokenHash==='string'&&data.tokenHash.length===64&&timingSafeEqual(Buffer.from(key),Buffer.from(data.tokenHash))&&this.authorized(room))return room;}
  return null;
 }
 // 후원 알림에서 후원 시각(밀리초)을 찾습니다. 스푼 알림마다 필드 이름이 다를 수 있어 time·sentTime·createdAt 등을 차례로 보고(초 단위·문자열 날짜도 인식),
 // 어느 것도 없으면 서버가 받은 시각을 씁니다. 반환: {ms, fromEvent}
 static eventTime(data,now){
  for(const value of [data?.time,data?.sentTime,data?.createdAt,data?.created,data?.timestamp]){
   if(value===undefined||value===null||value==='')continue;
   let ms=typeof value==='number'?value:/^\d+(\.\d+)?$/.test(String(value).trim())?Number(value):Date.parse(value);
   // 1e11(= 1000억)은 밀리초로 보면 1973년이라 그보다 작은 값은 현실의 밀리초일 수 없고, 초 단위(Unix time)로 판단해 1000을 곱합니다. (초 단위 현재 시각은 약 1.7e9)
   if(Number.isFinite(ms)&&ms>0&&ms<1e11)ms*=1000; // 초 단위 값
   if(Number.isFinite(ms))return {ms,fromEvent:true};
  }
  return {ms:now,fromEvent:false};
 }
 // 스푼 후원 이벤트 하나를 캡처 대상으로 기록할지 결정합니다. 조건: 연동 켜짐, 보낸 사람·금액 정상, 기준 스푼(settings.screenCaptureMin, 기본 200) 이상, 2분 이내의 최신 이벤트, 중복 아님. 결과 사유는 note()로 방마다 저장해 관리 화면에서 "왜 캡처가 안 됐는지" 볼 수 있게 합니다.
 record(room,frame){
  const data=frame?.data,now=this.now(),min=this.store.load(room)?.settings?.screenCaptureMin??200;
  const rawId=data?.user?.id,userId=typeof rawId==='string'?rawId:Number.isSafeInteger(rawId)?String(rawId):'',amount=Number(data?.amount),nickname=String(data?.user?.nickname||'청취자').slice(0,40);
  // 어떤 이유로 대상이 되었는지(되지 않았는지)를 방마다 기억해 관리 화면에서 보여 줍니다.
  const note=result=>{this.lastDonation.set(room,{at:now,amount:Number.isFinite(amount)?amount:null,nickname,result,min});if(this.lastDonation.size>500)this.lastDonation.delete(this.lastDonation.keys().next().value);return result==='recorded';};
  if(!this.status(room).enabled)return note('not-connected');
  if(!userId)return note('bad-user');
  if(!Number.isSafeInteger(amount)||amount<1)return note('bad-amount');
  // 기준 스푼(설정 screenCaptureMin, 기본 200) 미만의 후원은 캡처 대상으로 기록하지 않습니다.
  if(amount<min)return note('below-min');
  const {ms:time,fromEvent}=ScreenCapture.eventTime(data,now);
  if(fromEvent&&Math.abs(now-time)>120000)return note('stale');
  // 같은 후원이 SSE로 두 번 와도 한 번만 기록하도록 이벤트 id(없으면 내용 전체)를 해시해 중복 키로 씁니다. 대기 목록(events)은 최근 2분(120000ms)·최대 100건만 유지합니다.
  // result 기본값 'duplicate'는 트랜잭션 안에서 새로 push했을 때만 'recorded'로 바뀝니다(연동이 그 사이 만료됐으면 'not-connected').
  const id=hash(frame.id||JSON.stringify(data));let result='duplicate';
  this.store.transaction(room,r=>{const config=r.screenCapture;if(!config||config.expiresAt<=now){result='not-connected';return;}
   config.events=config.events.filter(event=>now-event.receivedAt<=120000);
   if(config.events.some(event=>event.id===id))return;
   config.events.push({id,sequence:++config.sequence,userId,nickname,amount,time,receivedAt:now});config.events=config.events.slice(-100);result='recorded';
  });
  return note(result);
 }
 // 확장이 폴링하는 새 후원 이벤트 목록(after 이후, 2분 이내). 사용자 ID는 응답에서 뺍니다. 호출 시각은 "확장 마지막 접속" 진단에 기록됩니다.
 list(room,after=0){const r=this.store.load(room),config=r.screenCapture;this.lastPoll.set(room,this.now());if(this.lastPoll.size>500)this.lastPoll.delete(this.lastPoll.keys().next().value);return {dj:r.name,expiresAt:config.expiresAt,cursor:config.sequence,events:config.events.filter(event=>event.sequence>after&&this.now()-event.receivedAt<=120000).map(({userId,...event})=>event)};}
 // ── 서버 보관 ──
 // 확장 기능이 올린 PNG 한 장을 검사해 보관합니다. 같은 (후원, 장 번호)는 한 번만 받고, 방마다 분당 30장까지만 받습니다.
 // 사진 1장 저장. 검증 순서: 폴더 설정 -> 메타 형식 -> 속도 제한 -> PNG 검사 -> 중복(후원+장 번호) 확인 -> 저장. 중복이면 새로 쓰지 않고 기존 id를 돌려줍니다.
 save(room,meta,bytes){
  if(!this.dir)throw fail('이 서버에는 캡처를 보관할 폴더가 설정되어 있지 않습니다.',503);
  const eventId=String(meta?.eventId||''),frame=Number(meta?.frame),amount=Number(meta?.amount),time=Number(meta?.time),nickname=String(meta?.nickname||'').normalize('NFKC').replace(/[\u0000-\u001f\u007f]/g,'').trim().slice(0,40)||'청취자';
  if(!/^[A-Za-z0-9_-]{1,80}$/.test(eventId)||!Number.isInteger(frame)||frame<1||frame>9||!Number.isSafeInteger(amount)||amount<0||!Number.isFinite(time))throw fail('캡처 정보가 올바르지 않습니다.');
  // 속도 제한(슬라이딩 윈도): 방마다 최근 업로드 시각(ms) 배열을 두고 60초(60000ms) 이내 것만 남겨 개수를 셉니다. 한도(30장)에 이르면 429(Too Many Requests)로 거절합니다.
  const now=this.now(),recent=(this.hits.get(room)||[]).filter(at=>now-at<60000);
  if(recent.length>=30)throw fail('캡처 업로드가 너무 많습니다. 잠시 후 다시 시도해주세요.',429);
  const {width,height}=inspectPng(bytes);
  const existing=this.store.db.prepare('SELECT id FROM capture_files WHERE room=? AND event_id=? AND frame=?').get(room,eventId,frame);
  if(existing)return {id:existing.id,duplicate:true};
  recent.push(now);this.hits.set(room,recent);if(this.hits.size>500)this.hits.delete(this.hits.keys().next().value);
  return this.persist(room,{eventId,frame,amount,time,nickname,bytes,width,height,ext:'png',label:'f'+frame},now);
 }
 // 파일 한 개를 디스크에 쓰고 목록(DB)에 기록한 뒤 보관 한도를 정리합니다. (사진과 영상이 함께 씁니다)
 // 파일을 임시 이름으로 쓰고 rename 하는 방식(중간에 끊겨도 반쪽 파일이 남지 않음)으로 저장한 뒤 DB에 기록하고 한도를 정리합니다. 경로는 해시된 방 키/날짜(한국시간)/파일명 구조입니다.
 persist(room,{eventId,frame,amount,time,nickname,bytes,width,height,ext,label},now){
  // id: 난수 12바이트 = hex 24자(files()/file()의 24자 검사와 대응). stamp: 후원 시각에 9시간을 더한 KST 'YYYY-MM-DDTHH:MM:SS...' 문자열. roomKey: 방 ID를 해시한 앞 16자라 폴더 이름에 방 ID가 그대로 드러나지 않습니다.
  // 파일명 예: 213045_500spoon_ab12cd34_f1_9f3a1c.png (시분초_금액_후원ID앞8자_종류_난수6자). 사용자 입력(닉네임)은 파일명에 넣지 않아 경로 조작이 불가능합니다.
  const id=randomBytes(12).toString('hex'),stamp=new Date(time+9*3600000).toISOString(),day=stamp.slice(0,10),roomKey=hash(room).slice(0,16);
  const file=`${stamp.slice(11,19).replaceAll(':','')}_${amount}spoon_${eventId.slice(0,8)}_${label}_${id.slice(0,6)}.${ext}`,relative=`${roomKey}/${day}/${file}`,full=join(this.dir,...relative.split('/'));
  mkdirSync(join(this.dir,roomKey,day),{recursive:true});
  const temporary=full+'.tmp';writeFileSync(temporary,bytes,{mode:0o600});renameSync(temporary,full);
  this.store.db.prepare('INSERT INTO capture_files(id,room,created,event_id,frame,nickname,amount,size,width,height,path) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(id,room,Math.min(Math.floor(time),now),eventId,frame,nickname,amount,bytes.length,width,height,relative);
  this.pruneFiles(room);
  return {id,duplicate:false,size:bytes.length};
 }
 // 후원 순간 영상 한 개(WebM)를 검사해 보관합니다. 사진과 같은 후원 번호에 frame 0으로 묶이고, 방마다 분당 6개·한 후원에 1개만 받습니다.
 // 영상 1개 저장. 사진과 같은 후원 번호에 frame 0으로 묶어 저장합니다.
 saveVideo(room,meta,bytes){
  if(!this.dir)throw fail('이 서버에는 캡처를 보관할 폴더가 설정되어 있지 않습니다.',503);
  const eventId=String(meta?.eventId||''),amount=Number(meta?.amount),time=Number(meta?.time),nickname=String(meta?.nickname||'').normalize('NFKC').replace(/[\u0000-\u001f\u007f]/g,'').trim().slice(0,40)||'청취자';
  if(!/^[A-Za-z0-9_-]{1,80}$/.test(eventId)||!Number.isSafeInteger(amount)||amount<0||!Number.isFinite(time))throw fail('영상 정보가 올바르지 않습니다.');
  const now=this.now(),recent=(this.videoHits.get(room)||[]).filter(at=>now-at<60000);
  if(recent.length>=6)throw fail('영상 업로드가 너무 많습니다. 잠시 후 다시 시도해주세요.',429);
  inspectVideo(bytes);
  const existing=this.store.db.prepare('SELECT id FROM capture_files WHERE room=? AND event_id=? AND frame=0').get(room,eventId);
  if(existing)return {id:existing.id,duplicate:true};
  recent.push(now);this.videoHits.set(room,recent);if(this.videoHits.size>500)this.videoHits.delete(this.videoHits.keys().next().value);
  return this.persist(room,{eventId,frame:0,amount,time,nickname,bytes,width:0,height:0,ext:'webm',label:'video'},now);
 }

 // 보관 목록(최근 것부터). 파일 내용은 포함하지 않습니다.
 // 보관 목록(최신순, 최대 1000건). 내부 파일 경로는 응답에서 제거하고 kind(image/video)만 알려 줍니다.
 files(room,limit=300){
  return this.store.db.prepare('SELECT id,event_id AS eventId,frame,nickname,amount,created AS time,size,width,height,path FROM capture_files WHERE room=? ORDER BY created DESC,frame ASC LIMIT ?').all(room,Math.max(1,Math.min(1000,limit))).map(({path,...row})=>({...row,kind:path.endsWith('.webm')?'video':'image'}));
 }
 // 방의 보관 장수와 총 용량.
 usage(room){const row=this.store.db.prepare('SELECT COUNT(*) AS count,COALESCE(SUM(size),0) AS bytes FROM capture_files WHERE room=?').get(room);return {count:row.count,bytes:row.bytes};}
 // 파일 한 장을 읽습니다. 다른 방의 파일이거나 없으면 404입니다.
 // id 형식(24자 hex)과 방 소유를 확인하고, 해석된 경로가 보관 폴더 안인지(path traversal 방지) 확인한 뒤 파일을 읽습니다.
 file(room,id){
  const row=/^[a-f0-9]{24}$/.test(String(id))?this.store.db.prepare('SELECT * FROM capture_files WHERE id=? AND room=?').get(id,room):null;
  if(!row||!this.dir)throw fail('보관된 캡처를 찾을 수 없습니다.',404);
  // resolve가 '..' 같은 경로 조각을 정리한 최종 경로를 만들고, 그 경로가 보관 폴더(+구분자) 밖이면 거절합니다(path traversal 방지). 구분자(sep)를 붙여 'captures2' 같은 이웃 폴더와 앞부분이 같아서 통과하는 실수를 막습니다.
  const full=resolve(this.dir,...row.path.split('/'));
  if(!full.startsWith(this.dir+sep)||!existsSync(full))throw fail('캡처 파일이 서버에서 삭제되었습니다.',404);
  return {data:readFileSync(full),row,kind:row.path.endsWith('.webm')?'video':'image',mime:row.path.endsWith('.webm')?'video/webm':'image/png'};
 }
 // 후원 한 건의 모든 장을 ZIP 하나로 묶습니다. (태블릿에서 한 번에 내려받기 위함)
 // 후원 한 건의 모든 파일을 ZIP으로 묶습니다.
 zip(room,eventId){
  const rows=this.store.db.prepare('SELECT * FROM capture_files WHERE room=? AND event_id=? ORDER BY frame').all(room,String(eventId||''));
  if(!rows.length)throw fail('보관된 캡처를 찾을 수 없습니다.',404);
  const entries=rows.map(row=>({name:`${new Date(row.created+9*3600000).toISOString().slice(0,10)}_${row.amount}spoon_${row.frame===0?'video.webm':'frame'+String(row.frame).padStart(2,'0')+'.png'}`,data:this.file(room,row.id).data,date:new Date(row.created)}));
  return {data:buildZip(entries),name:`RadioMate-${new Date(rows[0].created+9*3600000).toISOString().slice(0,10)}-${rows[0].amount}spoon.zip`};
 }
 // 선택한 캡처(ids) 또는 전부(ids 생략)를 지웁니다. 지운 개수를 돌려줍니다.
 // 선택한 id(최대 1000개) 또는 방 전체를 삭제합니다. 파일 삭제 경로도 보관 폴더 안인지 확인하고, 파일이 이미 없어도 DB 목록은 지웁니다.
 remove(room,ids=null){
  const rows=ids===null?this.store.db.prepare('SELECT id,path FROM capture_files WHERE room=?').all(room)
   :[...new Set(ids.filter(id=>/^[a-f0-9]{24}$/.test(String(id))))].slice(0,1000).map(id=>this.store.db.prepare('SELECT id,path FROM capture_files WHERE id=? AND room=?').get(id,room)).filter(Boolean);
  for(const row of rows){
   try{if(this.dir){const full=resolve(this.dir,...row.path.split('/'));if(full.startsWith(this.dir+sep))rmSync(full,{force:true});}}catch{/* 파일이 이미 없어도 목록은 정리합니다 */}
   this.store.db.prepare('DELETE FROM capture_files WHERE id=?').run(row.id);
  }
  return rows.length;
 }
 // 보관 기간(기본 30일)·개수(1000장)·용량(3GB) 한도를 넘는 오래된 캡처부터 지웁니다.
 // 보관 기간 초과분을 지운 뒤, 개수·용량 한도를 넘는 동안 오래된 것부터 지웁니다.
 pruneFiles(room){
  const old=this.store.db.prepare('SELECT id FROM capture_files WHERE room=? AND created<?').all(room,this.now()-this.retentionDays*86400000).map(row=>row.id);
  if(old.length)this.remove(room,old);
  let {count,bytes}=this.usage(room);
  while(count>this.maxFiles||bytes>this.maxBytes){
   // 반복마다 usage를 다시 계산해 한도 이하가 되면 멈춥니다. 지울 것이 없으면(oldest 비어 있음) 무한 루프를 막기 위해 break 합니다. 86400000ms = 하루(위의 기간 정리에서 retentionDays를 ms로 바꿀 때 사용).
   // 넘친 만큼만(개수 초과분, 용량 초과면 한 장씩) 가장 오래된 것부터 지웁니다.
   const oldest=this.store.db.prepare('SELECT id,size FROM capture_files WHERE room=? ORDER BY created ASC,rowid ASC LIMIT ?').all(room,Math.max(1,count-this.maxFiles));
   if(!oldest.length)break;
   this.remove(room,oldest.map(row=>row.id));({count,bytes}=this.usage(room));
  }
 }
}
