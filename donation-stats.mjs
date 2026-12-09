// 이번 방송 후원 합계: 스푼 공식 API `GET /v1/live/donations`(권한 donations.read)로 "지금 방송"의 후원 내역을 읽어 요약합니다.
// 참고 문서: https://developers.spooncast.net/docs/api-reference/donations/
//
// 문서에서 확인한 사실(코드가 이에 맞춰져 있음)
//   · 현재 방송만 조회됩니다(지난 방송은 못 읽음). 방송 중이 아니면 404(OAPI_MNGR_0301)이고 이는 오류가 아니라 "상태"입니다.
//   · 한 번에 최대 30건, 최신순. 응답의 nextCursor 를 그대로 다음 요청 cursor 에 넣고, null 이면 마지막 쪽입니다(null 을 cursor 로 보내면 안 됨).
//   · 항목: user.id(암호화된 식별자) · user.nickname(바뀔 수 있고 중복 가능 → 식별자로 쓰지 않음) · stickerName(스티커 이름, 이벤트 스트림엔 없음) · amount(이미 곱해진 총 스푼) · time(ISO UTC).
//   · 오류: 400 OAPI_MNGR_0103(잘못된 cursor) · 401(토큰) · 403(권한 없음) · 404(방송 아님) · 502 OAPI_MNGR_2302(방송 서버 오류) · 429(호출 한도, 본문 없음).
//
// 권한 donations.read 는 "추가 권한"이라 기본으로는 요청하지 않습니다. 개발자센터에서 승인받은 뒤 서버 환경변수 SPOON_EXTRA_SCOPES 에 넣고(bot-follow.mjs),
// DJ가 스푼을 다시 연결해야 합니다. 권한이 없으면 아래 NO_SCOPE_MESSAGE 로 안내합니다.
//
// 쓰이는 곳: spoon.mjs donationSummary() → server.mjs GET /api/donation-summary → 관리 화면 기록 탭 "이번 방송 후원" 카드.
// 개인정보: 요약에는 닉네임·금액만 담고, 암호화 식별자(user.id)는 집계에만 쓰고 내보내지 않습니다.

/** 한 번에 읽을 최대 쪽 수(쪽당 30건 → 최대 3000건). 넘으면 truncated 로 표시합니다. */
export const MAX_PAGES=100;

/** 권한이 없을 때 DJ·운영자에게 보여 줄 안내. */
export const NO_SCOPE_MESSAGE='후원 합계를 보려면 donations.read 권한이 필요해요. 운영자가 스푼 개발자센터에서 권한을 승인받아 SPOON_EXTRA_SCOPES=donations.read 를 설정한 뒤, 스푼을 다시 연결해 주세요.';

/** HTTP 상태를 사람이 읽는 오류 문장으로. 404 는 "방송 중이 아님"으로 따로 구분하려고 notLive 표시를 붙입니다. */
function failure(status){
  if(status===404)return Object.assign(Error('지금 방송 중이 아니에요. 방송을 시작하면 이번 방송 후원을 볼 수 있어요.'),{notLive:true});
  if(status===401)return Error('스푼 연결이 만료됐어요. 스푼을 다시 연결해 주세요.');
  if(status===403)return Error(NO_SCOPE_MESSAGE);
  if(status===429)return Error('스푼 호출 한도에 걸렸어요. 잠시 뒤에 다시 시도해 주세요.');
  if(status===502)return Error('스푼 방송 서버가 잠시 불안정해요. 잠시 뒤에 다시 시도해 주세요.');
  return Error(`후원 내역을 읽지 못했어요 (${status}).`);
}

/**
 * 현재 방송의 후원을 모두 읽어 한 배열로 돌려줍니다.
 * @param {{base:string, token:string, fetchImpl?:Function}} o  base 는 예) https://kr-openapi.spooncast.net
 * @returns {Promise<{donations:object[], truncated:boolean}>}
 * 보호 장치: cursor 가 같은 값으로 되풀이되면(순환) 중단하고, MAX_PAGES 를 넘으면 truncated=true 로 멈춥니다.
 */
export async function fetchAllDonations({base,token,fetchImpl=fetch}){
  const donations=[],seen=new Set();let cursor=null,truncated=false;
  for(let page=0;;page++){
    if(page>=MAX_PAGES){truncated=true;break;}
    const url=new URL(base+'/v1/live/donations');if(cursor)url.searchParams.set('cursor',cursor);
    const res=await fetchImpl(url,{headers:{Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(10000)});
    if(!res.ok)throw failure(res.status);
    const body=await res.json();
    if(!Array.isArray(body.donations)||body.nextCursor!==null&&typeof body.nextCursor!=='string')throw Error('후원 응답 형식을 확인하지 못했어요.');
    donations.push(...body.donations);
    cursor=body.nextCursor;
    if(cursor===null)break;
    if(seen.has(cursor)){truncated=true;break;}   // 같은 cursor 가 또 오면 무한 반복이므로 중단
    seen.add(cursor);
  }
  return {donations,truncated};
}

/**
 * 후원 목록을 요약합니다.
 * 반환: {total, count, donors:[{name,amount,count}], stickers:[{name,amount,count}], first, last}
 *   · donors 는 user.id 기준으로 합산(닉네임은 가장 최근 값), 금액순 상위 limit 명
 *   · stickers 는 stickerName 별 합계, 금액순 상위 limit 개
 *   · first/last = 가장 이른/늦은 후원 시각(ISO 문자열), 없으면 null
 * 형식이 이상한 항목(금액이 숫자가 아님 등)은 건너뜁니다.
 */
export function summarizeDonations(donations,{limit=5}={}){
  let total=0,count=0,first=null,last=null;
  const donors=new Map(),stickers=new Map();
  for(const d of donations){
    const amount=Number(d?.amount);
    if(!Number.isFinite(amount)||amount<=0)continue;
    total+=amount;count++;
    // 목록은 최신순이므로 처음 만난 닉네임이 가장 최근 닉네임입니다.
    const id=String(d.user?.id??''),donor=donors.get(id)||{name:String(d.user?.nickname||'익명'),amount:0,count:0};
    donor.amount+=amount;donor.count++;donors.set(id,donor);
    const name=String(d.stickerName||'알 수 없음'),sticker=stickers.get(name)||{name,amount:0,count:0};
    sticker.amount+=amount;sticker.count++;stickers.set(name,sticker);
    const time=String(d.time||'');
    if(time&&(!first||time<first))first=time;
    if(time&&(!last||time>last))last=time;
  }
  const top=map=>[...map.values()].sort((a,b)=>b.amount-a.amount||b.count-a.count||a.name.localeCompare(b.name,'ko')).slice(0,limit);
  return {total,count,donors:top(donors),stickers:top(stickers),first,last};
}
