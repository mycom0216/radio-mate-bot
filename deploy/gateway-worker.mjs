// [이 파일은 무엇인가요?]
// "게이트웨이 워커"입니다. 워커(Worker)는 Cloudflare 같은 서비스의 서버리스 환경(내 서버 없이 요청이 올 때만 실행되는 작은 서버 코드)에서 돌아가며,
// export default {fetch} 형태로 "요청(Request)을 받아 응답(Response)을 돌려주는 함수"를 내보냅니다. 배포(deploy) 폴더에 있어서 이 환경에 올려 쓰는 코드로 보입니다.
// 하는 일 세 가지:
//  1) POST /__radiomate/route   : 서명(HMAC)이 맞는 요청이 보내 준 "현재 터널 주소(trycloudflare.com)"를 DB(env.DB, D1/SQLite 형태)에 저장
//  2) POST /__radiomate/weather : 서명이 맞는 요청에 대해 Open-Meteo 날씨 API 를 대신 호출해 17개 지역 날씨를 돌려줌
//  3) 일반 요청은 지정된 Railway 서비스로 보낸다. 클라우드 설정이 없을 때만 기존 PC 터널을 쓴다.
// env.ROUTER_KEY(서명 비밀키)와 env.DB(데이터베이스)는 워커 설정에서 주입되는 값입니다(이 파일에는 값이 없습니다).
//
// weatherPoints: 날씨를 조회할 17개 지점의 [위도, 경도] 쌍입니다(숫자의 순서가 곧 응답 배열의 순서이며, 아래에서 17개인지 검사함). 어떤 지역인지는 코드에 표시돼 있지 않습니다.
const weatherPoints=[[37.5665,126.978],[35.1796,129.0756],[35.8714,128.6014],[37.4563,126.7052],[35.1595,126.8526],[36.3504,127.3845],[35.5384,129.3114],[36.48,127.289],[37.2636,127.0286],[37.8813,127.73],[36.6424,127.489],[36.6588,126.6728],[35.8242,127.148],[34.8161,126.4629],[36.5684,128.7294],[35.2285,128.6811],[33.4996,126.5312]];
// JSON 응답 도우미: 데이터를 JSON 문자열로 만들어 상태 코드(기본 200)와 함께 돌려줍니다. Cache-Control: no-store = 중간에서 캐시하지 않게 함.
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
// 터널 주소 검증: https 이고 호스트가 .trycloudflare.com 으로 끝나며, 아이디·비밀번호·포트·경로(루트 '/' 외)·쿼리·해시가 전혀 없는 "순수한 주소"여야 통과하고,
// 통과하면 origin(예: https://xxx.trycloudflare.com)을, 아니면 null 을 반환합니다. (임의 주소로 트래픽을 보내는 것을 막는 안전장치)
export function validTunnel(value){try{const url=new URL(value);return url.protocol==='https:'&&url.hostname.endsWith('.trycloudflare.com')&&!url.username&&!url.password&&!url.port&&url.pathname==='/'&&!url.search&&!url.hash?url.origin:null;}catch{return null;}}
// 요청 본문을 조금씩 읽어 문자열로 돌려줍니다. 누적 4096바이트를 넘으면 읽기를 취소하고 'too large' 오류를 던집니다(거대한 본문으로 인한 낭비 방지).
// 조각(chunks)을 모아 하나의 Uint8Array 로 합친 뒤 UTF-8 문자열로 디코딩합니다. 본문이 없으면 빈 문자열.
async function readSmall(request){const reader=request.body?.getReader();if(!reader)return '';const chunks=[];let length=0;while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>4096){await reader.cancel();throw Error('too large');}chunks.push(value);}const bytes=new Uint8Array(length);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length;}return new TextDecoder().decode(bytes);}
// 게이트웨이 본체. fetcher(바깥으로 요청을 보내는 함수)와 now(현재 시각 함수)는 기본값이 실제 fetch/Date.now 이고, 시험할 때 가짜로 바꿔 끼울 수 있게 인자로 받습니다.
// 사용자 요청이나 서명된 PC 경로 갱신으로 클라우드 주소를 변경할 수 없다.
// 스킴, 호스트명 한 개, 포트와 경로까지 검사한 뒤 운영자가 설정한 원본만 신뢰한다.
export function railwayOrigin(value) {
  return typeof value==='string' && /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.up\.railway\.app$/.test(value)
    ? value : null;
}
// tools/build-start-gateway.mjs가 배포 때 공개 파일만 묶는다. 원본 그대로 실행하면 기존 중계 동작을 유지한다.
const startBundle=/* RADIOMATE_START_BUNDLE */null;
const startPages=new Set(['/start','/start/','/invite','/invite/','/call','/call/']);
function startResponse(request,path){
 if(!startBundle||!['GET','HEAD'].includes(request.method))return null;
 const entry=startBundle.files.get(startPages.has(path)?'/start':path);
 if(!entry)return null;
 const [type,base64,etag]=entry;
 const media=type==='audio/mpeg';
 const headers=new Headers({
  'Content-Type':type,'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
  'X-Frame-Options':'DENY','X-RadioMate-Source':'edge',
  'Cache-Control':startPages.has(path)?'no-store':'public, max-age=0, must-revalidate',
  'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'"
 });
 if(!startPages.has(path)){
  headers.set('ETag',etag);
  if(request.headers.get('if-none-match')===etag)return new Response(null,{status:304,headers});
 }
 // 브라우저가 요청한 구간만 디코딩한다. Safari의 탐색 요청도 서버를 깨우지 않는다.
 const size=base64.length/4*3-(base64.endsWith('==')?2:base64.endsWith('=')?1:0);
 let start=0,end=size-1,status=200;
 if(media){
  headers.set('Accept-Ranges','bytes');
  const validator=request.headers.get('if-range');
  const range=(!validator||validator===etag)&&startBundle.parseRange(request.headers.get('range'),size);
  if(range?.invalid){
   headers.set('Content-Range',`bytes */${size}`);
   return new Response(null,{status:416,headers});
  }
  if(range){
   ({start,end}=range);status=206;
   headers.set('Content-Range',`bytes ${start}-${end}/${size}`);
  }
 }
 headers.set('Content-Length',String(end-start+1));
 if(request.method==='HEAD')return new Response(null,{status,headers});
 const encoded=base64.slice(Math.floor(start/3)*4,Math.ceil((end+1)/3)*4);
 const raw=atob(encoded),bytes=new Uint8Array(end-start+1);
 for(let i=0;i<bytes.length;i++)bytes[i]=raw[i+start%3].charCodeAt(0);
 return new Response(bytes,{status,headers});
}

