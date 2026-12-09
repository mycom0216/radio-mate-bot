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
const HEADER=Buffer.from('RMBACKUP1');
// hex 문자열 키를 32바이트 Buffer로 바꿉니다. 형식이 틀리면 즉시 오류.
function keyBytes(key){if(!/^[a-f0-9]{64}$/i.test(key||''))throw Error('TOKEN_KEY(64자리 hex)가 필요합니다.');return Buffer.from(key,'hex');}
// server.lock에 적힌 PID의 프로세스가 아직 살아 있으면 백업을 막습니다. process.kill(pid,0)은 신호를 보내지 않고 생존 여부만 확인합니다(ESRCH=없음). allowOwnServer는 서버가 자기 자신을 백업할 때 예외 허용.
function assertOffline(dir,allowOwnServer){
  const lock=join(dir,'server.lock');if(!existsSync(lock))return;
  const pid=Number(readFileSync(lock,'utf8'));if(allowOwnServer&&pid===process.pid)return;if(!Number.isSafeInteger(pid)||pid<1)throw Error('server.lock을 확인하세요.');
  try{process.kill(pid,0);}catch(e){if(e.code==='ESRCH')return;throw e;}
  throw Error('서버를 종료한 뒤 전체 백업을 실행하세요.');
}
// DB는 VACUUM INTO로 일관된 복사본을 만든 뒤 읽습니다(쓰기 중인 파일을 그냥 복사하는 것보다 안전). 파일 권한은 0o600, flag wx로 기존 파일 덮어쓰기를 막습니다. 반환값은 담은 파일 수.
export function fullBackup(dataDir,output,key,{allowOwnServer=false}={}){
  const secret=keyBytes(key),dir=resolve(dataDir);assertOffline(dir,allowOwnServer);
  const tmp=join(dirname(resolve(output)),`.backup-${randomUUID()}.sqlite`);
  const db=new DatabaseSync(join(dir,'studio.sqlite'),{readOnly:true});
  try{
    db.exec(`VACUUM INTO '${tmp.replaceAll("'","''")}'`);
    const files=[{name:'studio.sqlite',data:readFileSync(tmp).toString('base64')}];
    for(const row of db.prepare('SELECT id FROM voice_cards').all()){
      if(!/^[a-f0-9-]{36}$/.test(row.id))throw Error('잘못된 음성 파일 ID입니다.');
      let bytes;try{bytes=readFileSync(join(dir,'voice',row.id));}catch(e){if(e.code==='ENOENT')continue;throw e;} // 파일이 이미 지워진 음성 카드 때문에 전체 백업이 영구 실패하지 않도록 건너뜁니다.
      files.push({name:`voice/${row.id}`,data:bytes.toString('base64')});
    }
    const raw=Buffer.from(JSON.stringify({version:1,created:Date.now(),files}));if(raw.length>512*1024*1024)throw Error('현재 백업 형식의 최대 크기(압축 전 512MB)를 초과했습니다.');const packed=gzipSync(raw);
    const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',secret,iv);
    const encrypted=Buffer.concat([cipher.update(packed),cipher.final()]);
    writeFileSync(output,Buffer.concat([HEADER,iv,cipher.getAuthTag(),encrypted]),{mode:0o600,flag:'wx'});
    return {files:files.length};
  }finally{db.close();rmSync(tmp,{force:true});}
}
// 복호화(GCM 인증 태그로 변조도 검출) -> 목록 검증 -> 임시 폴더에 풀기 -> DB 무결성·음성 파일 일치 검사 -> 통과 시에만 target으로 rename. 하나라도 어긋나면 예외를 던지고 임시 폴더는 지웁니다.
export function restoreBackup(archive,target,key){
  const secret=keyBytes(key),dest=resolve(target);if(existsSync(dest))throw Error('복원 대상은 존재하지 않는 새 폴더여야 합니다.');
  const bytes=readFileSync(archive);if(bytes.length<37||!bytes.subarray(0,9).equals(HEADER))throw Error('백업 형식이 올바르지 않습니다.');
  const cipher=createDecipheriv('aes-256-gcm',secret,bytes.subarray(9,21));cipher.setAuthTag(bytes.subarray(21,37));
  const manifest=JSON.parse(gunzipSync(Buffer.concat([cipher.update(bytes.subarray(37)),cipher.final()]),{maxOutputLength:512*1024*1024}));
  if(manifest.version!==1||!Array.isArray(manifest.files)||!manifest.files.length)throw Error('백업 목록이 잘못되었습니다.');
  const names=new Set();for(const f of manifest.files){
    if(typeof f.name!=='string'||!(f.name==='studio.sqlite'||/^voice\/[a-f0-9-]{36}$/.test(f.name))||names.has(f.name)||typeof f.data!=='string'||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(f.data))throw Error('안전하지 않은 백업 항목입니다.');
    names.add(f.name);
  }
  if(!names.has('studio.sqlite'))throw Error('DB가 없는 백업입니다.');
  const stage=join(dirname(dest),`.restore-${randomUUID()}`);mkdirSync(stage,{recursive:true});
  try{
    mkdirSync(join(stage,'voice'));
    for(const f of manifest.files)writeFileSync(join(stage,f.name),Buffer.from(f.data,'base64'),{mode:0o600,flag:'wx'});
    const db=new DatabaseSync(join(stage,'studio.sqlite'),{readOnly:true});
    try{
      if(db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('DB 무결성 검사에 실패했습니다.');
      db.prepare('SELECT id FROM rooms').all();
      const rows=db.prepare('SELECT id,bytes FROM voice_cards').all();
      if(rows.length!==names.size-1)throw Error('음성 파일 목록이 일치하지 않습니다.');
      for(const r of rows)if(!/^[a-f0-9-]{36}$/.test(r.id)||!names.has(`voice/${r.id}`)||readFileSync(join(stage,'voice',r.id)).length!==r.bytes)throw Error('음성 파일이 누락되거나 손상되었습니다.');
    }finally{db.close();}
    renameSync(stage,dest);return {files:names.size};
  }finally{if(existsSync(stage))rmSync(stage,{recursive:true,force:true});}
}
// 이 파일을 직접 실행했을 때(import가 아닐 때)만 명령줄 모드로 동작합니다.
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    const [action,source,target]=process.argv.slice(2);if(!source||!target)throw Error('사용법: node --env-file=.env backup.mjs backup DATA_DIR output.rmbak | restore input.rmbak NEW_DATA_DIR');
    const result=action==='backup'?fullBackup(source,target,process.env.TOKEN_KEY):action==='restore'?restoreBackup(source,target,process.env.TOKEN_KEY):null;
    if(!result)throw Error('backup 또는 restore를 선택하세요.');console.log(JSON.stringify(result));
  }catch(e){console.error(e.message);process.exitCode=1;}
}
