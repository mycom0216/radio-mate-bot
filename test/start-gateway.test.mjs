import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildGateway} from '../tools/build-start-gateway.mjs';

const {gateway}=await import('data:text/javascript;base64,'+Buffer.from(buildGateway()).toString('base64'));
const env={RAILWAY_ORIGIN:'https://test-origin.up.railway.app',RADIOMATE_PROXY_KEY:'01'.repeat(32)};
const req=(path,options)=>new Request('https://fixed.example'+path,options);
const file=name=>readFileSync(new URL('../public/'+name,import.meta.url));

test('the public DJ guide and its dependencies work with no Railway requests',async()=>{
  let sent=0;
  const offline=()=>{sent++;throw Error('asleep')};
  for(const name of ['start','start/','call','invite','invite/','call/','style.css','invite.css','dj-guide.css',
    'invite.mjs','dj-guide.mjs','invite-tools.mjs','connect-ui.mjs','request-json.mjs','radio-bloom-mini.webp','midnight-signal.mp3']){
    const res=await gateway(req('/'+name+'?dj=someone',{headers:{cookie:'private=session'}}),env,offline);
    assert.equal(res.status,200);
    assert.equal(res.headers.get('x-radiomate-source'),'edge');
    assert.equal(res.headers.get('set-cookie'),null);
    assert.equal(res.headers.get('referrer-policy'),'no-referrer');
    assert.equal(res.headers.get('x-frame-options'),'DENY');
    assert.deepEqual(Buffer.from(await res.arrayBuffer()),file(name.includes('.')?name:'invite.html'));
  }
  assert.equal(sent,0);
  assert.equal((await gateway(req('/start'),{...env,RADIOMATE_PROXY_KEY:''},offline)).status,503);
});

test('range, HEAD and validation requests on the edge preserve the music bytes',async()=>{
  const name='midnight-signal.mp3',data=file(name);
  const get=(headers={},method='GET')=>gateway(req('/'+name,{headers,method}),env,()=>{throw Error()});
  const head=await get({},'HEAD');
  assert.equal(head.headers.get('content-length'),String(data.length));
  assert.equal((await head.arrayBuffer()).byteLength,0);
  const etag=head.headers.get('etag');
  assert.equal((await get({'If-None-Match':etag})).status,304);
  for(const [range,start,end] of [['0-1',0,1],['5-320',5,320],['-10',data.length-10,data.length-1],['800-',800,data.length-1]]){
    const res=await get({range:'bytes='+range});
    assert.equal(res.status,206);
    assert.equal(res.headers.get('content-range'),`bytes ${start}-${end}/${data.length}`);
    assert.deepEqual(Buffer.from(await res.arrayBuffer()),data.subarray(start,end+1));
  }
  assert.equal((await get({range:'bytes=4-1'})).status,416);
  assert.equal((await get({range:'bytes=0-1','If-Range':'"old"'})).status,200);
});

test('temporary failures recover on selected reads without caching or leaking one DJ to another',async()=>{
  let count=0;
  const waits=[];
  const fetcher=async r=>{
    assert.equal(r.headers.get('x-radiomate-proxy'),env.RADIOMATE_PROXY_KEY);
    assert.equal(r.headers.get('cookie'),'studio=one');
    if(++count===1)throw Error('connection reset');
    if(count===2)return new Response('',{status:502});
    return Response.json({loggedIn:true});
  };
  const res=await gateway(req('/api/session',{headers:{cookie:'studio=one'}}),env,fetcher,Date.now,ms=>waits.push(ms));
  assert.deepEqual(waits,[400,1300]);
  assert.equal(res.headers.get('cache-control'),'no-store');
  assert.equal(res.headers.get('x-radiomate-retries'),'2');
  assert.equal((await res.json()).loggedIn,true);
  const next=await gateway(req('/api/session'),env,async()=>Response.json({loggedIn:false}));
  assert.equal((await next.json()).loggedIn,false);
});

