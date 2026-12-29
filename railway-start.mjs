// Railway 전용 진입점. 일반 PC, 안드로이드와 Docker의 기존 시작 방식은 유지한다.
import {createHash, createHmac} from 'node:crypto';
import {createServer} from 'node:http';
import {createReadStream, existsSync, lstatSync, readFileSync, readdirSync, renameSync, chownSync} from 'node:fs';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {pathToFileURL} from 'node:url';
import {publicOrigin} from './http-utils.mjs';
import {unseal} from './spoon.mjs';

const fail=reason=>{throw new Error(reason)};
const sha=value=>createHash('sha256').update(value).digest('hex');
const digestPattern=/^[a-f0-9]{64}$/;

// 계정 정보는 이전 목록에 기록하지 않고, 기존 주소와 앱 인증 정보가 같은지만 비교한다.
export function identity(env) {
  if(!/^[a-f0-9]{64}$/i.test(env.TOKEN_KEY||'')||!env.SPOON_CLIENT_ID||!env.SPOON_CLIENT_SECRET)
    fail('missing Spoon credentials');
  const url=publicOrigin(env.PUBLIC_URL,{production:true});
  return createHmac('sha256',Buffer.from(env.TOKEN_KEY,'hex'))
    .update(JSON.stringify([url,env.SPOON_CLIENT_ID,env.SPOON_CLIENT_SECRET,env.SPOON_REGION||'kr'])).digest('hex');
}

export async function fileDigest(file) {
  const hash=createHash('sha256');
  for await(const bytes of createReadStream(file))hash.update(bytes);
  return hash.digest('hex');
}

// 링크, 장치 파일, 상위 경로를 허용하지 않는다. 디스크에서 직접 열거한 경로만 사용한다.
export function walk(root,visit,prefix='') {
  const base=prefix?join(root,prefix):root;
  if(!lstatSync(base).isDirectory())fail('expected directory');
  visit(base,prefix,true);
  for(const e of readdirSync(base,{withFileTypes:true})){
    if(e.name.includes('\\'))fail('invalid filename');
    const path=prefix?prefix+'/'+e.name:e.name;
    if(e.isDirectory())walk(root,visit,path);
    else if(e.isFile()&&lstatSync(join(root,path)).nlink===1)visit(join(root,path),path,false);
    else fail('unexpected link or special file');
  }
}

export function verifyDatabase(data,env) {
  const path=join(data,'studio.sqlite');
  if(!lstatSync(path).isFile())fail('studio.sqlite missing');
  const db=new DatabaseSync(path,{readOnly:true});
  try{
    const tables=new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r=>r.name));
    if(!['rooms','events','tokens','audit','backups','studio_sessions'].every(t=>tables.has(t)))
      fail('incomplete schema');
    if(db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok'||db.prepare('PRAGMA foreign_key_check').get())
      fail('database consistency');
    for(const table of ['tokens','studio_sessions','bot_apps'])if(tables.has(table)){
      for(const row of db.prepare('SELECT data FROM '+table).iterate()){
        if(!unseal(row.data,env.TOKEN_KEY))fail('key mismatch');
      }
    }
    return tables.size;
  }finally{db.close()}
}

export async function inspectBundle(root,env,initial) {
  const path=join(root,'manifest.json');
  if(!lstatSync(root).isDirectory()||!lstatSync(path).isFile())fail('missing manifest');
  const bytes=readFileSync(path);
  if(!digestPattern.test(env.RADIOMATE_MANIFEST_SHA256||'')||sha(bytes)!==env.RADIOMATE_MANIFEST_SHA256)
    fail('wrong import');
  const manifest=JSON.parse(bytes);
  const data=join(root,'data');
  if(manifest.version!==1||manifest.identity!==identity(env)||!manifest.files?.['studio.sqlite']||
      !lstatSync(data).isDirectory())fail('identity or data mismatch');
  // 최초 전환만 전체 해시를 비교한다. 가동 후에는 새 데이터가 생기므로 최초 사본을 덮어쓰지 않는다.
  if(initial){
    const entries=[];
    walk(data,(file,name,dir)=>{if(!dir)entries.push([file,name])});
    if(entries.length!==Object.keys(manifest.files).length)fail('file count mismatch');
    for(const [file,name] of entries){
      if(!Object.hasOwn(manifest.files,name)||await fileDigest(file)!==manifest.files[name])fail('file mismatch');
    }
  }
  return verifyDatabase(data,env);
}

export async function prepare(volume,env) {
  if(!['check','live'].includes(env.RADIOMATE_MODE)||!digestPattern.test(env.RADIOMATE_PROXY_KEY||'')||
     env.NODE_ENV!=='production'||!['0','false'].includes(env.PUBLIC_DEMO)||!lstatSync(volume).isDirectory())
    fail('invalid deployment configuration');
  const incoming=join(volume,'incoming'), live=join(volume,'live');
  const fresh=!existsSync(live);
  if(!fresh&&existsSync(incoming))fail('cannot overwrite live directory');
  const root=fresh?incoming:live;
  if(!lstatSync(root).isDirectory())fail('missing import directory');
  const count=await inspectBundle(root,env,fresh);
  if(env.RADIOMATE_MODE==='check')return {count};
  if(fresh){
    const manifest=JSON.parse(readFileSync(join(root,'manifest.json'),'utf8'));
    if(manifest.offline!==true)fail('preview cannot go live');
    renameSync(incoming,live);
  }
  return {count,data:join(live,'data')};
}

async function main(){
  const env=process.env,volume='/app/data';
  if(env.RAILWAY_VOLUME_MOUNT_PATH!==volume||!env.RAILWAY_VOLUME_NAME||
     !readFileSync('/proc/self/mountinfo','utf8').split('\n').some(line=>line.split(' ')[4]===volume))
    fail('persistent volume unavailable');
  // Railway의 root 소유 볼륨에서는 전용 데이터 폴더만 Node 사용자에게 넘기고 권한을 내린다.
  if(process.getuid()===0){
    for(const name of ['incoming','live']){
      const root=join(volume,name);
      if(existsSync(root))walk(root,path=>chownSync(path,1000,1000));
    }
    chownSync(volume,1000,1000);
    process.setgroups([]);process.setgid(1000);process.setuid(1000);
  }
  process.umask(0o077);
  const {data,count}=await prepare(volume,env);
  console.log('RadioMate verified tables:',count);
  if(!data){
    // 점검용 컨테이너는 Spoon 접속, 정리 작업, 사용자 요청 처리를 시작하지 않는다.
    createServer((req,res)=>{
      const ok=req.method==='GET'&&req.url==='/health';
      res.writeHead(ok?200:503,{'Content-Type':'application/json','Cache-Control':'no-store'});
      res.end(JSON.stringify({ok,ready:false,mode:'check'}));
    }).listen(Number(env.PORT||4310),'0.0.0.0');
    return;
  }
  env.DATA_DIR=data;
  env.HOST='0.0.0.0';
  await import('./server.mjs');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  main().catch(()=>{
    console.error('RadioMate startup halted. Check volume, manifest, credentials and deployment mode.');
    process.exit(1);
  });
}
