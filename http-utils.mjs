// status가 붙은 Error를 만듭니다. 기본 400(잘못된 요청).
// [http-utils.mjs] HTTP 요청 처리용 작은 도우미.
// 주요 export: publicOrigin(PUBLIC_URL 검증), readBytes(원본 바이트 본문), readJSON(JSON 본문), parseRange(Range 헤더).
// 연결: server.mjs가 사용합니다.
// 알아둘 점: 본문 읽기는 content-length 선검사와 누적 크기 검사를 모두 해서 큰 요청을 거절(413)합니다. 오류에는 status 속성이 붙어 server.mjs가 그대로 HTTP 상태로 씁니다.
// invalid(message,status): 위 첫 줄 설명대로 status 속성이 붙은 Error를 만듭니다. server.mjs가 error.status를 HTTP 응답 코드로 사용합니다(기본 400).
function invalid(message,status=400){return Object.assign(Error(message),{status});}

// PUBLIC_URL 환경값을 검증해 origin(예: https://example.com)만 돌려줍니다. 경로·쿼리·계정정보가 있으면 거부하고, 운영 환경에서는 HTTPS를 강제합니다(OAuth 콜백·쿠키 보안의 기준 주소이기 때문).
export function publicOrigin(value,{production=false}={}){
  let url;try{url=new URL(value);}catch{throw Error('PUBLIC_URL에 올바른 접속 주소를 입력하세요.');}
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash||url.pathname!=='/')throw Error('PUBLIC_URL은 경로·쿼리·계정 정보 없는 http(s) 주소여야 합니다.');
  if(production&&url.protocol!=='https:')throw Error('운영 환경 PUBLIC_URL에는 HTTPS가 필요합니다.');
  return url.origin;
}

// 이미지처럼 JSON이 아닌 원본 바이트 본문을 읽습니다. limit(바이트)을 넘으면 413으로 거절합니다.
// 본문 크기 단위는 바이트. 기본 한도 8MiB. 클라이언트가 선언한 content-length가 한도를 넘으면 본문을 읽기 전에 바로 413으로 거절합니다.
export async function readBytes(req,{limit=8*1024*1024}={}){
  // content-length 헤더는 거짓일 수 있어(없거나 작게 선언) 아래 누적 크기 검사를 한 번 더 합니다. 숫자가 아니면(NaN) 이 선검사는 건너뜁니다.
  const declared=Number(req.headers?.['content-length']);
  if(Number.isFinite(declared)&&declared>limit)throw invalid('요청이 너무 큽니다.',413);
  const chunks=[];let size=0;
  // destroyOnReturn:false: 한도 초과로 중간에 throw 해도 요청 스트림을 닫지 않아야, 호출한 쪽이 진짜 413 응답을 보낼 수 있습니다. req.iterator가 없는 객체(테스트용 스트림)는 그대로 순회합니다.
  const iterator=req.iterator?req.iterator({destroyOnReturn:false}):req;
  for await(const chunk of iterator){
    const bytes=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);
    // 읽은 바이트를 누적하며 한도를 넘는 즉시 중단(전체를 메모리에 올리기 전에 차단).
    size+=bytes.length;if(size>limit)throw invalid('요청이 너무 큽니다.',413);
    chunks.push(bytes);
  }
  return Buffer.concat(chunks,size);
}

// JSON 본문 읽기. limit 기본 256000바이트. UTF-8이 아니거나 객체가 아니면(배열 포함) 400으로 거절합니다. 본문이 비어 있으면 {}를 돌려줍니다.
// JSON 요청 본문 읽기. 흐름은 readBytes와 같지만(선검사 + 누적 검사) 끝에서 UTF-8 엄격 디코딩과 JSON 파싱, 객체 검사를 추가로 합니다.
export async function readJSON(req,{limit=256000}={}){
  const declared=Number(req.headers?.['content-length']);
  if(Number.isFinite(declared)&&declared>limit)throw invalid('요청이 너무 큽니다.',413);
  const chunks=[];let size=0;
  // Keep the stream alive on rejection so the HTTP handler can return a real 413.
  const iterator=req.iterator?req.iterator({destroyOnReturn:false}):req;
  for await(const chunk of iterator){
    const bytes=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);
    size+=bytes.length;if(size>limit)throw invalid('요청이 너무 큽니다.',413);
    chunks.push(bytes);
  }
  // 본문이 비어 있으면 에러가 아니라 빈 객체로 취급합니다(본문 없는 POST 허용).
  if(!size)return {};
  let value;
  // fatal:true 이므로 잘못된 UTF-8 바이트가 있으면 대체 문자로 넘어가지 않고 예외 -> 400.
  try{value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,size)));}
  catch{throw invalid('올바른 UTF-8 JSON 요청이 필요합니다.');}
  // null, 숫자·문자열, 배열은 거절합니다(라우트들은 항상 객체 본문을 기대함).
  if(!value||typeof value!=='object'||Array.isArray(value))throw invalid('JSON 객체를 보내주세요.');
  return value;
}

// HTTP Range 헤더(예: "bytes=0-1023", "bytes=500-", "bytes=-500")를 해석해 {start,end}(끝 포함)를 돌려줍니다.
// 헤더가 없으면 null(전체), 올바르지 않거나 범위를 벗어나면 {invalid:true}를 돌려줍니다. 영상은 이 방식이 있어야 사파리(아이패드)에서 재생됩니다.
// size는 전체 파일 크기(바이트). 반환 end는 '포함' 인덱스입니다. 호출한 쪽은 invalid면 416 등으로 응답해야 합니다.
export function parseRange(header,size){
  if(header===undefined||header===null||header==='')return null;
  // 지원 형식: bytes=시작-끝 / bytes=시작- / bytes=-끝N(마지막 N바이트). 여러 범위(콤마)는 지원하지 않아 invalid 처리됩니다.
  const match=/^bytes=(\d*)-(\d*)$/.exec(String(header).trim());
  if(!match||(match[1]===''&&match[2]===''))return {invalid:true};
  let start,end;
  // 접미 범위(bytes=-N): 마지막 N바이트. N이 파일보다 크면 처음부터(0)로 보정합니다. N이 0 이하면 invalid.
  if(match[1]===''){const length=Number(match[2]);if(!(length>0))return {invalid:true};start=Math.max(0,size-length);end=size-1;}
  // 일반 범위: 끝이 비었으면 파일 끝까지, 끝이 파일 크기를 넘으면 파일 끝으로 보정합니다.
  else{start=Number(match[1]);end=match[2]===''?size-1:Math.min(Number(match[2]),size-1);}
  // 정수 범위를 벗어나거나, 시작>끝이거나, 시작이 파일 크기 이상이면(만족시킬 수 없는 범위) invalid.
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>end||start>=size)return {invalid:true};
  return {start,end};
}
