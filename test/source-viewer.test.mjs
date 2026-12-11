// source-viewer.mjs(소스코드 보기: 안전하게 읽기 전용으로 보여 주기) 단위 테스트 + 실제 서버 경로 확인.
// 읽는 법: test('설명', () => { ... }) 한 덩어리가 "확인 하나"예요. assert.* 가 하나라도 틀리면 그 테스트가 실패합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {SourceViewer,hasSecret,groupOf,DENY_NAME,MAX_FILE_BYTES,CACHE_MS,ALLOWED_EXT} from '../source-viewer.mjs';

// 임시 폴더에 가짜 프로젝트를 만들어요. files: {경로: 내용}. tracked 는 "git 에 올라간 파일"인 척하는 목록이에요.
function project(files){
  const root=mkdtempSync(join(tmpdir(),'source-viewer-'));
  for(const [path,text] of Object.entries(files)){
    const parts=path.split('/');if(parts.length>1)mkdirSync(join(root,...parts.slice(0,-1)),{recursive:true});
    writeFileSync(join(root,...parts),text);
  }
  return {root,tracked:()=>Object.keys(files),done:()=>rmSync(root,{recursive:true,force:true})};
}

test('비밀값 모양 검사: 키·토큰·개인 키·코드에 박은 비밀은 잡고, 평범한 코드는 통과', () => {
  assert.ok(hasSecret('const key="sk-abcdefghijklmnopqrstuvwx";'));
  assert.ok(hasSecret('ghp_abcdefghijklmnopqrstuvwxyz0123'));
  assert.ok(hasSecret('AKIAABCDEFGHIJKLMNOP'));
  assert.ok(hasSecret('-----BEGIN RSA PRIVATE KEY-----'));
  assert.ok(hasSecret("const TOKEN = 'abcdefghijklmnopqrstuvwxyz012345';"));
  assert.ok(hasSecret('password: "aaaaaaaaaaaaaaaaaaaaaaaaaaaa"'));
  assert.ok(!hasSecret("const TOKEN = process.env.TOKEN;"));
  assert.ok(!hasSecret('token: "짧음"'));
  assert.ok(!hasSecret('// 비밀번호는 코드에 적지 마세요'));
});

test('이름 차단 규칙과 확장자 허용 목록', () => {
  for(const name of ['.env','.env.example','temporary.env','my-secret.mjs','credentials.json','server.pem','a.key','data.sqlite','x.db','id_rsa'])assert.ok(DENY_NAME.test(name),name);
  for(const name of ['core.mjs','app.js','style.css','README.md'])assert.ok(!DENY_NAME.test(name),name);
  assert.ok(ALLOWED_EXT.has('.mjs')&&!ALLOWED_EXT.has('.png')&&!ALLOWED_EXT.has('.pdf')&&!ALLOWED_EXT.has('.zip'));
});

test('묶음 이름: 위치에 따라 핵심 코드·화면·테스트·문서 등으로', () => {
  assert.equal(groupOf('core.mjs'),'핵심 코드');assert.equal(groupOf('README.md'),'문서');
  assert.equal(groupOf('public/app.js'),'화면(public)');assert.equal(groupOf('test/a.test.mjs'),'테스트');
  assert.equal(groupOf('docs/x.md'),'문서');assert.equal(groupOf('tools/t.mjs'),'도구');assert.equal(groupOf('extra/x.js'),'extra');
});

test('목록: git 에 올라간 코드 파일만 보이고, 비밀·제외 대상은 전부 빠진다', () => {
  const p=project({
    'core.mjs':'// 핵심\nexport const a=1;\n','public/app.js':'console.log(1)\n','test/a.test.mjs':'// t\n','docs/guide.md':'# 안내\n',
    '.env':'SECRET=1\n','deploy/temporary.env':'X=1\n','secret-notes.md':'비밀\n','node_modules/x/index.js':'1\n','data/db.json':'{}\n',
    'logo.png':'binary','leak.mjs':"const k='sk-abcdefghijklmnopqrstuvwxyz0123';\n",'.github/workflow.yml':'a: 1\n','huge.js':'a'.repeat(MAX_FILE_BYTES+1),
    'docs/deliverables/x.md':'큰 산출물\n','a/b/c/d/e/deep.js':'1\n',
  });
  try{
    const viewer=new SourceViewer({root:p.root,tracked:p.tracked});
    const {files,totalFiles,totalLines}=viewer.list();
    assert.deepEqual(files.map(f=>f.path),['core.mjs','public/app.js','docs/guide.md','test/a.test.mjs']);
    assert.equal(totalFiles,4);assert.equal(totalLines,files.reduce((sum,f)=>sum+f.lines,0));
    assert.equal(files[0].group,'핵심 코드');assert.equal(files[0].lines,3);
  }finally{p.done();}
});

test('읽기: 목록에 있는 파일만 읽고, 경로 조작·비밀 파일·절대 경로는 거절한다', () => {
  const p=project({'core.mjs':'export const a=1;\n','.env':'SECRET=1\n','data/x.json':'{}\n'});
  try{
    const viewer=new SourceViewer({root:p.root,tracked:()=>['core.mjs','.env','data/x.json','../outside.mjs']});
    assert.equal(viewer.read('core.mjs').text,'export const a=1;\n');
    assert.equal(viewer.read('core.mjs').lines,2);
    for(const bad of ['.env','data/x.json','../outside.mjs','../../etc/passwd','/etc/passwd','C:\\Windows\\win.ini','core.mjs\0','','missing.mjs',null,undefined,'core.mjs/../.env'])assert.equal(viewer.read(bad),null,String(bad));
  }finally{p.done();}
});