// 공개 음악 파일만 빌드 시 검증된 Git 커밋/길이/체크섬으로 고정해 제공한다.
// 로그인 쿠키ㆍ토큰 또는 Railway 프록시 키는 외부 음원 경로로 보내지 않는다.
async function remoteAudioResponse(request,path,fetcher){
 if(!['GET','HEAD'].includes(request.method))return null;
 const asset=startBundle?.remoteAudio?.get(path);
 if(!asset)return null;
 const {size,hash,url}=asset,etag='"'+hash+'"';
 const headers=new Headers({'Content-Type':'audio/mpeg','Accept-Ranges':'bytes','ETag':etag,
  'Cache-Control':'public, max-age=3600','X-Content-Type-Options':'nosniff','X-RadioMate-Source':'repository-audio'});
 if(request.headers.get('if-none-match')===etag)return new Response(null,{status:304,headers});
 const validator=request.headers.get('if-range');
 const range=(!validator||validator===etag)&&startBundle.parseRange(request.headers.get('range'),size);
 if(range?.invalid){headers.set('Content-Range','bytes */'+size);return new Response(null,{status:416,headers});}
 // 고정 URL에는 사용자별 인증 정보를 절대 전달하지 않는다. 취득/검증 실패 시 원본 Railway 파일로 넘어간다.
 try{
  const upstream=await fetcher(new Request(url,{method:'GET',redirect:'error',signal:AbortSignal.timeout(10000),headers:{Accept:'application/octet-stream'}}));
  if(upstream.status!==200||!upstream.body){if(upstream.body)await upstream.body.cancel();return null;}
  const reader=upstream.body.getReader(),bytes=new Uint8Array(size);
  let offset=0;
  for(;;){
   const {done,value}=await reader.read();if(done)break;
   if(offset+value.length>size){await reader.cancel();return null;}
   bytes.set(value,offset);offset+=value.length;
  }
  if(offset!==size)return null;
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  if(digest!==hash)return null;
  const start=range?range.start:0,end=range?range.end:size-1,status=range?206:200;
  if(range)headers.set('Content-Range','bytes '+start+'-'+end+'/'+size);
  headers.set('Content-Length',String(end-start+1));
  return new Response(request.method==='HEAD'?null:bytes.subarray(start,end+1),{status,headers});
 }catch{return null;}
}

