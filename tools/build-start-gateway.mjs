// 고정 주소에 필요한 공개 파일만 묶는다. 쿠키, DB, 사용자 파일, 환경 설정은 빌드 입력이 아니다.
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {parseRange} from '../http-utils.mjs';
import {builtInTracks} from '../public/music-library.mjs';

const types={
  html:'text/html; charset=utf-8',mjs:'text/javascript; charset=utf-8',
  css:'text/css; charset=utf-8',webp:'image/webp',mp3:'audio/mpeg'
};
const assets=[
  'invite.html','style.css','invite.css','dj-guide.css','invite.mjs','dj-guide.mjs',
  'connect-ui.mjs','invite-tools.mjs','request-json.mjs','radio-bloom-mini.webp',
  'portal.mjs','community-board.mjs','music-library.mjs','demo-dashboard.webp','demo-mobile.webp','demo-command.webp',
  // 신규 음원은 Worker 번들의 크기 증가를 피하기 위해 Railway 원본에서 범위 요청으로 제공한다.
  ...builtInTracks.filter(track=>!track.originOnly).map(track=>track.url.slice(1))
];

export function buildGateway({audioRevision=''}={}){
  if(audioRevision&&!/^[a-f0-9]{40}$/.test(audioRevision))throw Error('Invalid published audio commit SHA');
  const source=readFileSync(new URL('../deploy/gateway-worker.mjs',import.meta.url),'utf8');
  const slot='/* RADIOMATE_START_BUNDLE */null';
  if(source.split(slot).length!==2)throw Error('Missing or duplicate gateway asset slot');
  const files=assets.map(name=>{
    const bytes=readFileSync(new URL('../public/'+name,import.meta.url));
    const etag='"'+createHash('sha256').update(bytes).digest('hex')+'"';
    const type=types[name.split('.').pop()];
    if(!type||!bytes.length)throw Error('Empty or unknown public asset: '+name);
    return [name==='invite.html'?'/start':'/'+name,[type,bytes.toString('base64'),etag]];
  });
  // 운영 사이트의 음원은 Railway 배포와 독립적으로 검증된 공개 Git 커밋에 고정할 수 있다.
  const remoteAudio=audioRevision?builtInTracks.filter(track=>track.originOnly).map(track=>{
    if(!/^\/[A-Za-z0-9-]+\.mp3$/.test(track.url))throw Error('Invalid built-in track path');
    const bytes=readFileSync(new URL('../public'+track.url,import.meta.url));
    if(!bytes.length||bytes.length>1024*1024)throw Error('Unexpected audio asset size: '+track.url);
    const hash=createHash('sha256').update(bytes).digest('hex');
    return [track.url,{url:'https://raw.githubusercontent.com/mycom0216/radio-mate-bot/'+audioRevision+'/public'+track.url,size:bytes.length,hash}];
  }):[];
  // HTTP 범위 요청은 원본 서버와 같은 순수 함수로 처리한다.
  return source.replace(slot,()=>`{files:new Map(${JSON.stringify(files)}),remoteAudio:new Map(${JSON.stringify(remoteAudio)}),parseRange:${parseRange.toString()}}`);
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(!process.argv[2])throw Error('Provide the destination worker/index.js');
  writeFileSync(process.argv[2],buildGateway({audioRevision:process.env.RADIOMATE_AUDIO_REVISION||''}));
}