test('캐시: 60초 안에는 목록을 다시 만들지 않고, 지나면 새로 만든다. 읽는 순간 비밀이 생기면 거절한다', () => {
  const p=project({'a.mjs':'1\n'});
  let now=1000,scans=0;
  try{
    const viewer=new SourceViewer({root:p.root,now:()=>now,tracked:()=>{scans++;return ['a.mjs'];}});
    viewer.list();viewer.list();viewer.read('a.mjs');assert.equal(scans,1);
    now+=CACHE_MS-1;viewer.list();assert.equal(scans,1);
    now+=1;viewer.list();assert.equal(scans,2);
    // 목록 캐시 뒤에 파일에 비밀이 들어가도 읽을 때 다시 검사해서 막는다.
    writeFileSync(join(p.root,'a.mjs'),"const k='sk-abcdefghijklmnopqrstuvwxyz0123';\n");
    assert.equal(viewer.read('a.mjs'),null);
  }finally{p.done();}
});

test('git 을 못 쓰는 곳에서는 목록이 비어 있다(안전한 실패)', () => {
  const p=project({'core.mjs':'1\n'});
  try{assert.equal(new SourceViewer({root:p.root}).list().totalFiles,0);}finally{p.done();}   // 임시 폴더는 git 저장소가 아니라서 빈 목록
});

// ───── 실제 서버 경로 ─────
test('서버: /source 페이지와 /api/source/* 가 읽기 전용으로 동작하고 비밀 경로는 404, 너무 잦은 요청은 429', { timeout: 60000 }, async () => {
  const data=mkdtempSync(join(tmpdir(),'source-route-'));
  const proc=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,HOST:'127.0.0.1',PORT:'0',DATA_DIR:data,NODE_ENV:'development',PUBLIC_URL:'http://localhost:4310',SPOON_CLIENT_ID:'test',SPOON_CLIENT_SECRET:'test',TOKEN_KEY:'ab'.repeat(32)},stdio:['ignore','pipe','pipe']});
  try{
    const origin=await new Promise((resolve,reject)=>{let out='';const timer=setTimeout(()=>reject(Error('서버 시작 시간 초과')),15000);proc.stdout.on('data',c=>{out+=c;const m=out.match(/http:\/\/127\.0\.0\.1:\d+/);if(m){clearTimeout(timer);resolve(m[0]);}});proc.on('exit',code=>reject(Error('server exited '+code)));});
    // 페이지와 스크립트
    let res=await fetch(origin+'/source');assert.equal(res.status,200);assert.match(await res.text(),/라디오메이트 소스코드/u);
    res=await fetch(origin+'/source.mjs');assert.equal(res.status,200);assert.match(res.headers.get('content-type'),/javascript/u);
    // 목록
    res=await fetch(origin+'/api/source/tree');assert.equal(res.status,200);
    const tree=await res.json();const paths=tree.files.map(f=>f.path);
    assert.ok(tree.totalFiles>50&&paths.includes('core.mjs')&&paths.includes('public/app.js'));
    for(const path of paths){assert.ok(!/(^|\/)\./u.test(path)&&!DENY_NAME.test(path.split('/').at(-1)),path);}
    // 파일 읽기
    res=await fetch(origin+'/api/source/file?path='+encodeURIComponent('core.mjs'));assert.equal(res.status,200);
    const file=await res.json();assert.equal(file.path,'core.mjs');assert.match(file.text,/class Engine/u);
    // 비밀·경로 조작은 404
    for(const bad of ['.env','deploy/temporary.env','../package.json','data/rooms.json','/etc/passwd','..%2f..%2fetc%2fpasswd']){
      res=await fetch(origin+'/api/source/file?path='+(bad.includes('%')?bad:encodeURIComponent(bad)));assert.equal(res.status,404,bad);await res.text();
    }
    res=await fetch(origin+'/api/source/file');assert.equal(res.status,404);await res.text();
    // 읽기 전용: POST 는 이 경로로 처리되지 않는다.
    res=await fetch(origin+'/api/source/tree',{method:'POST',body:'{}'});assert.notEqual(res.status,200);await res.text();
    // 한 IP 가 1분에 120번을 넘으면 429
    let limited=false;for(let i=0;i<130&&!limited;i++){const r=await fetch(origin+'/api/source/tree');await r.arrayBuffer();if(r.status===429)limited=true;}
    assert.ok(limited,'요청 제한(429)이 걸려야 합니다');
  }finally{
    // 서버가 완전히 끝난 뒤에 임시 폴더를 지워요(Windows 는 열려 있는 파일을 지우지 못해 EPERM 이 나요). 지우기에 실패해도 테스트 결과에는 영향 없어요.
    if(proc.exitCode===null){const closed=new Promise(resolve=>proc.once('exit',resolve));proc.kill();await closed;}
    try{rmSync(data,{recursive:true,force:true,maxRetries:5,retryDelay:200});}catch{/* 임시 폴더는 나중에 운영체제가 정리해요 */}
  }
});

test('core: !소스 는 누구나 쓸 수 있고 GitHub 주소를 알려 준다', async () => {
  const {Engine,Store}=await import('../core.mjs');
  const store=new Store();store.create('a','A');
  const engine=new Engine(store,{now:()=>new Date('2026-12-10T03:00:00Z'),int:a=>a});
  const text=engine.handle('a',{id:'e1',user:{id:'u1',nickname:'민지'},message:'!소스',isDj:false}).text;
  assert.match(text,/github\.com\/mycom0216\/radio-mate-bot/u);assert.match(text,/\/source/u);
});
