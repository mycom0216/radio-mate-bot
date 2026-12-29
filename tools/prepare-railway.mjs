// 운영 DB와 파일은 Git이나 컨테이너 이미지로 전송하지 않는다.
// --preview는 서버 실행 중에도 사용할 수 있지만 실제 가동용으로 승격될 수 없다.
import {backup,DatabaseSync} from 'node:sqlite';
import {constants,copyFileSync,existsSync,mkdirSync,readFileSync,realpathSync,writeFileSync} from 'node:fs';
import {join,resolve,relative,dirname,basename,isAbsolute} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {parseEnv} from 'node:util';
import {acquireServerLock} from '../server-lock.mjs';
import {fileDigest,identity,inspectBundle,walk} from '../railway-start.mjs';

const repository=fileURLToPath(new URL('../',import.meta.url));
const transient=/^(?:studio\.sqlite(?:-wal|-shm|-journal)?|server\.lock|server-lease\.sqlite(?:-wal|-shm|-journal)?)$/;
function inside(base,path){
  const tail=relative(base,path);
  return !isAbsolute(tail)&&tail!=='..'&&!tail.startsWith('../')&&!tail.startsWith('..\\');
}
function collect(root){
  const files=new Map();
  walk(root,(file,name,dir)=>{
    if(!dir&&!transient.test(name))files.set(name,file);
  });
  return files;
}

export async function makeBundle(env,destination,mode){
  if(!['--preview','--offline'].includes(mode)||!isAbsolute(env.DATA_DIR||'')||env.NODE_ENV!=='production')
    throw Error('invalid configuration');
  const fingerprint=identity(env);
  const root=realpathSync(env.DATA_DIR);
  const dest=join(realpathSync(dirname(resolve(destination))),basename(destination));
  if(!dest.endsWith('.rmmove')||inside(root,dest)||inside(repository,dest)||existsSync(dest))
    throw Error('use a new private directory outside the data and source trees');
  const offline=mode==='--offline';
  const release=offline?acquireServerLock(root):()=>{};
  try{
    const source=join(root,'studio.sqlite');
    const before=collect(root);
    mkdirSync(dest,{mode:0o700});
    const data=join(dest,'data');
    mkdirSync(data,{mode:0o700});
    const files=Object.create(null);
    const snapshot=join(data,'studio.sqlite');
    const db=new DatabaseSync(source,{readOnly:true});
    try{await backup(db,snapshot)}finally{db.close()}
    // 하나의 DB 파일로 옮긴다. WAL은 실제 서버가 시작할 때 다시 활성화한다.
    const copy=new DatabaseSync(snapshot);
    try{copy.exec('PRAGMA journal_mode=DELETE')}finally{copy.close()}
    files['studio.sqlite']=await fileDigest(snapshot);
    for(const [name,file] of before){
      const to=join(data,name);
      mkdirSync(dirname(to),{recursive:true,mode:0o700});
      copyFileSync(file,to,constants.COPYFILE_EXCL);
      files[name]=await fileDigest(to);
    }
    const after=collect(root);
    if(after.size!==before.size)throw Error('file list changed');
    for(const [name,path] of after){
      if(files[name]!==await fileDigest(path))throw Error('file changed');
    }
    const manifest=join(dest,'manifest.json');
    writeFileSync(manifest,JSON.stringify({version:1,offline,created:new Date().toISOString(),
      identity:fingerprint,files}),{flag:'wx',mode:0o600});
    const digest=await fileDigest(manifest);
    const tables=await inspectBundle(dest,{...env,RADIOMATE_MANIFEST_SHA256:digest},true);
    return {offline,tables,files:Object.keys(files).length,manifestSha256:digest};
  }finally{release()}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [mode,config,destination]=process.argv.slice(2);
  if(!config||!destination)throw Error('node tools/prepare-railway.mjs --preview|--offline CONFIG OUT.rmmove');
  try{
    const env=parseEnv(readFileSync(config,'utf8'));
    console.log(JSON.stringify(await makeBundle(env,destination,mode)));
  }catch{
    console.error('이전본 생성 중단. 원본 설정, 실행 잠금, 경로와 파일 변경 여부를 확인하세요. 실패한 폴더는 사용하지 마세요.');
    process.exitCode=1;
  }
}
