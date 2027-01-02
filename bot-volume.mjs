// 봇 말수 관리: "봇이 너무 말이 많다"를 숫자로 보고, 한 시간에 말하는 양에 상한을 걸 수 있게 합니다. 월말 킵 초기화 임박 알림도 여기에 있습니다.
//
// 쓰이는 곳
//   · !봇통계 (DJ)        → botStats() + statsText()   최근 1시간·24시간 동안 봇이 몇 번 말했는지 종류별로
//   · !봇상한 N|끄기|상태 (DJ) → r.botCap 저장. 시간당 상한을 넘으면 "선택적인 발언"만 멈춥니다
//   · outbox.mjs enqueue    → 먼저 말 걸기·입장 환영·채팅 레이스 알림 같은 선택적 문장은 상한이 차면 쌓지 않음
//   · core.mjs naturalReply → 봇을 부르지 않은 평범한 말에 대한 대답도 상한이 차면 건너뜀
//   · core.mjs !킵          → 말일 3일 전부터 "곧 초기화" 경고 (keepResetWarning)
//
// 원칙: 상한이 차도 "명령어(!) 답변"과 "봇을 직접 부른 말(봇아~)"에는 계속 답합니다. 청취자가 무시당했다고 느끼지 않도록
//       후원 감사·복권·퀴즈 결과 같은 중요한 안내도 막지 않습니다. 센 것은 오직 "먼저 하는 말·끼어드는 말"입니다.
// 자료: 새로 저장하는 것은 r.botCap(숫자, 0이면 없음) 하나뿐이고, 통계는 이미 있는 outbox 표(봇 발언 기록)에서 셉니다. (7일 지나면 자동 정리됨)

/** 상한으로 정할 수 있는 범위(시간당 개수). 너무 작으면 봇이 사실상 멈춰서 5개부터. */
// BOT_CAP_MIN/MAX: !봇상한 N 에서 허용하는 N(시간당 발언 수)의 범위. 범위 밖 값 검사는 호출하는 쪽(core.mjs)에서 합니다.
export const BOT_CAP_MIN=5;
export const BOT_CAP_MAX=500;

/** 상한이 차면 멈추는 "선택적" 발언의 outbox 키 접두어: 먼저 말 걸기·입장 환영·채팅 레이스 돌파/1위·애청지수 알림·신규 청취자 안내(guide:). */
// outbox event_key 는 '접두어:고유값' 형태입니다. 새로운 '먼저 하는 말'을 만들었다면 그 접두어를 여기에 추가해야 시간당 상한과 조용 모드가 적용됩니다(추가하지 않으면 '답변'으로 취급되어 상한을 우회합니다).
const OPTIONAL_PREFIXES=['chat-opener:','presence:','chat-race:','chat-leader:','affinity-notice:','guide:'];

/**
 * 조용 모드(!조용 on)에서 "내보내지 않고 쌓아 두기만" 하는 발언의 outbox 키 접두어.
 * 먼저 하는 말(선택적 발언 전부) + 후원 감사·보상·목표·대결 종료 알림. 봇을 직접 부른 대답·명령어 답변·타이머·봇 켜기/끄기 확인은 포함하지 않습니다.
 * 왜 필요한가: 예전에는 쌓아 두기만 하고 "보내기 시작" 호출만 건너뛰었습니다. 그런데 나중에 누가 봇을 불러 답이 나갈 때 대기열을 한꺼번에 비우면서
 * 쌓여 있던 환영·후원 인사까지 같이 나가, 조용 모드인데도 봇이 계속 말하는 것처럼 보였습니다(Outbox.flush 의 allow 조건으로 막음).
 */
// 주의: 이 목록은 OPTIONAL_PREFIXES 를 포함합니다(펼침 연산자). 여기에만 있고 선택적 목록에는 없는 접두어(후원·목표·대결 종료)는 조용 모드에서 보류되지만 시간당 상한에는 걸리지 않습니다.
const QUIET_HELD_PREFIXES=[...OPTIONAL_PREFIXES,'donation:','donation-reward:','donation-tickets:','wheel-grant:','goal:','battle-end:'];

