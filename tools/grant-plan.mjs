// 운영자용 플랜 부여 도구: 서버의 POST /api/operator/plan 을 대신 호출해 줍니다. (curl 을 직접 쓰기 번거로울 때)
//
// 사용법 (PowerShell):
//   $env:OPERATOR_TOKEN='서버에 설정한 토큰'; node tools/grant-plan.mjs https://서버주소 방ID pro 30
//   node tools/grant-plan.mjs https://서버주소 방ID pro          ← 기간 비우면 무기한
//   node tools/grant-plan.mjs https://서버주소 방ID free         ← 해제
//   node tools/grant-plan.mjs list https://서버주소               ← 모든 방의 플랜·만료 목록(만료 임박 순)
//
// 토큰은 환경변수로만 받습니다(명령줄에 쓰면 기록에 남을 수 있어서). 화면과 오류 메시지에 토큰을 출력하지 않습니다.
//
// [용어] Bearer 토큰: HTTP 요청 헤더 `Authorization: Bearer <토큰>` 으로 "나는 이 비밀 값을 아는 운영자"임을 증명하는 방식입니다.
// 이 파일의 함수 세 개(parseArgs / grant / listRooms)는 export 되어 있어 테스트에서 따로 불러 쓸 수 있고, 맨 아래 블록은 터미널에서 직접 실행했을 때만 동작합니다.
// 주의(부작용): 실제 서버에 요청을 보내 방의 플랜(pro/free)과 만료일을 바꿉니다(list 는 조회만).

/** 명령줄 인자를 검사해 {url, room, plan, days} 로 만듭니다. 잘못되면 사용법 오류를 던집니다. */
export function parseArgs(argv){
  // 첫 인자가 'list' 이면 목록 조회 모드: 서버 주소만 받고, 끝의 슬래시(/)는 제거해 나중에 주소를 이어 붙일 때 '//' 가 되지 않게 합니다.
  if(argv[0]==='list'){
    if(!/^https?:\/\//.test(argv[1]||''))throw Error('사용법: node tools/grant-plan.mjs list <서버주소>');
    return {list:true,url:argv[1].replace(/\/$/,'')};
  }
  // 부여 모드: 인자 순서는 <서버주소> <방ID> <pro|free> [일수]. 일수를 생략하면 days 는 null(= 무기한).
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
  // 토큰이 없거나 24자 미만이면 요청을 보내기 전에 중단합니다. 요청 본문은 JSON {room, plan, days?} 이며, days 가 있을 때만(0/null 이 아닐 때) 포함됩니다.
  if(!token||token.length<24)throw Error('환경변수 OPERATOR_TOKEN(24자 이상)이 필요해요.');
  const res=await fetchImpl(url+'/api/operator/plan',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({room,plan,...(days?{days}:{})})});
  // 응답이 JSON 이 아니어도 오류로 터지지 않게 빈 객체로 대체하고, HTTP 상태가 실패면 상태 코드와 서버가 준 오류 문구를 담아 던집니다.
  const body=await res.json().catch(()=>({}));
  if(!res.ok)throw Error(`실패(${res.status}): ${body.error||'알 수 없는 오류'}`);
  // 결과 문장: free 면 "무료로 바꿨어요", pro 면 만료일(until, 밀리초 시각)에 9시간(9*3600000ms)을 더해 한국 날짜 YYYY-MM-DD 로 표시. until 이 없으면 무기한.
  if(body.plan==='free')return `${room}: 무료로 바꿨어요.`;
  return `${room}: 프로 ${body.until?new Date(body.until+9*3600000).toISOString().slice(0,10)+'까지':'무기한'}`;
}

/** 모든 방 목록을 사람이 읽는 여러 줄 문장으로 돌려줍니다. 예) "r1 · 홍길동 · 프로 2027-01-08까지(7일 남음)" */
export async function listRooms({url},token,fetchImpl=fetch){
  if(!token||token.length<24)throw Error('환경변수 OPERATOR_TOKEN(24자 이상)이 필요해요.');
  const res=await fetchImpl(url+'/api/operator/plans',{headers:{Authorization:'Bearer '+token}});
  const body=await res.json().catch(()=>({}));
  if(!res.ok)throw Error(`실패(${res.status}): ${body.error||'알 수 없는 오류'}`);
  // day: 밀리초 시각을 한국(UTC+9) 날짜 문자열 YYYY-MM-DD 로 바꿉니다. 아래 lines 는 방마다 한 줄: 방ID · 이름 · 플랜(프로면 만료일과 남은 일수, 무료면 체험 사용 여부).
  const day=ms=>new Date(ms+9*3600000).toISOString().slice(0,10);
  const lines=body.rooms.map(x=>`${x.room} · ${x.name||'(이름 없음)'} · `+(x.plan==='pro'?`프로 ${x.until?day(x.until)+'까지('+x.daysLeft+'일 남음)':'무기한'}`:`무료${x.trialUsed?' (체험 사용함)':''}`));
  // 첫 줄에 "잠금 켜짐/꺼짐(서버의 플랜 제한 적용 여부로 보이는 enforced 값) · 방 개수"를 붙여 여러 줄 문자열로 합칩니다.
  return [`잠금 ${body.enforced?'켜짐':'꺼짐'} · 방 ${body.rooms.length}개`,...lines].join('\n');
}

// 직접 실행했을 때만 동작합니다(테스트에서 import 할 땐 실행 안 됨).
if(process.argv[1]?.endsWith('grant-plan.mjs')){
  // 인자를 해석하고 토큰은 환경변수에서만 읽어(없으면 빈 문자열 → grant/listRooms 가 오류), list 모드면 목록을, 아니면 플랜 부여를 실행해 결과를 출력합니다.
  // 오류는 메시지만 출력하고 종료 코드를 1(실패)로 둡니다(스택 트레이스·토큰 출력 없음).
  try{const args=parseArgs(process.argv.slice(2)),token=process.env.OPERATOR_TOKEN||'';console.log(args.list?await listRooms(args,token):await grant(args,token));}
  catch(e){console.error(e.message);process.exitCode=1;}
}
