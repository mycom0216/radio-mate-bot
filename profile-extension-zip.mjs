// [profile-extension-zip.mjs] 프로필 연결용 브라우저 확장(extensions/profile-bridge)을 ZIP 한 파일로 묶어 내려받게 해 주는 함수.
// 주요 export: profileExtensionZip(root) -> ZIP Buffer.
// 연결: server.mjs의 확장 다운로드 라우트가 호출합니다. 같은 방식의 capture-extension-zip.mjs, 범용 zip-store.mjs와 형식이 같습니다.
// 주의: 포함할 파일은 아래 files 목록에 직접 적습니다. 확장에 새 파일을 추가하면 이 목록에도 넣어야 ZIP에 들어갑니다.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
// ZIP에 넣을 확장 파일 목록(extensions/profile-bridge/ 아래).
const files=['manifest.json','worker.mjs','spoon-profile.mjs','popup.html','popup.mjs','README.md'];
// ZIP 항목 검증용 CRC-32를 비트 단위로 계산합니다(0xedb88320은 표준 다항식). 파일이 몇 개 안 되어 표 없이 단순하게 구현.
function crc32(data){let value=0xffffffff;for(const byte of data){value^=byte;for(let bit=0;bit<8;bit++)value=(value>>>1)^((value&1)?0xedb88320:0);}return (value^0xffffffff)>>>0;}
// 무압축(저장 방식) ZIP을 직접 만듭니다. 로컬 헤더(0x04034b50)+중앙 디렉터리(0x02014b50)+끝 레코드(0x06054b50)를 이어 붙입니다. 플래그 0x0800은 파일 이름이 UTF-8임을 뜻합니다.
export function profileExtensionZip(root){
  const entries=[],directory=[];let offset=0;
  for(const file of files){
    const name=Buffer.from(file),data=readFileSync(join(root,'extensions','profile-bridge',file)),crc=crc32(data),local=Buffer.alloc(30),central=Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(20,4);local.writeUInt16LE(0x0800,6);local.writeUInt16LE(0x21,12);local.writeUInt32LE(crc,14);local.writeUInt32LE(data.length,18);local.writeUInt32LE(data.length,22);local.writeUInt16LE(name.length,26);
    central.writeUInt32LE(0x02014b50,0);central.writeUInt16LE(20,4);central.writeUInt16LE(20,6);central.writeUInt16LE(0x0800,8);central.writeUInt16LE(0x21,14);central.writeUInt32LE(crc,16);central.writeUInt32LE(data.length,20);central.writeUInt32LE(data.length,24);central.writeUInt16LE(name.length,28);central.writeUInt32LE(offset,42);
    entries.push(local,name,data);directory.push(central,name);offset+=local.length+name.length+data.length;
  }
  const central=Buffer.concat(directory),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(files.length,8);end.writeUInt16LE(files.length,10);end.writeUInt32LE(central.length,12);end.writeUInt32LE(offset,16);return Buffer.concat([...entries,central,end]);
}