/** 조용 모드에서 이 키의 발언은 보류해야 하는가? (true 면 대기열에 남겨 두고 보내지 않음) */
// 사용처: spoon.mjs 의 kickOutbox 가 Outbox.flush 의 allow 조건으로 넘깁니다. 조용 모드에서는 이 함수가 true 인 행을 보내지 않고 pending 으로 남깁니다(10분이 지나면 flush 가 만료 처리하므로 조용 모드를 오래 켜 두면 사라집니다).
export function isQuietHeldKey(key){
  const k=String(key||'');
  return QUIET_HELD_PREFIXES.some(p=>k.startsWith(p));
}

/** 이 outbox 키의 발언이 "선택적"(상한이 차면 건너뛰어도 되는 것)인가? */
// 사용처: outbox.mjs enqueue (상한이 차면 아예 쌓지 않음), core.mjs naturalReply 등. 키가 null/undefined 여도 빈 문자열로 취급해 false 를 돌려줍니다.
export function isOptionalKey(key){
  const k=String(key||'');
  return OPTIONAL_PREFIXES.some(p=>k.startsWith(p));
}

/** 발언 종류: 'opener'(먼저 말 걸기) · 'notice'(환영·알림·타이머·대결 종료·생일) · 'reply'(명령어·대화 답변). */
// 통계용 분류입니다. 'notice' = 선택적 발언 + 타이머·대결 종료·생일·봇 전원 알림, 'reply' = 그 외 모두(명령어·대화·후원 감사 등). 접두어를 알 수 없는 새 키는 'reply' 로 셉니다.
export function kindOfKey(key){
  const k=String(key||'');
  if(k.startsWith('chat-opener:'))return 'opener';
  if(isOptionalKey(k)||/^(timer|battle-end|birthday|bot-power):/.test(k))return 'notice';
  return 'reply';
}

/**
 * 최근 1시간·24시간 동안 봇이 한 발언 수를 종류별로 셉니다. (취소·실패·만료는 제외 — 실제로 나갔거나 나갈 예정인 것만)
 * 반환: {hour:{total,reply,opener,notice}, day:{total,reply,opener,notice}}
 */
// SQL 조건: 이 방의 최근 24시간(86400000ms) 행 중 status 가 pending·sending·sent·uncertain 인 것만 셉니다(failed·expired·cancelled 는 실제로 말하지 않았으므로 제외).
// 1시간 구간(3600000ms)은 24시간 목록 안에서 created 값으로 다시 나눕니다 - 즉 한 번의 DB 조회로 둘 다 계산합니다.
export function botStats(db,room,now=Date.now()){
  const rows=db.prepare("SELECT event_key,created FROM outbox WHERE room=? AND created>=? AND status IN ('pending','sending','sent','uncertain')").all(room,now-86400000);
  const blank=()=>({total:0,reply:0,opener:0,notice:0});
  const hour=blank(),day=blank();
  for(const row of rows){
    const kind=kindOfKey(row.event_key);
    day.total++;day[kind]++;
    if(row.created>=now-3600000){hour.total++;hour[kind]++;}
  }
  return {hour,day};
}

/** 최근 1시간 발언 수. 상한 비교용으로 가볍게 셉니다. */
// 시간당 상한 판정(capReached)에 쓰입니다. botStats 와 같은 status 조건이어야 통계와 상한이 어긋나지 않습니다.
export function sentLastHour(db,room,now=Date.now()){
  return db.prepare("SELECT COUNT(*) AS n FROM outbox WHERE room=? AND created>=? AND status IN ('pending','sending','sent','uncertain')").get(room,now-3600000).n;
}

/** 시간당 상한에 도달했는가? r=방 상태(r.id, r.botCap). 상한이 없으면(0·미설정) 항상 false. */
// Number(r?.botCap)||0: 저장된 값이 문자열·undefined·NaN 이어도 0(상한 없음)으로 안전하게 처리합니다. >= 이므로 N 개를 말하면 그 다음 선택적 발언부터 막힙니다.
export function capReached(db,r,now=Date.now()){
  const cap=Number(r?.botCap)||0;
  return cap>0&&!!r?.id&&sentLastHour(db,r.id,now)>=cap;
}

