// Audio is kept in this browser only; there is no upload or remote music download.
export const builtInTracks=[
  {id:'midnight',title:'자정의 주파수',artist:'AI 생성 음악 (보컬 없음)',kind:'AI 음악',url:'/midnight-signal.mp3',duration:30},
  {id:'evening',title:'저녁의 온도',artist:'AI 생성 음악 (보컬 없음)',kind:'AI 음악',url:'/evening-glow.mp3',duration:32.63},
  {id:'sunlit',title:'햇살 산책',artist:'AI 생성 음악 (보컬 없음)',kind:'AI 음악',url:'/sunlit-walk.mp3',duration:32.94},
  {id:'bach',title:'평균율 클라비어 1권 · 전주곡 C장조 (BWV 846) 첫 8마디',artist:'요한 제바스티안 바흐',kind:'클래식 · 디지털 연주',url:'/bach-prelude.mp3',duration:30.38},
  {id:'auld',title:'Auld Lang Syne (송년가)',artist:'스코틀랜드 전통 민요',kind:'민요 · 디지털 연주',url:'/auld-lang-syne.mp3',duration:43.62},
  {id:'rm-morning-coffee',title:'아침의 커피',artist:'AI 생성 음악 (보컬 없음)',kind:'AI 음악',url:'/rm-morning-coffee.mp3',duration:20.56,originOnly:true},
  {id:'rm-breeze-guitar',title:'바람이 부는 길',artist:'AI 생성 음악 (보컬 없음)',kind:'AI 음악',url:'/rm-breeze-guitar.mp3',duration:26.06,originOnly:true},
  {id:'rm-dream-frequency',title:'꿈의 주파수',artist:'AI 생성 음악 (보컬 없음)',kind:'AI 음악',url:'/rm-dream-frequency.mp3',duration:23.040000,originOnly:true},
  {id:'rm-cafe-bossa',title:'카페 보사노바',artist:'AI 생성 음악 (보컬 없음)',kind:'AI 음악',url:'/rm-cafe-bossa.mp3',duration:30.06,originOnly:true},
  {id:'rm-piano-moon',title:'달빛 왈츠',artist:'AI 생성 음악 (보컬 없음)',kind:'AI 음악',url:'/rm-piano-moon.mp3',duration:30.06,originOnly:true},
  {id:'rm-slow-evening',title:'느린 저녁',artist:'AI 생성 음악 (보컬 없음)',kind:'AI 음악',url:'/rm-slow-evening.mp3',duration:23.04,originOnly:true},
  {id:'rm-cloud-hop',title:'구름 위 산책',artist:'AI 생성 음악 (보컬 없음)',kind:'AI 음악',url:'/rm-cloud-hop.mp3',duration:23.54,originOnly:true},
  {id:'rm-city-light',title:'도시의 불빛',artist:'AI 생성 음악 (보컬 없음)',kind:'AI 음악',url:'/rm-city-light.mp3',duration:26.06,originOnly:true},
  {id:'rm-late-jazz',title:'늦은 밤 재즈',artist:'AI 생성 음악 (보컬 없음)',kind:'AI 음악',url:'/rm-late-jazz.mp3',duration:25.56,originOnly:true},
  {id:'rm-quiet-horizon',title:'고요한 수평선',artist:'AI 생성 음악 (보컬 없음)',kind:'AI 음악',url:'/rm-quiet-horizon.mp3',duration:27.04,originOnly:true},
];
const clean=value=>String(value||'').replace(/^\uFEFF/,'').replace(/\0.*$/s,'').trim().slice(0,180);
export const fallbackTitle=name=>clean(name.replace(/\.[^.]+$/,''))||'제목 정보 없음';
export const formatTime=seconds=>{
  if(!Number.isFinite(seconds)||seconds<0)return '0:00';
  const n=Math.floor(seconds),h=Math.floor(n/3600),m=Math.floor(n%3600/60),s=String(n%60).padStart(2,'0');
  return h?`${h}:${String(m).padStart(2,'0')}:${s}`:`${m}:${s}`;
};
const ascii=bytes=>String.fromCharCode(...bytes);
const latin=bytes=>new TextDecoder('windows-1252').decode(bytes);
const sync=bytes=>bytes.reduce((v,b)=>(v<<7)|(b&127),0);
const uint=bytes=>bytes.reduce((v,b)=>v*256+b,0);
function decodeTag(bytes){
  try{
    const type=bytes[0],data=bytes.subarray(1);
    if(type===0)return clean(latin(data));
    if(type===3)return clean(new TextDecoder('utf-8').decode(data));
    let encoding=type===2?'utf-16be':'utf-16le';
    if(data[0]===0xfe&&data[1]===0xff)encoding='utf-16be';
    return clean(new TextDecoder(encoding).decode(data));
  }catch{return '';}
}
export function readId3(bytes){
  const meta={};
  if(bytes.length<10||ascii(bytes.subarray(0,3))!=='ID3')return meta;
  const v=bytes[3];
  if(![2,3,4].includes(v)||bytes[5]&0x80)return meta;
  const end=Math.min(bytes.length,10+sync(bytes.subarray(6,10)));
  let pos=10;
  if(bytes[5]&0x40){if(v===2)return meta;pos+=v===4?sync(bytes.subarray(pos,pos+4)):4+uint(bytes.subarray(pos,pos+4));}
  while(pos+(v===2?6:10)<=end){
    const short=v===2,header=short?6:10,id=ascii(bytes.subarray(pos,pos+(short?3:4)));
    if(!/^[A-Z0-9]{3,4}$/.test(id))break;
    const size=short?uint(bytes.subarray(pos+3,pos+6)):v===4?sync(bytes.subarray(pos+4,pos+8)):uint(bytes.subarray(pos+4,pos+8));
    if(!size||pos+header+size>end)break;
    const key=['TIT2','TT2'].includes(id)?'title':['TPE1','TP1'].includes(id)?'artist':null;
    const flags=short?0:bytes[pos+9];
    if(key&&!flags){const val=decodeTag(bytes.subarray(pos+header,pos+header+size));if(val)meta[key]=val;}
    pos+=header+size;
  }
  return meta;
}
function readMp4(bytes){
  const meta={};
  for(let p=4;p+24<bytes.length;p++){
    if(bytes[p]!==0xa9)continue;
    const key=ascii(bytes.subarray(p+1,p+4));
    if(key!=='nam'&&key!=='ART')continue;
    const atomSize=uint(bytes.subarray(p-4,p));
    if(atomSize<24||p-4+atomSize>bytes.length)continue;
    if(ascii(bytes.subarray(p+8,p+12))!=='data')continue;
    const dataSize=uint(bytes.subarray(p+4,p+8));
    if(dataSize<16||dataSize>atomSize-8||p+4+dataSize>bytes.length)continue;
    const type=uint(bytes.subarray(p+12,p+16))&0xffffff;
    if(type!==1&&type!==2)continue;
    const val=clean(new TextDecoder(type===2?'utf-16be':'utf-8').decode(bytes.subarray(p+20,p+4+dataSize)));
    if(val)meta[key==='nam'?'title':'artist']=val;
  }
  return meta;
}
// Read only the tag headers and declared tag region, not whole audio files.
export async function fileMetadata(file){
  let meta={};
  try{
    const header=new Uint8Array(await file.slice(0,10).arrayBuffer());
    if(header.length===10&&ascii(header.subarray(0,3))==='ID3'){
      const size=Math.min(file.size,10+sync(header.subarray(6,10)),2*1024*1024);
      meta=readId3(new Uint8Array(await file.slice(0,size).arrayBuffer()));
    }
    if(/\.(mp4|m4a|aac)$/i.test(file.name)){
      const head=new Uint8Array(await file.slice(0,Math.min(file.size,2*1024*1024)).arrayBuffer());
      const tail=new Uint8Array(await file.slice(Math.max(0,file.size-2*1024*1024)).arrayBuffer());
      meta={...readMp4(tail),...readMp4(head),...meta};
    }else if(!meta.title||!meta.artist){
      const last=new Uint8Array(await file.slice(Math.max(0,file.size-128)).arrayBuffer());
      if(last.length===128&&ascii(last.subarray(0,3))==='TAG'){
        meta.title ||=clean(latin(last.subarray(3,33)));
        meta.artist ||=clean(latin(last.subarray(33,63)));
      }
    }
  }catch{/* Unknown metadata stays unknown. */}
  return {title:meta.title||fallbackTitle(file.name),artist:meta.artist||'',kind:'내 음악'};
}
export const MAX_LOCAL_TRACKS=1000;
export const MAX_TRACKS=builtInTracks.length+MAX_LOCAL_TRACKS;
export const PAGE_SIZE=40;
export const fileKey=(name,size,modified)=>JSON.stringify([name,size,modified]);
export function isAudioFile(file){
  return file.size>0&&file.size<=100*1024*1024&&(file.type.startsWith('audio/')||/\.(mp3|m4a|mp4|wav|aac|ogg|flac|opus|aif|aiff)$/i.test(file.name));
}
export function libraryPage(tracks,{query='',kind='all',sort='added',page=0}={}){
  const words=query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const rows=tracks.map((track,index)=>({track,index})).filter(({track})=>{
    if(kind==='local'&&!track.blob)return false;
    if(kind==='builtin'&&track.blob)return false;
    const haystack=`${track.title||''} ${track.artist||''} ${track.kind||''} ${track.fileName||''}`.toLocaleLowerCase();
    return words.every(word=>haystack.includes(word));
  });
  if(sort==='title'||sort==='artist')rows.sort((a,b)=>(a.track[sort]||'').localeCompare(b.track[sort]||'','ko',{numeric:true})||a.index-b.index);
  const pages=Math.max(1,Math.ceil(rows.length/PAGE_SIZE));
  page=Math.max(0,Math.min(pages-1,Number.isInteger(page)?page:0));
  return {rows:rows.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE),total:rows.length,page,pages};
}
export function shuffleIds(tracks,excludedId,rng=Math.random){
  const ids=tracks.filter(t=>t.id!==excludedId).map(t=>t.id);
  for(let i=ids.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));[ids[i],ids[j]]=[ids[j],ids[i]];}
  return ids;
}
export function openMusicDB(){
  return new Promise((resolve,reject)=>{
    let request;
    try{request=indexedDB.open('radiomate-music',1);}catch(e){reject(e);return;}
    request.onupgradeneeded=()=>request.result.createObjectStore('tracks',{keyPath:'id'});
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}
export async function musicDB(action,value){
  const db=await openMusicDB();
  try{return await new Promise((resolve,reject)=>{
    const tx=db.transaction('tracks',action==='getAll'?'readonly':'readwrite'),store=tx.objectStore('tracks');
    const req=action==='getAll'?store.getAll():action==='put'?store.put(value):store.delete(value);
    tx.oncomplete=()=>resolve(req.result);
    tx.onerror=()=>reject(tx.error||req.error);
    tx.onabort=()=>reject(tx.error||new Error('저장 실패'));
  });}finally{db.close();}
}

export async function saveMusicBatch(records){
  if(!records.length)return;
  const db=await openMusicDB();
  try{await new Promise((resolve,reject)=>{
    const tx=db.transaction('tracks','readwrite'),store=tx.objectStore('tracks');
    for(const record of records)store.put(record);
    tx.oncomplete=resolve;
    tx.onerror=()=>reject(tx.error||new Error('저장 실패'));
    tx.onabort=()=>reject(tx.error||new Error('저장 실패'));
  });}finally{db.close();}
}
