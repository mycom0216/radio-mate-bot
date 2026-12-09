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
  if(/^[a-f0-9]{64}$/.test(value))return value;
  if(/^[A-Za-z0-9_-]{43}$/.test(value)){const token=Buffer.from(value,'base64url').toString('hex');if(voiceSlug(token)===value)return token;}
  return null;
}
// HTTP Range 헤더(bytes=a-b)를 {start,end}로 해석합니다. 헤더가 없으면 전체 구간, 잘못됐으면 null(호출자가 416 등으로 응답). 아이패드 사파리가 Range 없이는 오디오를 재생하지 않기 때문에 필요합니다.
export function audioRange(header,size){
  if(!header)return {start:0,end:size-1};
  const m=/^bytes=(\d*)-(\d*)$/.exec(header);
  if(!m||!m[1]&&!m[2])return null;
  const start=m[1]?Number(m[1]):Math.max(0,size-Number(m[2]));
  const end=m[1]&&m[2]?Math.min(Number(m[2]),size-1):size-1;
  return Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start<=end&&start<size?{start,end}:null;
}
// status가 붙은 Error를 던지는 헬퍼.
const fail=(message,status=400)=>{throw Object.assign(Error(message),{status});};
// 파일 앞부분 시그니처로 webm/ogg/mp4(m4a)/wav/mp3를 판별합니다. 알 수 없으면 null이라 업로드를 거절합니다(위장 파일 방지).
export function audioType(b){
  if(b.length<12)return null;
  if(b.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3])))return 'audio/webm';
  if(b.subarray(0,4).toString()==='OggS')return 'audio/ogg';
  if(b.subarray(4,8).toString()==='ftyp')return 'audio/mp4';
  if(b.length>=44&&b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WAVE')return 'audio/wav';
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
    const room=this.resolve(token),name=decodeURIComponent(req.headers['x-voice-name']||'').trim(),title=decodeURIComponent(req.headers['x-voice-title']||'').trim()||'음성 메시지',requestId=req.headers['x-voice-request'];
    if(!name||name.length>40||title.length>80||typeof requestId!=='string'||!/^[\w-]{16,64}$/.test(requestId))fail('닉네임·제목을 확인하고 다시 시도하세요.');
    const previous=this.db.prepare('SELECT id FROM voice_cards WHERE room=? AND request_id=?').get(room,requestId);if(previous){req.resume();return {id:previous.id,duplicate:true};}
    if(Number(req.headers['content-length'])>MAX_VOICE_BYTES){req.resume();fail('음성 파일은 8MB 이하여야 합니다.',413);}
    const now=Date.now(),key=room+':'+(req.clientIp||req.socket.remoteAddress);
    for(const [k,v]of this.attempts)if(now-v.time>=600000)this.attempts.delete(k);
    const rate=this.attempts.get(key)||{time:now,count:0};if(rate.count>=5)fail('이 접속에서는 10분에 최대 5개까지 보낼 수 있습니다.',429);rate.count++;this.attempts.set(key,rate);
    const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>MAX_VOICE_BYTES)fail('음성 파일은 8MB 이하여야 합니다.',413);chunks.push(chunk);}
    const data=Buffer.concat(chunks),mime=audioType(data);if(!mime)fail('지원하는 음성 파일(MP3·WAV·M4A·WebM·Ogg)을 선택하세요.');
    // Revalidate after upload: the DJ may have disabled/rotated the link in flight.
    if(this.resolve(token)!==room)fail('접수 링크가 변경되었습니다.',409);
    const quota=this.db.prepare('SELECT COUNT(*) count,COALESCE(SUM(bytes),0) bytes FROM voice_cards WHERE room=?').get(room);
    if(quota.count>=100||quota.bytes+size>100*1024*1024)fail('DJ의 수신함이 가득 찼습니다. 잠시 후 다시 시도해 주세요.',409);
    const duplicate=this.db.prepare('SELECT id FROM voice_cards WHERE room=? AND request_id=?').get(room,requestId);if(duplicate)return {id:duplicate.id,duplicate:true};
    const id=randomUUID();writeFileSync(join(this.dir,id),data,{flag:'wx',mode:0o600});
    try{this.db.prepare('INSERT INTO voice_cards(id,room,nickname,title,mime,bytes,created,request_id) VALUES(?,?,?,?,?,?,?,?)').run(id,room,name,title,mime,size,now,requestId);}
    catch(error){unlinkSync(join(this.dir,id));throw error;}
    return {id,duplicate:false};
  }
}