/** !봇통계 한 줄. 예) "📊 봇 발언 · 최근 1시간 23개(답변 15·먼저 말 걸기 4·안내 4) · 24시간 210개 · 시간당 상한 없음" */
// 채팅 한 줄 문구를 만드는 순수 함수(길이는 짧아서 별도 자르기 없음).
export function statsText(stats,cap=0){
  const {hour:h,day:d}=stats;
  return `📊 봇 발언 · 최근 1시간 ${h.total}개(답변 ${h.reply}·먼저 말 걸기 ${h.opener}·안내 ${h.notice}) · 24시간 ${d.total}개 · 시간당 상한 ${cap>0?cap+'개':'없음'}`;
}

/** 말일까지 남은 날 수(한국 시간 기준). 말일 당일이면 0, 하루 전이면 1. 예) 12월 29일 → 2 */
// 한국 시간(UTC+9, 9*3600000ms)으로 옮겨 UTC 메서드로 읽는 방식입니다(서버 시간대와 무관). Date.UTC(년, 다음 달, 0) = 이번 달 마지막 날.
export function daysUntilMonthEnd(now=Date.now()){
  const d=new Date(now+9*3600000);
  const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();
  return last-d.getUTCDate();
}

/** 킵 초기화 임박 경고. 말일 3일 전부터만 문구를 돌려주고, 그 전에는 빈 문자열입니다. */
// !킵 답변 뒤에 덧붙이는 경고. 3일 이내(0~3)일 때만 문구가 있고, 0 이면 '오늘 밤', 그 외에는 'N일 뒤'로 말합니다. 빈 문자열이면 호출 쪽에서 아무것도 붙이지 않습니다.
export function keepResetWarning(now=Date.now()){
  const n=daysUntilMonthEnd(now);
  if(n>3)return '';
  return n===0?'⏰ 오늘 밤 12시에 킵이 모두 초기화돼요! 지금 쓰세요'
    :`⏰ ${n}일 뒤 말일 밤 12시에 킵이 모두 초기화돼요! 미리 쓰세요`;
}

/**
 * 상한 추천: 지난 24시간 중 "가장 바빴던 1시간"의 발언 수(peak)를 기준으로, 그보다 약간 낮은 값(약 70%, 5 단위 올림)을 권합니다.
 * "평소엔 안 막히고 폭주할 때만 걸리는" 정도를 노린 값입니다. 기록이 거의 없으면 기본 20개를 권합니다.
 * 반환: {peak, cap}  (cap 은 BOT_CAP_MIN~BOT_CAP_MAX 안)
 */
// 구간 나누기: 현재 시각 기준으로 '1시간 전/2시간 전/...' 슬롯(slot 0 = 지금부터 1시간 전까지)으로 세므로 정각 기준이 아닙니다. peak = 가장 많이 말한 슬롯의 발언 수.
// cap 계산: peak<10 이면 데이터 부족으로 기본 20. 아니면 peak 의 70% 를 5 단위로 올림하고 BOT_CAP_MIN~BOT_CAP_MAX 로 제한합니다.
export function recommendCap(db,room,now=Date.now()){
  const rows=db.prepare("SELECT created FROM outbox WHERE room=? AND created>=? AND status IN ('pending','sending','sent','uncertain')").all(room,now-86400000);
  const perHour=new Map();
  for(const {created} of rows){const slot=Math.floor((now-created)/3600000);perHour.set(slot,(perHour.get(slot)||0)+1);}
  const peak=Math.max(0,...perHour.values());
  const cap=peak<10?20:Math.min(BOT_CAP_MAX,Math.max(BOT_CAP_MIN,Math.ceil(peak*0.7/5)*5));
  return {peak,cap};
}

/** !봇상한 추천 답변. 예) "💡 추천 상한: 시간당 35개 (지난 24시간 가장 바쁜 1시간에 48개 말함). 적용: !봇상한 35" */
// peak<10 이면 '기록이 적다'는 문구, 아니면 실제 peak 를 알려 주는 문구. 두 경우 모두 바로 복사해 쓸 수 있도록 '!봇상한 N' 명령을 포함합니다.
export function recommendText({peak,cap}){
  return peak<10
    ?`💡 아직 기록이 적어서 기본값을 권해요: 시간당 ${cap}개. 적용: !봇상한 ${cap}`
    :`💡 추천 상한: 시간당 ${cap}개 (지난 24시간 가장 바쁜 1시간에 ${peak}개 말함). 적용: !봇상한 ${cap}`;
}
