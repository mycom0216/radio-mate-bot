// 공개 주소만 읽는다. 스푼 인증을 시작하거나 계정을 대신해 명령을 실행하지 않는다.
import {appendFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';

const origin='https://radiomate-mycom0216.gallanttamarind4.chatgpt.site';
const checks=[
  // 첫 호출은 재시도나 정적 대체가 없는 DB 준비 검사로 고정한다.
  ['/ready',200,async r=>(await r.json()).ready===true],
  ['/api/session',200,async r=>{
    const s=await r.json();
    return s.configured===true&&s.demo===false&&s.loggedIn===false&&
      r.headers.get('cache-control')?.includes('no-store');
  }],
  ['/start',200,async r=>{
    const markup=await r.text();
    return r.headers.get('x-radiomate-source')==='edge'&&
      markup.includes('id="invite-authorize"')&&markup.includes('data-player');
  }],
  ['/midnight-signal.mp3',206,async r=>r.headers.get('content-type')==='audio/mpeg'&&
    /^bytes 0-31\/[1-9]\d*$/.test(r.headers.get('content-range'))&&(await r.arrayBuffer()).byteLength===32,
    {Range:'bytes=0-31'}]
];

async function sample([path,expected,validate,headers],fetcher){
  const start=performance.now();
  let status='network',ok=false,retries=0;
  try{
    const r=await fetcher(origin+path,{headers,redirect:'manual',signal:AbortSignal.timeout(20000),cache:'no-store'});
    status=r.status;
    retries=Number(r.headers.get('x-radiomate-retries'))||0;
    if(status===expected)ok=Boolean(await validate(r));
    else await r.body?.cancel();
  }catch(e){
    if(e?.name==='TimeoutError')status='timeout';
  }
  // 응답 본문, 인증 값, 쿠키와 리디렉션 주소는 어떤 경우에도 내보내지 않는다.
  return {path,status,ok,retries,ms:Math.round(performance.now()-start)};
}

export async function probe(fetcher=fetch,wait=delay){
  const at=new Date().toISOString();
  const rows=[];
  for(const entry of checks){
    const first=await sample(entry,fetcher);
    let second=null;
    if(!first.ok){
      await wait(5000);
      second=await sample(entry,fetcher);
    }
    rows.push({first,second});
  }
  const result=rows.some(r=>r.second&&!r.second.ok)?'failed':
    rows.some(r=>r.second||r.first.retries)?'recovered':'passed';
  return {at,result,rows};
}

export function report({at,result,rows}){
  const detail=r=>r?`${r.status} / ${r.ms} ms / ${r.ok?'통과':'실패'}`:'—';
  return [
    '## 라디오메이트봇 운영 검사',at+' · '+result,'',
    '| 경로 | 첫 요청 | 5초 뒤 재검사 | 게이트웨이 재시도 |',
    '| --- | --- | --- | --- |',
    ...rows.map(({first,second})=>`| ${first.path} | ${detail(first)} | ${detail(second)} | ${first.retries+(second?.retries||0)} |`),
    '','응답 시간만으로 절전 여부를 판정하지 않습니다. 방송 채팅과 DJ 계정 인증은 검사하지 않습니다.',''
  ].join('\n');
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const result=await probe();
  const summary=report(result);
  console.log(summary);
  if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary);
  if(process.env.GITHUB_OUTPUT)appendFileSync(process.env.GITHUB_OUTPUT,'result='+result.result+'\n');
  if(result.result==='failed')process.exitCode=1;
}