// 사용자 요청이 도착했을 때만 재시도한다. OAuth 콜백과 일회용 링크는 GET이어도 반복하면 안 된다.
const retryReads=new Set(['/','/api/session','/api/connect-status','/api/public/member-summary','/__radiomate/member-summary']);
const wakeErrors=new Set([502,503,504]);
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
// 민감한 브라우저 API는 외부 출처에서 호출할 수 없게 하고 Native 앱의 인증 흐름은 유지한다.
function sensitiveBrowserPath(path){
 return path==='/api/session'||path.startsWith('/api/admin/')||path.startsWith('/api/member/')||path.startsWith('/api/community/')||path==='/api/demo'||path.startsWith('/api/mobile/')||path==='/api/android/exchange';
}
function crossOriginBrowser(request,url){
 const origin=request.headers.get('origin'),site=request.headers.get('sec-fetch-site');
 return (origin!==null&&origin!==url.origin)||site==='cross-site'||site==='same-site';
}
function secureResponse(response,url){
 const headers=new Headers(response.headers);
 headers.set('X-Content-Type-Options','nosniff');
 headers.set('X-Frame-Options','DENY');
 headers.set('Permissions-Policy','payment=(), usb=()');
 if(url.protocol==='https:')headers.set('Strict-Transport-Security','max-age=31536000');
 if(url.pathname.startsWith('/api/')||url.pathname.startsWith('/oauth/')){
  headers.set('Cache-Control','no-store');headers.set('Referrer-Policy','no-referrer');
 }
 if(sensitiveBrowserPath(url.pathname)){
  headers.set('Cross-Origin-Resource-Policy','same-origin');
  // 원본의 CORS 정책이 잘못 설정되더라도 민감 API는 다른 출처에 공개하지 않는다.
  for(const h of ['access-control-allow-origin','access-control-allow-credentials','access-control-expose-headers'])headers.delete(h);
  const vary=new Set((headers.get('vary')||'').split(',').map(v=>v.trim().toLowerCase()).filter(Boolean));
  if(!vary.has('*')){vary.add('origin');vary.add('sec-fetch-site');headers.set('Vary',[...vary].join(', '));}
 }
 return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}
