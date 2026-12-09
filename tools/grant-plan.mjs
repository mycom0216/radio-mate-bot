// 운영자용 플랜 부여 도구: 서버의 POST /api/operator/plan 을 대신 호출해 줍니다. (curl 을 직접 쓰기 번거로울 때)
//
// 사용법 (PowerShell):
//   $env:OPERATOR_TOKEN='서버에 설정한 토큰'; node tools/grant-plan.mjs https://서버주소 방ID pro 30
//   node tools/grant-plan.mjs https://서버주소 방ID pro          ← 기간 비우면 무기한
//   node tools/grant-plan.mjs https://서버주소 방ID free         ← 해제
//   node tools/grant-plan.mjs list https://서버주소               ← 모든 방의 플랜·만료 목록(만료 임박 순)
//
// 토큰은 환경변수로만 받습니다(명령줄에 쓰면 기록에 남을 수 있어서). 화면과 오류 메시지에 토큰을 출력하지 않습니다.

/** 명령줄 인자를 검사해 {url, room, plan, days} 로 만듭니다. 잘못되면 사용법 오류를 던집니다. */
export function parseArgs(argv){
  if(argv[0]==='list'){
    if(!/^https?:\/\//.test(argv[1]||''))throw Error('사용법: node tools/grant-plan.mjs list <서버주소>');
    return {list:true,url:argv[1].replace(/\/$/,'')};
  }
  const [url,room,plan,daysText]=argv;
  const usage='사용법: node tools/grant-plan.mjs <서버주소> <방ID> <pro|free> [일수]  (토큰은 환경변수 OPERATOR_TOKEN)';
  if(!url||!room||!['pro','free'].includes(plan))throw Error(usage);
  if(!/^https?:\/\//.test(url))throw Error('서버주소는 http:// 또는 https:// 로 시작해야 해요.');
  let days=null;
  if(daysText!==undefined){
    days=Number(daysText);
    if(!Number.isInteger(days)||days<1)throw Error('일수는 1 이상의 정수여야 해요. 무기한은 일수를 비우세요.');
  }
  return {url:url.replace(/\/$/,''),room,plan,days};
}

/** 한 번 호출하고 결과 문장을 돌려줍니다. fetchImpl 은 테스트에서 바꿔 끼웁니다. */
export async function grant({url,room,plan,days},token,fetchImpl=fetch){
  if(!token||token.length<24)throw Error('환경변수 OPERATOR_TOKEN(24자 이상)이 필요해요.');
  const res=await fetchImpl(url+'/api/operator/plan',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({room,plan,...(days?{days}:{})})});
  const body=await res.json().catch(()=>({}));
  if(!res.ok)throw Error(`실패(${res.status}): ${body.error||'알 수 없는 오류'}`);
  if(body.plan==='free')return `${room}: 무료로 바꿨어요.`;
  return `${room}: 프로 ${body.until?new Date(body.until+9*3600000).toISOString().slice(0,10)+'까지':'무기한'}`;
}

/** 모든 방 목록을 사람이 읽는 여러 줄 문장으로 돌려줍니다. 예) "r1 · 홍길동 · 프로 2027-01-08까지(7일 남음)" */
export async function listRooms({url},token,fetchImpl=fetch){
  if(!token||token.length<24)throw Error('환경변수 OPERATOR_TOKEN(24자 이상)이 필요해요.');
  const res=await fetchImpl(url+'/api/operator/plans',{headers:{Authorization:'Bearer '+token}});
  const body=await res.json().catch(()=>({}));
  if(!res.ok)throw Error(`실패(${res.status}): ${body.error||'알 수 없는 오류'}`);
  const day=ms=>new Date(ms+9*3600000).toISOString().slice(0,10);
  const lines=body.rooms.map(x=>`${x.room} · ${x.name||'(이름 없음)'} · `+(x.plan==='pro'?`프로 ${x.until?day(x.until)+'까지('+x.daysLeft+'일 남음)':'무기한'}`:`무료${x.trialUsed?' (체험 사용함)':''}`));
  return [`잠금 ${body.enforced?'켜짐':'꺼짐'} · 방 ${body.rooms.length}개`,...lines].join('\n');
}

// 직접 실행했을 때만 동작합니다(테스트에서 import 할 땐 실행 안 됨).
if(process.argv[1]?.endsWith('grant-plan.mjs')){
  try{const args=parseArgs(process.argv.slice(2)),token=process.env.OPERATOR_TOKEN||'';console.log(args.list?await listRooms(args,token):await grant(args,token));}
  catch(e){console.error(e.message);process.exitCode=1;}
}
