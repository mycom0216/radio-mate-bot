// [backup.mjs] 전체 데이터 백업/복원 도구 (서버 안에서 호출하거나 명령줄로 실행).
// 주요 export: fullBackup(dataDir, output, key), restoreBackup(archive, target, key).
// 명령줄: node --env-file=.env backup.mjs backup DATA_DIR output.rmbak | restore input.rmbak NEW_DATA_DIR
// 형식: "RMBACKUP1" 헤더 + AES-256-GCM(IV 12바이트, 인증태그 16바이트) + gzip된 JSON(studio.sqlite와 voice/ 파일들을 base64로).
// 알아둘 점:
//  - 키는 TOKEN_KEY(64자리 hex)를 그대로 씁니다. 이 키를 잃으면 백업도 열 수 없고, 키 값은 코드·로그·주석에 남기지 않습니다.
//  - 서버가 켜져 있으면(server.lock의 PID가 살아 있으면) 일관성을 위해 백업을 거절합니다.
//  - 복원은 반드시 "없는 새 폴더"로만 하고, 임시 폴더에서 무결성 검사를 끝낸 뒤에 rename 합니다(중간 실패해도 기존 데이터 안전).
//  - 항목 이름을 엄격히 검사해 경로 탈출(../) 같은 악성 아카이브를 막습니다.
import {DatabaseSync} from 'node:sqlite';
import {createCipheriv,createDecipheriv,randomBytes,randomUUID} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import {mkdirSync,readFileSync,writeFileSync,existsSync,rmSync,renameSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
// 파일 맨 앞 식별자(매직 값). 형식이 바뀌면 숫자를 올립니다.
// HEADER 9바이트 뒤에 iv(12) + 인증태그(16) + 암호문 순으로 저장됩니다(그래서 복원 시 subarray(0,9)/(9,21)/(21,37)/(37..) 로 자릅니다).
const HEADER=Buffer.from('RMBACKUP1');
// hex 문자열 키를 32바이트 Buffer로 바꿉니다. 형식이 틀리면 즉시 오류.
// 키가 64자리 hex가 아니면 암호화를 시작하기 전에 바로 오류를 냅니다(키 값은 오류 메시지에도 넣지 않음).
function keyBytes(key){if(!/^[a-f0-9]{64}$/i.test(key||''))throw Error('TOKEN_KEY(64자리 hex)가 필요합니다.');return Buffer.from(key,'hex');}
// server.lock에 적힌 PID의 프로세스가 아직 살아 있으면 백업을 막습니다. process.kill(pid,0)은 신호를 보내지 않고 생존 여부만 확인합니다(ESRCH=없음). allowOwnServer는 서버가 자기 자신을 백업할 때 예외 허용.
function assertOffline(dir,allowOwnServer){
  // server.lock 이 없으면 서버가 안 켜져 있다고 보고 통과.
  const lock=join(dir,'server.lock');if(!existsSync(lock))return;
  // lock 파일 내용은 서버 PID. 자기 자신(allowOwnServer)이면 통과, PID 형식이 이상하면 안전을 위해 오류.
  const pid=Number(readFileSync(lock,'utf8'));if(allowOwnServer&&pid===process.pid)return;if(!Number.isSafeInteger(pid)||pid<1)throw Error('server.lock을 확인하세요.');
  // ESRCH(해당 PID 프로세스 없음)면 이전 서버가 비정상 종료하며 남긴 오래된 lock 이므로 통과. 그 외 오류(권한 등)는 그대로 던집니다.
  try{process.kill(pid,0);}catch(e){if(e.code==='ESRCH')return;throw e;}
  throw Error('서버를 종료한 뒤 전체 백업을 실행하세요.');
}
// DB는 VACUUM INTO로 일관된 복사본을 만든 뒤 읽습니다(쓰기 중인 파일을 그냥 복사하는 것보다 안전). 파일 권한은 0o600, flag wx로 기존 파일 덮어쓰기를 막습니다. 반환값은 담은 파일 수.
// 반환 {files: 아카이브에 담긴 파일 수}. 출력 파일이 이미 있으면 flag 'wx' 때문에 실패합니다(덮어쓰지 않음).
export function fullBackup(dataDir,output,key,{allowOwnServer=false}={}){
  // 1) 키 검증 + 서버 종료 확인. 2) tmp: 일관된 DB 복사본을 둘 임시 파일(출력 파일과 같은 폴더, 끝나면 finally에서 삭제).
  const secret=keyBytes(key),dir=resolve(dataDir);assertOffline(dir,allowOwnServer);
  // 임시 파일 이름에 UUID를 붙여 동시 실행/잔여 파일과 겹치지 않게 합니다.
  const tmp=join(dirname(resolve(output)),`.backup-${randomUUID()}.sqlite`);
  // 원본 DB는 읽기 전용으로 엽니다(백업이 원본을 바꾸지 않도록).
  const db=new DatabaseSync(join(dir,'studio.sqlite'),{readOnly:true});
  // 아래 try ... finally: 성공/실패와 관계없이 DB 연결을 닫고 임시 복사본을 지웁니다.
  try{
    // SQLite 전용 명령으로 일관된 스냅샷을 tmp 파일에 만듭니다. 경로의 작은따옴표는 두 번 써서(escape) SQL 문자열이 깨지지 않게 합니다.
    db.exec(`VACUUM INTO '${tmp.replaceAll("'","''")}'`);
    // files: 아카이브 항목 목록 {name, data(base64)}. 첫 항목은 DB, 이후는 음성 파일(voice/<id>)입니다.
    const files=[{name:'studio.sqlite',data:readFileSync(tmp).toString('base64')}];
    // DB의 음성 카드 목록 기준으로 voice 폴더의 파일을 담습니다. id는 UUID 형식만 허용해 경로 조작을 막습니다.
    for(const row of db.prepare('SELECT id FROM voice_cards').all()){
      if(!/^[a-f0-9-]{36}$/.test(row.id))throw Error('잘못된 음성 파일 ID입니다.');
      let bytes;try{bytes=readFileSync(join(dir,'voice',row.id));}catch(e){if(e.code==='ENOENT')continue;throw e;} // 파일이 이미 지워진 음성 카드 때문에 전체 백업이 영구 실패하지 않도록 건너뜁니다.
      files.push({name:`voice/${row.id}`,data:bytes.toString('base64')});
    }
    // 전체를 JSON(+base64)으로 묶고 압축 전 512MB를 넘으면 거절합니다(복원 때 gunzip maxOutputLength 와 같은 한도 - 두 값은 함께 바꿔야 함). 메모리에 전부 올리므로 데이터가 크면 메모리 사용량이 큽니다.
    const raw=Buffer.from(JSON.stringify({version:1,created:Date.now(),files}));if(raw.length>512*1024*1024)throw Error('현재 백업 형식의 최대 크기(압축 전 512MB)를 초과했습니다.');const packed=gzipSync(raw);
    // AES-256-GCM: 매번 새 무작위 IV(12바이트). 같은 키로 IV를 재사용하면 안 되므로 고정값으로 바꾸지 마세요.
    const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',secret,iv);
    const encrypted=Buffer.concat([cipher.update(packed),cipher.final()]);
    // 파일 구조: HEADER + iv + 인증태그 + 암호문. 권한 0o600(소유자만), wx(이미 있으면 실패).
    writeFileSync(output,Buffer.concat([HEADER,iv,cipher.getAuthTag(),encrypted]),{mode:0o600,flag:'wx'});
    return {files:files.length};
  }finally{db.close();rmSync(tmp,{force:true});}
}
// 복호화(GCM 인증 태그로 변조도 검출) -> 목록 검증 -> 임시 폴더에 풀기 -> DB 무결성·음성 파일 일치 검사 -> 통과 시에만 target으로 rename. 하나라도 어긋나면 예외를 던지고 임시 폴더는 지웁니다.
// 반환 {files: 복원한 파일 수}. 키가 틀리거나 파일이 변조되면 GCM 인증 실패(cipher.final)로 예외가 납니다.
export function restoreBackup(archive,target,key){
  // 대상 폴더가 이미 있으면 거절: 기존 데이터를 덮어쓰지 않기 위함.
  const secret=keyBytes(key),dest=resolve(target);if(existsSync(dest))throw Error('복원 대상은 존재하지 않는 새 폴더여야 합니다.');
  // 최소 길이 37 = 헤더 9 + IV 12 + 태그 16. 헤더가 다르면 이 도구의 백업이 아니므로 거절.
  const bytes=readFileSync(archive);if(bytes.length<37||!bytes.subarray(0,9).equals(HEADER))throw Error('백업 형식이 올바르지 않습니다.');
  // IV와 인증 태그를 파일에서 읽어 복호화 준비(태그 검증은 final() 호출 때 일어남).
  const cipher=createDecipheriv('aes-256-gcm',secret,bytes.subarray(9,21));cipher.setAuthTag(bytes.subarray(21,37));
  // 복호화 + gunzip. maxOutputLength 로 압축 폭탄(작은 파일이 거대하게 풀리는 공격)을 막습니다.
  const manifest=JSON.parse(gunzipSync(Buffer.concat([cipher.update(bytes.subarray(37)),cipher.final()]),{maxOutputLength:512*1024*1024}));
  // 형식 버전이 다르거나 목록이 비어 있으면 거절(미래 버전 백업은 이 코드로 복원 불가).
  if(manifest.version!==1||!Array.isArray(manifest.files)||!manifest.files.length)throw Error('백업 목록이 잘못되었습니다.');
  // 항목 이름·데이터 검증(경로 탈출 방지): 이름은 'studio.sqlite' 또는 'voice/<UUID>' 만 허용, 중복 금지, data는 올바른 base64 문자열이어야 합니다.
  const names=new Set();for(const f of manifest.files){
    if(typeof f.name!=='string'||!(f.name==='studio.sqlite'||/^voice\/[a-f0-9-]{36}$/.test(f.name))||names.has(f.name)||typeof f.data!=='string'||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(f.data))throw Error('안전하지 않은 백업 항목입니다.');
    names.add(f.name);
  }
  // DB가 없는 백업은 복원할 수 없습니다.
  if(!names.has('studio.sqlite'))throw Error('DB가 없는 백업입니다.');
  // stage: 같은 폴더 안의 임시 복원 폴더. 검증이 모두 끝난 뒤에만 dest 로 rename 하므로 중간에 실패해도 dest 는 생기지 않습니다.
  const stage=join(dirname(dest),`.restore-${randomUUID()}`);mkdirSync(stage,{recursive:true});
  // 아래 try ... finally: 성공(rename 완료)하면 stage 가 이미 없고, 실패하면 남은 stage 를 지웁니다.
  try{
    mkdirSync(join(stage,'voice'));
    // 항목을 임시 폴더에 기록(권한 0o600, 기존 파일 덮어쓰기 금지).
    for(const f of manifest.files)writeFileSync(join(stage,f.name),Buffer.from(f.data,'base64'),{mode:0o600,flag:'wx'});
    // 복원된 DB를 읽기 전용으로 열어 검사합니다.
    const db=new DatabaseSync(join(stage,'studio.sqlite'),{readOnly:true});
    // DB 검사 구간: 끝나면(성공/실패 모두) finally에서 DB 연결을 닫습니다.
    try{
      // SQLite 무결성 검사 + rooms 테이블 조회(스키마가 이 앱의 것인지 확인).
      if(db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('DB 무결성 검사에 실패했습니다.');
      db.prepare('SELECT id FROM rooms').all();
      // 음성 카드 행 수는 (아카이브 항목 수 - DB 1개)와 같아야 하고, 각 행의 파일이 존재하며 크기(bytes)가 일치해야 합니다.
      const rows=db.prepare('SELECT id,bytes FROM voice_cards').all();
      if(rows.length!==names.size-1)throw Error('음성 파일 목록이 일치하지 않습니다.');
      for(const r of rows)if(!/^[a-f0-9-]{36}$/.test(r.id)||!names.has(`voice/${r.id}`)||readFileSync(join(stage,'voice',r.id)).length!==r.bytes)throw Error('음성 파일이 누락되거나 손상되었습니다.');
    }finally{db.close();}
    // 검증 통과: 임시 폴더를 최종 위치로 이름 변경(같은 파일시스템 안이라 원자적).
    renameSync(stage,dest);return {files:names.size};
  }finally{if(existsSync(stage))rmSync(stage,{recursive:true,force:true});}
}
// 이 파일을 직접 실행했을 때(import가 아닐 때)만 명령줄 모드로 동작합니다.
// 이 파일을 직접 실행한 경우에만 아래 명령줄 모드가 동작합니다(다른 모듈이 import 할 때는 실행되지 않음).
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    // 인자: backup DATA_DIR output.rmbak / restore input.rmbak NEW_DATA_DIR. 키는 환경변수 TOKEN_KEY 에서만 읽습니다(--env-file=.env). 성공 시 JSON 한 줄, 실패 시 메시지를 stderr 에 쓰고 종료 코드 1.
    const [action,source,target]=process.argv.slice(2);if(!source||!target)throw Error('사용법: node --env-file=.env backup.mjs backup DATA_DIR output.rmbak | restore input.rmbak NEW_DATA_DIR');
    const result=action==='backup'?fullBackup(source,target,process.env.TOKEN_KEY):action==='restore'?restoreBackup(source,target,process.env.TOKEN_KEY):null;
    if(!result)throw Error('backup 또는 restore를 선택하세요.');console.log(JSON.stringify(result));
  }catch(e){console.error(e.message);process.exitCode=1;}
}