// Sites hosting uses D1 as its durable community store. The existing Railway
// server remains the identity authority. A browser cannot supply its own room,
// nickname, admin role or CSRF token value in JSON to impersonate another DJ.
const communityCategories=new Set(['자유','질문','방송 홍보','건의']);
const communityError=(message,status=400)=>Object.assign(Error(message),{status});
async function communityViewer(request,env,fetcher,now,wait,url){
 const guest={room:null,nickname:null,admin:false,csrf:null};
 const studio=String(request.headers.get('cookie')||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith('studio='));
 if(studio.length!==1||!/^studio=[a-f0-9]{64}$/.test(studio[0]))return guest;
 const get=async path=>{
   const target=new URL(path,url.origin);
   return routeGateway(new Request(target,{headers:{cookie:studio[0],origin:url.origin,'sec-fetch-site':'same-origin'}}),env,fetcher,now,wait,target);
 };
 const sessionResponse=await get('/api/session');
 if(!sessionResponse.ok)throw communityError('로그인 상태를 확인하지 못했습니다.',503);
 const session=await sessionResponse.json();
 if(!session.loggedIn||session.testing||typeof session.room!=='string'||!session.room||session.room==='demo'||session.room.startsWith('preview-')||typeof session.csrf!=='string')return guest;
 const [profileResponse,adminResponse]=await Promise.all([get('/api/connect-status'),get('/api/admin/registered-members?page=0')]);
 const admin=adminResponse.ok;
 if(adminResponse.body)await adminResponse.body.cancel().catch(()=>{});
 const profile=profileResponse.ok?await profileResponse.json():{};
 const nickname=typeof profile.nickname==='string'&&profile.nickname.trim()?profile.nickname.trim().slice(0,40):null;
 // When a different verified nickname is received, an old opt-in is revoked.
 if(nickname)await env.DB.prepare('DELETE FROM rm_community_directory WHERE room=? AND nickname<>?').bind(session.room,nickname).run();
 return {room:session.room,nickname,admin,csrf:session.csrf};
}
async function communityBody(request){
 const reader=request.body?.getReader();if(!reader)throw communityError('JSON 요청이 필요합니다.');
 const chunks=[];let size=0;
 for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>16384){await reader.cancel();throw communityError('요청이 너무 큽니다.',413);}chunks.push(value);}
 const bytes=new Uint8Array(size);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length;}
 let body;try{body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw communityError('올바른 JSON 요청이 필요합니다.');}
 if(!body||typeof body!=='object'||Array.isArray(body))throw communityError('올바른 JSON 객체가 필요합니다.');
 return body;
}
function communityFields(body){
 const clean=(key,max)=>{if(typeof body[key]!=='string')throw communityError('제목과 내용을 입력하세요.');const value=body[key].trim();if(!value||value.length>max||/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value))throw communityError('제목 100자, 내용 3000자 이하로 작성해 주세요.');return value;};
 if(!communityCategories.has(body.category))throw communityError('올바른 분류를 선택해 주세요.');
 return {title:clean('title',100),body:clean('body',3000),category:body.category};
}
function communityPage(total,page,size){
 if(!Number.isSafeInteger(page)||page<0)throw communityError('올바른 페이지를 선택해 주세요.');
 const pages=Math.max(1,Math.ceil(total/size));return {total,page:Math.min(page,pages-1),pages};
}
function communityPost(row,viewer){
 return {id:row.id,nickname:row.nickname,category:row.category,title:row.title,body:row.body,created:row.created,updated:row.updated,
 canEdit:!!viewer.room&&row.room===viewer.room,canDelete:!!viewer.room&&(row.room===viewer.room||viewer.admin)};
}
async function communityIdentityForWrite(request,env,fetcher,now,wait,url){
 const viewer=await communityViewer(request,env,fetcher,now,wait,url);
 if(!viewer.room)throw communityError('실제 스푼 계정으로 로그인해 주세요.',401);
 if(!viewer.csrf||request.headers.get('x-csrf-token')!==viewer.csrf)throw communityError('새로고침 후 다시 시도해 주세요.',403);
 return viewer;
}
async function edgeCommunity(request,env,fetcher,now,wait,url){
 const db=env.DB,route=url.pathname.slice('/api/community/'.length);
 try{
   if(!['self','posts','directory'].includes(route))return json({error:'없는 주소입니다.'},404);
   if(request.method==='GET'){
     const next=Number(url.searchParams.get('page')??0);
     if(route==='directory'){
       const total=(await db.prepare('SELECT count(*) n FROM rm_community_directory').first()).n,result=communityPage(total,next,50);
       const rows=await db.prepare('SELECT nickname FROM rm_community_directory ORDER BY nickname,room LIMIT 50 OFFSET ?').bind(result.page*50).all();
       return json({...result,members:rows.results});
     }
     const viewer=await communityViewer(request,env,fetcher,now,wait,url);
     if(route==='self'){
       const visible=!!viewer.nickname&&!!await db.prepare('SELECT 1 FROM rm_community_directory WHERE room=? AND nickname=?').bind(viewer.room,viewer.nickname).first();
       return json({signedIn:!!viewer.room,nickname:viewer.nickname,canPost:!!viewer.nickname,canManage:viewer.admin,visible});
     }
     const category=url.searchParams.get('category')??'';
     if(category&&!communityCategories.has(category))throw communityError('올바른 분류를 선택해 주세요.');
     const where=category?' WHERE category=?':'',args=category?[category]:[];
     const total=(await db.prepare('SELECT count(*) n FROM rm_community_posts'+where).bind(...args).first()).n,result=communityPage(total,next,20);
     const rows=await db.prepare('SELECT * FROM rm_community_posts'+where+' ORDER BY created DESC,id DESC LIMIT 20 OFFSET ?').bind(...args,result.page*20).all();
     return json({...result,posts:rows.results.map(row=>communityPost(row,viewer))});
   }
   if(request.method!=='POST'||route==='self')return json({error:'지원하지 않는 요청입니다.'},405);
   const viewer=await communityIdentityForWrite(request,env,fetcher,now,wait,url),body=await communityBody(request),time=now(),bucket=Math.floor(time/60000);
   const rate=await db.prepare('INSERT INTO rm_community_rate(room,bucket,n) VALUES(?,?,1) ON CONFLICT(room) DO UPDATE SET bucket=excluded.bucket,n=CASE WHEN rm_community_rate.bucket=excluded.bucket THEN rm_community_rate.n+1 ELSE 1 END WHERE rm_community_rate.bucket<>excluded.bucket OR rm_community_rate.n<12').bind(viewer.room,bucket).run();
   if(!rate.meta?.changes)return json({error:'요청이 너무 많습니다. 잠시 후 다시 시도하세요.'},429);
   if(route==='directory'){
     if(typeof body.visible!=='boolean')throw communityError('공개 여부를 선택해 주세요.');
     if(body.visible&&!viewer.nickname)throw communityError('스푼에서 확인된 닉네임이 필요합니다.',403);
     if(body.visible)await db.prepare('INSERT INTO rm_community_directory(room,nickname) VALUES(?,?) ON CONFLICT(room) DO UPDATE SET nickname=excluded.nickname').bind(viewer.room,viewer.nickname).run();
     else await db.prepare('DELETE FROM rm_community_directory WHERE room=?').bind(viewer.room).run();
     return json({signedIn:true,nickname:viewer.nickname,canPost:!!viewer.nickname,canManage:viewer.admin,visible:body.visible});
   }
   if(!viewer.nickname&&!(viewer.admin&&body.action==='delete'))throw communityError('스푼에서 확인된 닉네임이 필요합니다.',403);
   if(body.action==='create'){
     if(body.publish!==true)throw communityError('게시글과 닉네임 공개에 동의해 주세요.');
     const fields=communityFields(body),id=crypto.randomUUID();
     const result=await db.prepare('INSERT INTO rm_community_posts(id,room,nickname,category,title,body,created,updated) SELECT ?,?,?,?,?,?,?,? WHERE (SELECT count(*) FROM rm_community_posts WHERE room=? AND created>?)<20 AND (SELECT count(*) FROM rm_community_posts)<100000').bind(id,viewer.room,viewer.nickname,fields.category,fields.title,fields.body,time,time,viewer.room,time-86400000).run();
     if(!result.meta?.changes)throw communityError('게시글 작성 한도에 도달했습니다.',429);
     return json(communityPost({id,room:viewer.room,nickname:viewer.nickname,...fields,created:time,updated:time},viewer),201);
   }
   if(!['edit','delete'].includes(body.action)||typeof body.id!=='string'||!/^[a-f0-9-]{36}$/.test(body.id))throw communityError('올바른 게시글 요청이 필요합니다.');
   const post=await db.prepare('SELECT * FROM rm_community_posts WHERE id=?').bind(body.id).first();
   if(!post)throw communityError('게시글이 없습니다.',404);
   if(post.room!==viewer.room&&!(viewer.admin&&body.action==='delete'))throw communityError('게시글을 변경할 권한이 없습니다.',403);
   if(body.action==='delete'){await db.prepare('DELETE FROM rm_community_posts WHERE id=?').bind(post.id).run();return json({deleted:true});}
   if(body.updated!==post.updated)throw communityError('다른 곳에서 수정한 게시글입니다. 새로고침해 주세요.',409);
   const fields=communityFields(body),updated=Math.max(time,post.updated+1);
   const result=await db.prepare('UPDATE rm_community_posts SET category=?,title=?,body=?,updated=? WHERE id=? AND room=? AND updated=?').bind(fields.category,fields.title,fields.body,updated,post.id,viewer.room,post.updated).run();
   if(!result.meta?.changes)throw communityError('다른 곳에서 수정한 게시글입니다. 새로고침해 주세요.',409);
   return json(communityPost({...post,...fields,updated},viewer));
 }catch(error){return json({error:error.status?error.message:'게시판 서버 응답을 확인하지 못했습니다.'},error.status||503);}
}
// Account erasure is authorized and confirmed on the live server. Remove the
// hosted community data for that authenticated account before forwarding its
// explicit deletion request. No other account can select a room to erase.
async function edgeAccountDelete(request,env,fetcher,now,wait,url){
 try{
   if(crossOriginBrowser(request,url))throw communityError('허용되지 않은 출처입니다.',403);
   const viewer=await communityIdentityForWrite(request,env,fetcher,now,wait,url);
   const body=await communityBody(request.clone());
   if(body.confirm!=='방송 데이터 영구 삭제')throw communityError('삭제 확인 문구가 일치하지 않습니다.');
   await env.DB.batch(['rm_community_posts','rm_community_directory','rm_community_rate'].map(table=>env.DB.prepare('DELETE FROM '+table+' WHERE room=?').bind(viewer.room)));
   return null;
 }catch(error){return json({error:error.status?error.message:'게시판 삭제를 완료하지 못했습니다.'},error.status||503);}
}