test('never replay OAuth, writes, one-time URLs, explicit retry instructions, or authorization errors',async()=>{
  for(const [url,method,status,headers] of [
    ['/oauth/callback?code=once','GET',502],['/oauth/start','GET',503],['/call/private','GET',504],
    ['/start','POST',503],['/api/session','POST',502],['/api/session','GET',401],
    ['/api/connect-status','GET',429],['/api/session','GET',503,{'Retry-After':'120'}],
    ['/','GET',503,{'Set-Cookie':'session=a'}],['/ready','GET',503],['/api/session?x=1','GET',502]
  ]){
    let count=0;
    const res=await gateway(req(url,{method}),env,async()=>{count++;return new Response(null,{status,headers})},Date.now,()=>{});
    assert.equal(count,1,url);
    assert.equal(res.status,status);
    assert.equal(res.headers.get('x-radiomate-source'),null);
  }
});

test('no indefinite retries and no success reported for a sleeping or unavailable origin',async()=>{
  let count=0;
  const result=await gateway(req('/api/connect-status'),env,async()=>{count++;return new Response(null,{status:504})},Date.now,()=>{});
  assert.equal(count,4);
  assert.equal(result.status,504);
  let elapsed=0;
  const stopped=await gateway(req('/api/session'),env,async()=>{elapsed+=11300;throw Error()},()=>elapsed,()=>{});
  assert.equal(stopped.status,503);
  assert.equal(elapsed,11300);
});

test('pinned public original audio supports ranges and never forwards authentication',async()=>{
  const revision='a'.repeat(40);
  const {gateway:published}=await import('data:text/javascript;base64,'+Buffer.from(buildGateway({audioRevision:revision})).toString('base64'));
  const name='rm-library-200.mp3',data=file(name);
  const fetcher=async r=>{
    assert.equal(r.url,'https://raw.githubusercontent.com/mycom0216/radio-mate-bot/'+revision+'/public/'+name);
    assert.equal(r.method,'GET');
    for(const header of ['cookie','authorization','x-radiomate-proxy','oai-test'])assert.equal(r.headers.get(header),null);
    return new Response(data);
  };
  const secret={cookie:'session=test',authorization:'Bearer test','x-radiomate-proxy':'fake','oai-test':'private'};
  const head=await published(req('/'+name,{method:'HEAD',headers:secret}),env,fetcher);
  assert.equal(head.status,200);
  assert.equal(head.headers.get('content-length'),String(data.length));
  assert.equal((await head.arrayBuffer()).byteLength,0);
  assert.equal(head.headers.get('x-radiomate-source'),'repository-audio');
  const part=await published(req('/'+name,{headers:{...secret,range:'bytes=5-320'}}),env,fetcher);
  assert.equal(part.status,206);
  assert.equal(part.headers.get('content-range'),`bytes 5-320/${data.length}`);
  assert.deepEqual(Buffer.from(await part.arrayBuffer()),data.subarray(5,321));
  assert.equal((await published(req('/'+name,{headers:{range:'bytes=10-2'}}),env,()=>{throw Error()})).status,416);
  const full=await published(req('/'+name),env,fetcher);
  assert.deepEqual(Buffer.from(await full.arrayBuffer()),data);
  let fallback=false;
  const corrupted=await published(req('/'+name,{headers:{cookie:'session=test'}}),env,async r=>{
    if(r.url.startsWith('https://raw.githubusercontent.com/'))return new Response(new Uint8Array(data.length));
    fallback=true;
    assert.equal(r.url,env.RAILWAY_ORIGIN+'/'+name);
    assert.equal(r.headers.get('x-radiomate-proxy'),env.RADIOMATE_PROXY_KEY);
    assert.equal(r.headers.get('cookie'),null);assert.equal(r.headers.get('authorization'),null);
    return new Response('origin');
  });
  assert.equal(await corrupted.text(),'origin');
  assert.equal(fallback,true);
  assert.throws(()=>buildGateway({audioRevision:'bad'}),/Invalid/);
});
