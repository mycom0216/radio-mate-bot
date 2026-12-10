// [voice.mjs] 청취자 "음성 메시지(보이스카드)" 수신함.
// 주요 export: VoiceInbox 클래스, voiceToken/voiceSlug(접수 링크 토큰 변환), audioType(파일 종류 판별), audioRange(재생용 Range 해석), MAX_VOICE_BYTES.
// 연결: server.mjs의 공개 접수 라우트(/v/<슬러그>)와 DJ용 수신함 API, privacy.mjs(삭제·보관 만료), backup.mjs(백업)가 사용합니다.
// 보안:
//  - 접수 링크의 토큰은 32바이트 난수이며 DJ가 켜기/끄기/교체(rotate)로 관리합니다. 공개 주소에는 base64url 슬러그를 씁니다.
//  - 파일 종류는 사용자가 보낸 MIME이 아니라 앞부분 바이트(매직 넘버)로 직접 판별합니다. 8MB 제한, IP·방당 10분 5개 제한, 방당 100개/100MB 제한.
//  - 파일 이름은 서버가 만든 UUID만 쓰고(요청값을 경로에 쓰지 않음), 권한 0o600으로 저장합니다.
import {randomBytes,randomUUID} from 'node:crypto';
import {mkdirSync,writeFileSync,readFileSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
// 음성 파일 1개의 최대 크기(8MB).
export const MAX_VOICE_BYTES=8*1024*1024;
// 64자 hex 토큰을 짧은 43자 base64url 슬러그로 바꿉니다(공개 URL용).
export const voiceSlug=token=>Buffer.from(token,'hex').toString('base64url');
// URL로 받은 값(hex 64자 또는 base64url 43자)을 내부 hex 토큰으로 되돌립니다. 다시 슬러그로 바꿔 원래와 같은지 확인해, 같은 토큰의 변형 표기를 허용하지 않습니다. 형식이 틀리면 null.
export function voiceToken(value){
  // hex(16진수 문자열)는 바이트 1개를 2글자로 적으므로 32바이트 = 64자, base64url은 6비트씩 묶어 32바이트 = 43자(패딩 '=' 없음)가 됩니다.
  if(/^[a-f0-9]{64}$/.test(value))return value;
  if(/^[A-Za-z0-9_-]{43}$/.test(value)){const token=Buffer.from(value,'base64url').toString('hex');if(voiceSlug(token)===value)return token;}
  return null;
}
// HTTP Range 헤더(bytes=a-b)를 {start,end}로 해석합니다. 헤더가 없으면 전체 구간, 잘못됐으면 null(호출자가 416 등으로 응답). 아이패드 사파리가 Range 없이는 오디오를 재생하지 않기 때문에 필요합니다.
export function audioRange(header,size){
  // 헤더가 없으면 파일 전체(0번째 바이트부터 마지막 size-1번째까지)입니다. 바이트 번호는 0부터 세므로 끝은 size-1입니다.
  if(!header)return {start:0,end:size-1};
  // 정규식: 'bytes=' 뒤에 숫자(없어도 됨) - 숫자(없어도 됨). m[1]=시작, m[2]=끝. 예) bytes=0-99 / bytes=100- / bytes=-500
  const m=/^bytes=(\d*)-(\d*)$/.exec(header);
  // 형식이 틀렸거나 양쪽 숫자가 모두 비었으면('bytes=-') 해석 불가입니다.
  if(!m||!m[1]&&!m[2])return null;
  // 시작이 있으면 그 값, 없으면 'bytes=-500' 꼴(끝에서 500바이트)이므로 size-500부터입니다(음수가 되지 않게 0으로 막음).
  const start=m[1]?Number(m[1]):Math.max(0,size-Number(m[2]));
  // 시작과 끝이 모두 있으면 끝은 파일 크기를 넘지 않게 자르고, 아니면 파일 끝까지입니다.
  const end=m[1]&&m[2]?Math.min(Number(m[2]),size-1):size-1;
  // 안전한 정수이고, 시작<=끝이며, 시작이 파일 안에 있을 때만 유효합니다(범위를 벗어나면 null).
  return Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start<=end&&start<size?{start,end}:null;
}
// status가 붙은 Error를 던지는 헬퍼.
const fail=(message,status=400)=>{throw Object.assign(Error(message),{status});};
// 파일 앞부분 시그니처로 webm/ogg/mp4(m4a)/wav/mp3를 판별합니다. 알 수 없으면 null이라 업로드를 거절합니다(위장 파일 방지).
export function audioType(b){
  // 시그니처(매직 넘버)는 파일 맨 앞에 있는 고정된 바이트 표식입니다. 12바이트 미만이면 비교할 수 없으므로 거절합니다.
  if(b.length<12)return null;
  // WebM(Matroska/EBML 컨테이너)은 1A 45 DF A3으로 시작합니다.
  if(b.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3])))return 'audio/webm';
  // Ogg는 글자 'OggS'로 시작합니다.
  if(b.subarray(0,4).toString()==='OggS')return 'audio/ogg';
  // MP4/M4A는 4~8번째 바이트에 'ftyp'(파일 종류 박스)가 있습니다.
  if(b.subarray(4,8).toString()==='ftyp')return 'audio/mp4';
  // WAV는 'RIFF'로 시작하고 8~12번째가 'WAVE'이며, 헤더가 최소 44바이트라 그보다 짧으면 제외합니다.
  if(b.length>=44&&b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WAVE')return 'audio/wav';
  // MP3: 'ID3' 태그로 시작하거나, 태그 없이 프레임 동기 비트(첫 바이트 0xFF, 둘째 바이트 상위 3비트 111 → &224===224)로 시작합니다.
  if(b.subarray(0,3).toString()==='ID3'||b[0]===255&&(b[1]&224)===224)return 'audio/mpeg';
  return null;
}
// db: SQLite 연결, dir: 음성 파일 저장 폴더. voice_links(방별 접수 링크)와 voice_cards(받은 메시지) 테이블을 사용하며, UNIQUE(room,request_id)로 같은 요청의 재전송을 한 번만 저장합니다.
export class VoiceInbox {
  constructor(db,dir){
    this.db=db;this.dir=dir;mkdirSync(dir,{recursive:true});this.attempts=new Map();
    db.exec(`CREATE TABLE IF NOT EXISTS voice_links(room TEXT PRIMARY KEY,token TEXT UNIQUE NOT NULL,enabled INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS voice_cards(id TEXT PRIMARY KEY,room TEXT NOT NULL,nickname TEXT NOT NULL,title TEXT NOT NULL,mime TEXT NOT NULL,bytes INTEGER NOT NULL,created INTEGER NOT NULL,is_read INTEGER NOT NULL DEFAULT 0,request_id TEXT NOT NULL,UNIQUE(room,request_id));`);
  }
  // 방의 접수 링크 토큰과 켜짐 여부.
  link(room){const row=this.db.prepare('SELECT token,enabled FROM voice_links WHERE room=?').get(room);return {token:row?.token||null,enabled:!!row?.enabled};}
  // 공개 접수 주소를 만듭니다. 접수가 꺼져 있으면 null.
  url(room,origin){const link=this.link(room);return link.enabled?`${origin}/v/${voiceSlug(link.token)}`:null;}
  // enable/disable/rotate. rotate는 새 토큰으로 바꿔 이미 퍼진 옛 링크를 즉시 무효화합니다.
  setLink(room,action){
    if(!['enable','disable','rotate'].includes(action))fail('접수 링크 동작을 확인하세요.');
    // 토큰은 rotate이거나 기존 토큰이 없을 때만 새로 만들고(32바이트 난수 → hex 64자), 그 외에는 기존 값을 유지합니다.
    // UPSERT(INSERT ... ON CONFLICT DO UPDATE): 방 행이 없으면 추가, 있으면 토큰과 켜짐 값만 갱신합니다. enabled는 disable이면 0, 나머지는 1입니다.
    const old=this.link(room),token=action==='rotate'||!old.token?randomBytes(32).toString('hex'):old.token;
    this.db.prepare('INSERT INTO voice_links VALUES(?,?,?) ON CONFLICT(room) DO UPDATE SET token=excluded.token,enabled=excluded.enabled').run(room,token,action==='disable'?0:1);return this.link(room);
  }
  // 공개 링크 값을 방 ID로 바꿉니다. 켜져 있는 링크만 유효하며, 실패는 404.
  resolve(value){const token=voiceToken(value);if(!token)fail('접수 링크가 유효하지 않습니다.',404);const row=this.db.prepare('SELECT room FROM voice_links WHERE token=? AND enabled=1').get(token);if(!row)fail('접수가 중지되었거나 변경된 링크입니다.',404);return row.room;}
  // 수신함 목록(최신순). 파일 내용은 포함하지 않습니다.
  list(room){return this.db.prepare('SELECT id,nickname,title,mime,bytes,created,is_read FROM voice_cards WHERE room=? ORDER BY created DESC').all(room);}
  // 메시지 한 건의 정보와 파일 내용을 읽습니다. id를 UUID 형식으로 먼저 검사하고 방까지 일치해야 해서 다른 방의 파일이나 경로 조작은 막힙니다.
  file(room,id){if(!/^[a-f0-9-]{36}$/.test(id))fail('음성 메시지를 찾을 수 없습니다.',404);const row=this.db.prepare('SELECT * FROM voice_cards WHERE room=? AND id=?').get(room,id);if(!row)fail('음성 메시지를 찾을 수 없습니다.',404);return {row,data:readFileSync(join(this.dir,id))};}
  // delete(파일+기록 삭제)/read/unread 처리.
  action(room,id,action){
    const row=this.db.prepare('SELECT id FROM voice_cards WHERE room=? AND id=?').get(room,id);if(!row)fail('음성 메시지를 찾을 수 없습니다.',404);
    if(action==='delete'){try{unlinkSync(join(this.dir,row.id));}catch(e){if(e.code!=='ENOENT')throw e;}this.db.prepare('DELETE FROM voice_cards WHERE room=? AND id=?').run(room,id);}
    else if(['read','unread'].includes(action))this.db.prepare('UPDATE voice_cards SET is_read=? WHERE room=? AND id=?').run(action==='read'?1:0,room,id);
    else fail('메시지 처리 동작을 확인하세요.');
  }
  // 공개 접수 업로드 처리. 순서: 링크 확인 -> 헤더 검사(닉네임·제목·요청ID) -> 중복 요청이면 기존 결과 반환 -> 크기 사전 검사 -> 속도 제한 -> 본문 수신(크기 누적 검사) -> 파일 종류 판별 -> 링크 재확인(업로드 중 교체 대비) -> 수신함 한도 확인 -> 저장. DB 기록이 실패하면 방금 쓴 파일을 지워 고아 파일이 남지 않게 합니다.
  async upload(req,token){
    // 닉네임·제목·요청 ID는 본문이 아니라 헤더로 받습니다(본문은 음성 파일 자체). 한글 등이 헤더에 들어가도록 URL 인코딩된 값을 decodeURIComponent로 풉니다.
    // 요청 ID는 브라우저가 한 번의 전송마다 만든 고유 값이라, 네트워크 재시도로 같은 요청이 두 번 와도 중복 저장을 막는 데 씁니다.
    const room=this.resolve(token),name=decodeURIComponent(req.headers['x-voice-name']||'').trim(),title=decodeURIComponent(req.headers['x-voice-title']||'').trim()||'음성 메시지',requestId=req.headers['x-voice-request'];
    // 닉네임 1~40자, 제목 80자 이하, 요청 ID는 영문·숫자·_·- 16~64자여야 합니다(\w = 영문·숫자·_).
    if(!name||name.length>40||title.length>80||typeof requestId!=='string'||!/^[\w-]{16,64}$/.test(requestId))fail('닉네임·제목을 확인하고 다시 시도하세요.');
    // 이미 처리한 요청이면 새로 저장하지 않고 기존 id를 돌려줍니다. req.resume()은 읽지 않은 본문을 흘려보내 연결이 멈추지 않게 합니다.
    const previous=this.db.prepare('SELECT id FROM voice_cards WHERE room=? AND request_id=?').get(room,requestId);if(previous){req.resume();return {id:previous.id,duplicate:true};}
    // 헤더의 content-length(전송 예정 크기)가 8MB를 넘으면 본문을 받기 전에 413(요청이 너무 큼)으로 거절합니다. 헤더는 거짓일 수 있어 아래에서 실제 수신량도 다시 셉니다.
    if(Number(req.headers['content-length'])>MAX_VOICE_BYTES){req.resume();fail('음성 파일은 8MB 이하여야 합니다.',413);}
    // 속도 제한(rate limit): 방+접속 IP 조합별로 첫 시도 시각부터 10분(600000ms) 안에 최대 5번까지만 허용합니다. 도배·용량 공격을 막기 위함입니다.
    const now=Date.now(),key=room+':'+(req.clientIp||req.socket.remoteAddress);
    // 10분이 지난 기록은 지나가며 지워 Map이 계속 커지지 않게 합니다.
    for(const [k,v]of this.attempts)if(now-v.time>=600000)this.attempts.delete(k);
    const rate=this.attempts.get(key)||{time:now,count:0};if(rate.count>=5)fail('이 접속에서는 10분에 최대 5개까지 보낼 수 있습니다.',429);rate.count++;this.attempts.set(key,rate);
    // 본문을 조각(chunk) 단위로 받으며 누적 크기를 셉니다. 8MB를 넘는 순간 즉시 중단해 메모리를 지킵니다.
    const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>MAX_VOICE_BYTES)fail('음성 파일은 8MB 이하여야 합니다.',413);chunks.push(chunk);}
    const data=Buffer.concat(chunks),mime=audioType(data);if(!mime)fail('지원하는 음성 파일(MP3·WAV·M4A·WebM·Ogg)을 선택하세요.');
    // Revalidate after upload: the DJ may have disabled/rotated the link in flight.
    if(this.resolve(token)!==room)fail('접수 링크가 변경되었습니다.',409);
    // 수신함 한도(quota): 방당 100개 또는 합계 100MB를 넘으면 거절합니다. COALESCE는 합계가 NULL(메시지 없음)일 때 0으로 바꿉니다.
    const quota=this.db.prepare('SELECT COUNT(*) count,COALESCE(SUM(bytes),0) bytes FROM voice_cards WHERE room=?').get(room);
    if(quota.count>=100||quota.bytes+size>100*1024*1024)fail('DJ의 수신함이 가득 찼습니다. 잠시 후 다시 시도해 주세요.',409);
    const duplicate=this.db.prepare('SELECT id FROM voice_cards WHERE room=? AND request_id=?').get(room,requestId);if(duplicate)return {id:duplicate.id,duplicate:true};
    // 업로드 도중 같은 요청이 먼저 저장됐을 수 있어 한 번 더 확인합니다. 그 다음 서버가 만든 UUID를 파일명으로 저장합니다(flag 'wx': 같은 이름이 있으면 실패, mode 0o600: 소유자만 읽기·쓰기).
    const id=randomUUID();writeFileSync(join(this.dir,id),data,{flag:'wx',mode:0o600});
    try{this.db.prepare('INSERT INTO voice_cards(id,room,nickname,title,mime,bytes,created,request_id) VALUES(?,?,?,?,?,?,?,?)').run(id,room,name,title,mime,size,now,requestId);}
    // DB 저장이 실패하면 방금 쓴 파일을 지우고 오류를 다시 던집니다(기록 없는 고아 파일 방지).
    catch(error){unlinkSync(join(this.dir,id));throw error;}
    return {id,duplicate:false};
  }
}