export async function gateway(request,env,fetcher=fetch,now=Date.now,wait=delay){
 const url=new URL(request.url);
 if(sensitiveBrowserPath(url.pathname)&&crossOriginBrowser(request,url))return secureResponse(json({error:'허용되지 않은 출처입니다.'},403),url);
 if(env.DB&&railwayOrigin(env.RAILWAY_ORIGIN)&&/^[a-f0-9]{64}$/.test(env.RADIOMATE_PROXY_KEY||'')){
  if(url.pathname.startsWith('/api/community/'))return secureResponse(await edgeCommunity(request,env,fetcher,now,wait,url),url);
  if(url.pathname==='/api/account-delete'&&request.method==='POST'){
   const rejected=await edgeAccountDelete(request,env,fetcher,now,wait,url);
   if(rejected)return secureResponse(rejected,url);
  }
 }
 return secureResponse(await routeGateway(request,env,fetcher,now,wait,url),url);
}
async function routeGateway(request,env,fetcher,now,wait,url){
 const pinned=env.RAILWAY_ORIGIN!==undefined;
 const cloud=railwayOrigin(env.RAILWAY_ORIGIN);
 if(pinned && (!cloud||!/^[a-f0-9]{64}$/.test(env.RADIOMATE_PROXY_KEY||'')))return json({error:'배포 설정을 확인해 주세요.'},503);
 if(pinned && url.pathname==='/__radiomate/route')return json({error:'cloud route is locked'},409);
 if(pinned){
  const asset=startResponse(request,url.pathname);
  if(asset)return asset;
  const audio=await remoteAudioResponse(request,url.pathname,fetcher);
  if(audio)return audio;
 }
 // ── 관리용 경로(route/weather): 서명된 POST 만 허용 ──
 if(['/__radiomate/route','/__radiomate/weather'].includes(url.pathname)){
  if(request.method!=='POST')return json({error:'method'},405);if(!env.ROUTER_KEY||!env.DB)return json({error:'not configured'},503);
  // 인증 1단계: 헤더의 시각(x-radiomate-time, 밀리초)이 정수이고 현재와 120000ms(2분) 이내이며, 서명(x-radiomate-signature)이 16진수 64자(SHA-256 결과)여야 합니다.
  // 시각 검사는 오래된 요청을 다시 보내는 "재전송 공격"을 막기 위한 것입니다. 통과하지 못하면 401.
  const timestamp=Number(request.headers.get('x-radiomate-time')),signature=request.headers.get('x-radiomate-signature')||'';
  if(!Number.isSafeInteger(timestamp)||Math.abs(now()-timestamp)>120000||!/^[a-f0-9]{64}$/.test(signature))return json({error:'unauthorized'},401);
  // 본문은 4096바이트까지만 허용(초과 시 413).
  let text;try{text=await readSmall(request);}catch{return json({error:'too large'},413);}
  // 인증 2단계: HMAC-SHA256 서명 확인. 비밀키(ROUTER_KEY)로 "시각 + 줄바꿈 + 본문"에 대한 서명을 검증합니다. 서명 문자열(16진수)은 2글자씩 끊어 바이트 배열로 바꿔 비교합니다.
  // 이 확인은 crypto.subtle.verify 가 하므로 비밀키 없이는 유효한 요청을 만들 수 없습니다. 실패하면 401.
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.ROUTER_KEY),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  const valid=await crypto.subtle.verify('HMAC',key,Uint8Array.from(signature.match(/../g),n=>parseInt(n,16)),new TextEncoder().encode(timestamp+'\n'+text));if(!valid)return json({error:'unauthorized'},401);
  let body;try{body=JSON.parse(text);}catch{return json({error:'invalid body'},400);}
  if(!body||typeof body!=='object'||Array.isArray(body))return json({error:'invalid body'},400);
  // ── 날씨 중계 ──  period: current(현재) / tomorrow(내일) / thisWeek(이번 주) / nextWeek(다음 주)
  if(url.pathname==='/__radiomate/weather'){
   if(!['current','tomorrow','thisWeek','nextWeek'].includes(body.period))return json({error:'invalid period'},400);
   // today: 한국 날짜(UTC+9: 9*3600000=32400000ms 를 더해 'YYYY-MM-DD'만 자름). shift(n): today 에서 n일(86400000ms=1일) 뒤 날짜.
   // weekday: 월요일=0 ... 일요일=6 (JS 의 getUTCDay 는 일요일=0 이라 +6 후 7로 나눈 나머지로 바꿈).
   const today=new Date(now()+32400000).toISOString().slice(0,10),shift=n=>new Date(Date.parse(today+'T00:00:00Z')+n*86400000).toISOString().slice(0,10),weekday=(new Date(today+'T00:00:00Z').getUTCDay()+6)%7;
   // Open-Meteo 요청 만들기: 17개 지점의 위도·경도를 쉼표로 이어 한 번에 조회, 시간대 Asia/Seoul, 기온 단위 섭씨.
   const target=new URL('https://api.open-meteo.com/v1/forecast');const query={latitude:weatherPoints.map(p=>p[0]).join(','),longitude:weatherPoints.map(p=>p[1]).join(','),timezone:'Asia/Seoul',temperature_unit:'celsius'};
   // current 는 현재 기온·날씨코드 1일치. 그 외는 일별(최저·최고기온, 강수확률 최대, 날씨코드)이며 기간 시작일이 달라집니다:
   // tomorrow=내일 하루, thisWeek=이번 주 월요일부터 7일, nextWeek=다음 주 월요일부터 7일.
   if(body.period==='current')Object.assign(query,{current:'temperature_2m,weather_code',forecast_days:'1'});else{const start=body.period==='tomorrow'?1:body.period==='thisWeek'?-weekday:7-weekday;Object.assign(query,{daily:'weather_code,temperature_2m_min,temperature_2m_max,precipitation_probability_max',start_date:shift(start),end_date:shift(start+(body.period==='tomorrow'?0:6))});}
   target.search=new URLSearchParams(query);
   // 외부 날씨 API 호출(20000ms=20초 제한). 실패하거나 결과가 "17개짜리 배열"이 아니면 503 으로 응답합니다.
   try{const upstream=await fetcher(target,{signal:AbortSignal.timeout(20000)});if(!upstream.ok)return json({error:'weather provider unavailable'},503);const data=await upstream.json();if(!Array.isArray(data)||data.length!==17)return json({error:'weather response invalid'},503);return json(data);}catch{return json({error:'weather provider unavailable'},503);}
  }
  // ── 터널 주소 등록(route) ── 주소가 유효하고 sequence(순번)가 1 이상의 정수여야 합니다.
  // SQL: id=1 인 한 줄만 두고(없으면 INSERT, 있으면 UPDATE=upsert), 새 sequence 가 저장된 것보다 클 때만 덮어씁니다 → 늦게 도착한 옛 요청이 새 주소를 되돌리지 못합니다.
  // 물음표(?)는 값이 따로 바인딩되는 자리표시자라 SQL 주입을 막습니다. changed 는 실제로 바뀐 행이 있었는지입니다.
  const origin=validTunnel(body.origin);if(!origin||!Number.isSafeInteger(body.sequence)||body.sequence<1)return json({error:'invalid route'},400);
  const result=await env.DB.prepare('INSERT INTO gateway_route(id,origin,sequence,updated_at) VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET origin=excluded.origin,sequence=excluded.sequence,updated_at=excluded.updated_at WHERE excluded.sequence>gateway_route.sequence').bind(origin,body.sequence,now()).run();
  return json({ok:true,changed:result.meta?.changes>0});
 }
 // 고정 원본을 설정하면 D1에 남아 있는 예전 PC 주소를 사용하지 않는다.
 // /__radiomate/health 는 저장된 주소가 있으면 200, 없으면 503 으로 상태를 알려 주는 점검용 경로입니다.
 if(!pinned&&!env.DB)return json({ok:false},503);
 const route=pinned?{origin:cloud}:await env.DB.prepare('SELECT origin FROM gateway_route WHERE id=1').first();
 if(url.pathname==='/__radiomate/health')return json({ok:!!route,service:'radiomate-gateway'},route?200:503);
 if(!route)return json({error:'연결 준비 중입니다.'},503);
 const origin=cloud||validTunnel(route.origin);if(!origin)return json({error:'연결 확인 중입니다.'},503);
 // 요청 경로와 쿼리만 옮긴다. 브라우저가 보낸 원본 인증 헤더와 플랫폼 전용 헤더는 제거한다.
 const target=new URL(origin);
 target.pathname=url.pathname;
 target.search=url.search;
 const headers=new Headers(request.headers);
 // 전달 헤더는 클라이언트가 위조할 수 있다. 원본 네트워크의 신뢰 프록시가 실제 IP 정보를 추가한다.
 const nominated=(headers.get('connection')||'').split(',').map(h=>h.trim().toLowerCase()).filter(h=>/^[a-z0-9-]+$/.test(h));
 for(const h of nominated)headers.delete(h);
 for(const h of ['host','x-radiomate-proxy','forwarded','x-real-ip','cf-connecting-ip','true-client-ip','x-client-ip','x-original-url','x-rewrite-url','x-http-method-override','connection','keep-alive','proxy-authenticate','proxy-authorization','te','trailer','transfer-encoding','upgrade'])headers.delete(h);
 for(const name of [...headers.keys()])if(name.startsWith('oai-')||name.startsWith('x-forwarded-'))headers.delete(name);
 // 공개 오디오 fallback에도 브라우저 자격 증명을 붙이지 않는다.
 if(startBundle?.remoteAudio?.has(url.pathname)&&['GET','HEAD'].includes(request.method)){
  for(const h of ['cookie','authorization','x-csrf-token','referer','origin'])headers.delete(h);
 }
 if(pinned)headers.set('x-radiomate-proxy',env.RADIOMATE_PROXY_KEY);
 // 요청 전달: GET/HEAD 는 본문 없음, 그 외는 본문을 스트림으로 그대로 전달(duplex:'half' 는 스트림 본문을 보낼 때 필요한 설정). redirect:'manual' 은 리다이렉트를 따라가지 않고 그대로 응답에 전달.
 // 응답은 상태·본문을 그대로 돌려주되 Cache-Control 만 no-store 로 덮어씁니다. 연결 실패 시 503 안내.
 const safe=pinned&&request.method==='GET'&&retryReads.has(url.pathname)&&!url.search;
 const steps=safe?[400,1300,3000]:[];
 const deadline=now()+11500;
 for(let i=0;;i++){
  const pause=steps[i];
  let upstream;
  try{
   upstream=await fetcher(new Request(target,{method:request.method,headers,body:['GET','HEAD'].includes(request.method)?undefined:request.body,redirect:'manual',...(request.body?{duplex:'half'}:{})}));
  }catch{
   if(pause===undefined||request.signal?.aborted||now()+pause>=deadline)break;
  }
  if(upstream){
   const again=wakeErrors.has(upstream.status)&&pause!==undefined&&now()+pause<deadline&&
     !request.signal?.aborted&&!upstream.headers.has('retry-after')&&!upstream.headers.has('set-cookie');
   if(!again){
    const output=new Headers(upstream.headers);
    output.set('Cache-Control','no-store');
    if(i)output.set('X-RadioMate-Retries',String(i));
    return new Response(upstream.body,{status:upstream.status,statusText:upstream.statusText,headers:output});
   }
   if(upstream.body)void upstream.body.cancel().catch(()=>{});
  }
  await wait(pause);
  if(request.signal?.aborted||now()>=deadline)break;
 }
 return json({error:'방송 도우미 연결을 복구하고 있습니다. 잠시 후 다시 열어주세요.'},503);
}
// 워커 진입점: 플랫폼이 요청마다 fetch(request, env)를 호출합니다.
export default {fetch:(request,env)=>gateway(request,env)};
