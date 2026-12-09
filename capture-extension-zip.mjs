// [capture-extension-zip.mjs] 후원 화면 캡처 확장(extensions/donation-capture)을 ZIP 한 파일로 묶는 함수.
// 주요 export: captureExtensionZip(root) -> ZIP Buffer.
// 연결: server.mjs의 확장 다운로드 라우트가 호출합니다. profile-extension-zip.mjs와 거의 같은 구조입니다(폴더·파일 목록만 다름).
// 주의: 확장에 새 파일을 추가하면 아래 files 목록에도 넣어야 합니다.
import {readFileSync} from 'node:fs';import {join} from 'node:path';
// ZIP에 넣을 확장 파일 목록(extensions/donation-capture/ 아래).
const files=['manifest.json','worker.mjs','policy.mjs','offscreen.html','offscreen.mjs','popup.html','popup.mjs','popup.css','README.md'];
// ZIP 항목 검증용 CRC-32 계산(표준 다항식 0xedb88320).
function crc32(data){let crc=0xffffffff;for(const byte of data){crc^=byte;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return (crc^0xffffffff)>>>0;}
// A small, uncompressed ZIP keeps the extension download self-contained on fresh deployments.
export function captureExtensionZip(root){
 const entries=[],directory=[];let offset=0;
 for(const file of files){const name=Buffer.from(file),data=readFileSync(join(root,'extensions','donation-capture',file)),crc=crc32(data),local=Buffer.alloc(30),central=Buffer.alloc(46);
  local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(20,4);local.writeUInt16LE(0x0800,6);local.writeUInt16LE(0x21,12);local.writeUInt32LE(crc,14);local.writeUInt32LE(data.length,18);local.writeUInt32LE(data.length,22);local.writeUInt16LE(name.length,26);
  central.writeUInt32LE(0x02014b50,0);central.writeUInt16LE(20,4);central.writeUInt16LE(20,6);central.writeUInt16LE(0x0800,8);central.writeUInt16LE(0x21,14);central.writeUInt32LE(crc,16);central.writeUInt32LE(data.length,20);central.writeUInt32LE(data.length,24);central.writeUInt16LE(name.length,28);central.writeUInt32LE(offset,42);
  entries.push(local,name,data);directory.push(central,name);offset+=local.length+name.length+data.length;
 }
 const central=Buffer.concat(directory),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(files.length,8);end.writeUInt16LE(files.length,10);end.writeUInt32LE(central.length,12);end.writeUInt32LE(offset,16);return Buffer.concat([...entries,central,end]);
}
