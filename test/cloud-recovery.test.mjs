// 실제 서버 프로세스와 SQLite를 사용합니다. Spoon 요청만 자식 프로세스 안에서 대체합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
import {Store,Engine} from '../core.mjs';
import {Spoon} from '../spoon.mjs';

// 테스트가 개발자의 실제 설정·DB를 읽지 않도록 환경을 새로 만듭니다.
function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),'radio-restart-'));
  const env={HOST:'127.0.0.1',PORT:'0',NODE_ENV:'production',DATA_DIR:dir,
    PUBLIC_URL:'https://radio.example',TOKEN_KEY:randomBytes(32).toString('hex'),
    SPOON_CLIENT_ID:'test',SPOON_CLIENT_SECRET:'test'};
  const children=[];
  t.after(async()=>{
    for(const child of children)if(child.exitCode===null&&!child.signalCode){
      const done=once(child,'close');child.kill('SIGKILL');await done;
    }
    rmSync(dir,{recursive:true,force:true});
  });
  function launch(reused=false){
    // 복구 시 같은 PID가 다시 할당된 상황을 서버 모듈을 읽기 직전에 재현합니다.
    const mock=`
      import {writeFileSync} from 'node:fs';
      import {join} from 'node:path';
      if(${reused})writeFileSync(join(process.env.DATA_DIR,'server.lock'),String(process.pid));
      globalThis.fetch=async(url,init)=>{
        if(!url.endsWith('/v1/live/events')||init.headers.Authorization!=='Bearer fake')
          throw Error('예상하지 않은 외부 요청');
        console.log('SSE_REQUEST');
        return new Response('waiting',{status:404});
      };
    `;
    const proc=spawn(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(mock),'server.mjs'],
      {cwd:new URL('../',import.meta.url),env});
    children.push(proc);
    let log='';
    for(const stream of [proc.stdout,proc.stderr])stream.on('data',b=>log+=b);
    return {proc,log:()=>log,async url(){
      // 다른 테스트와 포트가 겹치지 않도록 운영체제가 배정한 포트를 읽습니다.
      for(let i=0;i<300&&proc.exitCode===null;i++){
        const match=log.match(/http:\/\/127\.0\.0\.1:\d+/);
        if(match&&(!env.SPOON_CLIENT_ID||log.includes('SSE_REQUEST')))return match[0];
        await wait(25);
      }
      throw Error(log||'시작 시간 초과');
    }};
  }
  return {env,launch};
}

test('강제 종료 후 저장된 DJ로 재접속하고 중복 서버를 거부한다',async t=>{
  const {env,launch}=fixture(t);
  // 실제 저장 경로와 암호화 코드를 거친 가상 DJ 한 명을 준비합니다.
  const store=new Store(join(env.DATA_DIR,'studio.sqlite'));
  store.create('12345','test');
  new Spoon(store,new Engine(store),env).saveToken('12345',{access_token:'fake'});
  store.db.close();
  const first=launch();
  const base=await first.url();
  assert.equal((await fetch(base+'/ready')).status,200);
  assert.equal((await fetch(base+'/start')).status,200);
  // 리디렉션을 따라가지 않아 실서비스에 로그인 요청이 전송되지 않습니다.
  const auth=await fetch(base+'/oauth/start',{redirect:'manual'});
  assert.equal(auth.status,302);
  assert.equal(new URL(auth.headers.get('location')).searchParams.get('redirect_uri'),env.PUBLIC_URL+'/oauth/callback');
  const duplicate=launch();
  assert.equal((await once(duplicate.proc,'close'))[0],1);
  assert.match(duplicate.log(),/이미 실행 중/);
  const died=once(first.proc,'close');
  first.proc.kill('SIGKILL');await died;
  assert.ok(existsSync(join(env.DATA_DIR,'server.lock')));
  const second=launch(true);
  assert.equal((await fetch(await second.url()+'/ready')).status,200);
  assert.equal(second.log().match(/SSE_REQUEST/g).length,1);
  const stopped=once(second.proc,'close');
  second.proc.kill('SIGTERM');await stopped;
  // Windows에서 SIGTERM은 강제 종료라 exit 훅 실행을 기대하지 않습니다.
  if(process.platform!=='win32')assert.ok(!existsSync(join(env.DATA_DIR,'server.lock')));
});

test('앱 설정 누락 시 서버 생존과 운영 준비를 구분한다',async t=>{
  const {env,launch}=fixture(t);
  delete env.SPOON_CLIENT_ID;
  const base=await launch().url();
  assert.equal((await fetch(base+'/health')).status,200);
  assert.equal((await fetch(base+'/ready')).status,503);
});

test('이벤트 응답 헤더가 30초 동안 없으면 대기를 중단하고 재시도한다',async t=>{
  // 가상 시계로 시간 경계를 검사합니다. 운영 코드의 타이머 값은 바꾸지 않습니다.
  t.mock.timers.enable({apis:['setTimeout']});
  const store=new Store(':memory:');
  t.after(()=>store.db.close());
  store.create('12345','test');
  const spoon=new Spoon(store,new Engine(store),{TOKEN_KEY:randomBytes(32).toString('hex')});
  spoon.saveToken('12345',{access_token:'fake'});
  const stop=new AbortController();
  const opened=Promise.withResolvers();
  let attempts=0;
  t.mock.method(globalThis,'fetch',async(url,{signal})=>{
    // 첫 시도에서는 헤더를 주지 않고, 두 번째 시도에서는 테스트를 종료합니다.
    if(++attempts===2){stop.abort();return new Response(null,{status:404});}
    opened.resolve(signal);
    return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
  });
  const task=spoon.loop('12345',stop);
  const first=await opened.promise;
  t.mock.timers.tick(29999);
  assert.equal(first.aborted,false);
  t.mock.timers.tick(1);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(first.aborted,true);
  assert.equal(spoon.phases.get('12345').phase,'retrying');
  t.mock.timers.tick(5000);
  await task;
  assert.equal(attempts,2);
});

test('내부 서버가 연속 세 번 응답하지 않을 때만 한 번 종료한다',async()=>{
  const {makeProbe}=await import('../oracle-supervisor.mjs');
  // 일시 장애 뒤 성공하면 누적 횟수를 초기화하고, 네트워크 예외도 실패로 셉니다.
  let count=0;
  const results=[false,false,true,false,false,null,false];
  const tick=makeProbe(async()=>{
    const value=results.shift();
    if(value===null)throw Error('timeout');
    return value;
  },()=>count++);
  for(let i=0;i<5;i++)await tick();
  assert.equal(count,0);
  await tick();
  await tick();
  assert.equal(count,1);
  assert.equal(results.length,1);
});

test('복원 모드에서 DB가 사라지면 새 DB를 만들지 않는다',async t=>{
  const {env,launch}=fixture(t);
  env.REQUIRE_EXISTING_DB='1';
  const server=launch();
  assert.equal((await once(server.proc,'close'))[0],1);
  assert.match(server.log(),/복원한 studio.sqlite/);
  assert.equal(existsSync(join(env.DATA_DIR,'studio.sqlite')),false);
});
