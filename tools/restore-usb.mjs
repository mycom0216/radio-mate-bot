// Node.js 24+. 이 파일은 USB에 복사해 독립 실행할 수 있다. 외부 네트워크를 사용하지 않는다.
import {createCipheriv,createDecipheriv,hkdfSync,randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const format=Buffer.from('RMUSB01\n');
const saltSize=32,ivSize=12,tagSize=16,headerSize=format.length+saltSize+ivSize;
function fromHex(value){
  if(!/^[0-9a-f]{64}$/i.test(value))throw Error('32-byte key required');
  return Buffer.from(value,'hex');
}
function derive(tokenKey,salt){
  return Buffer.from(hkdfSync('sha256',fromHex(tokenKey),salt,'radiomate/usb/recovery/v1',32));
}

// 백업마다 별도 salt와 IV를 생성한다. 별도 보관할 키는 이 사본에만 쓰인다.
export function sealArchive(data,tokenKey){
  const salt=randomBytes(saltSize),iv=randomBytes(ivSize);
  const header=Buffer.concat([format,salt,iv]);
  const key=derive(tokenKey,salt);
  const cipher=createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(header);
  const body=Buffer.concat([cipher.update(data),cipher.final()]);
  return {archive:Buffer.concat([header,body,cipher.getAuthTag()]),recoveryKey:key.toString('hex')};
}

export function openArchive(buffer,secret,mode){
  if(!['--token','--key'].includes(mode)||buffer.length<=headerSize+tagSize||
      !buffer.subarray(0,format.length).equals(format))throw Error('incorrect input');
  const header=buffer.subarray(0,headerSize);
  const salt=header.subarray(format.length,format.length+saltSize);
  const key=mode==='--token'?derive(secret,salt):fromHex(secret);
  const decipher=createDecipheriv('aes-256-gcm',key,header.subarray(-ivSize));
  decipher.setAAD(header);
  decipher.setAuthTag(buffer.subarray(-tagSize));
  return Buffer.concat([decipher.update(buffer.subarray(headerSize,-tagSize)),decipher.final()]);
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [mode,src,dest,keyPath]=process.argv.slice(2);
  try{
    if(!dest||(mode==='--key'&&!keyPath)||(mode==='--token'&&keyPath))throw Error('arguments');
    // 키는 파일이나 표준 입력으로만 받는다. 인증이 끝난 후 새 파일만 생성한다.
    const secret=readFileSync(keyPath||0,'utf8').trim();
    const bytes=openArchive(readFileSync(src),secret,mode);
    writeFileSync(dest,bytes,{flag:'wx',mode:0o600});
    console.log('복호화와 무결성 확인을 마쳤습니다. 복원된 파일은 비공개로 보관하세요.');
  }catch{
    console.error('복원하지 못했습니다. 파일, 키 종류와 값을 확인하고 새 출력 경로를 사용하세요.');
    process.exitCode=1;
  }
}
