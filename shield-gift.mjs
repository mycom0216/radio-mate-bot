// ==============================================================================
// shield-gift.mjs : 실드 카운터(!실드) + 청취자끼리 PT 선물(!선물)
// ==============================================================================
// [실드] DJ가 방송 중 쌓아 두는 "실드"(벌칙 면제권 등) 개수. 누구나 !실드 로 보고, DJ만 +3 / -1 / 초기화.
//   방 상태: r.shield = {count, history:[{delta,count,by,at}]} (최근 20건 기록)
// [선물] "!선물 닉네임 100" - 내 PT를 다른 청취자에게 이체. 한 번 1~10,000PT, 하루(KST) 보낸 합계 최대 10,000PT.
//   사용자 상태: u.pt(보유 PT), u.giftDay(마지막 선물 KST 날짜), u.giftSent(그날 보낸 합계)
// 호출 위치: core.mjs 의 !실드/!선물 처리 (shieldText, parseShield, applyShield, parseGift, giftPt).
// 방송 중 자잘한 기능: 실드 카운터(!실드)와 청취자끼리 PT 선물(!선물)

// ---------- 실드 ----------
// DJ가 방송 중 쌓아 두는 '실드'(벌칙 면제권 등) 개수입니다. 누구나 !실드 로 보고, DJ만 늘리거나 줄입니다.
// 실드 최대 개수.
export const SHIELD_MAX=9999;
// !실드 응답: 현재 개수와 가장 최근 변화량(예: "(최근 +3)").
export function shieldText(r){
  const sh=r.shield||{count:0,history:[]};
  const last=sh.history?.[0];
  return `🛡 실드 ${sh.count||0}개${last?` (최근 ${last.delta>0?'+':''}${last.delta})`:''}`;
}
// !실드 인자 파싱. "+3" "-1" "3"(= +3) "3개" -> {delta}, "초기화/리셋/reset/비우기" -> {reset:true}.
// 0 이거나 형식이 틀리면(5자리 이상 포함) 사용법 Error.
// arg: '+3', '-1', '3'(= +3), '초기화'/'리셋'/'0개로' → 새 개수와 변화량
export function parseShield(arg){
  const text=String(arg||'').trim().replace(/개$/u,'');
  if(/^(초기화|리셋|reset|비우기)$/iu.test(text))return {reset:true};
  const m=/^([+-]?)\s*(\d{1,4})$/u.exec(text);
  if(!m||Number(m[2])===0)throw Error('사용법: !실드 (보기) · DJ !실드 +3 / !실드 -1 / !실드 초기화');
  return {delta:(m[1]==='-'?-1:1)*Number(m[2])};
}
// 실드 변경 적용. 결과는 0~9999 로 잘라 저장(상한/하한 보정).
// 이미 0개인데 줄이려 하면 Error. by = 변경한 사람, now = 시각. 반환 {before,count,change}. change 는 보정 후 실제 변화량.
export function applyShield(r,{reset=false,delta=0},by,now){
  const sh=r.shield||(r.shield={count:0,history:[]});
  const before=sh.count||0;
  const next=reset?0:Math.max(0,Math.min(SHIELD_MAX,before+delta));
  if(!reset&&delta<0&&before===0)throw Error('남은 실드가 없어요.');
  sh.count=next;
  sh.history=[{delta:next-before,count:next,by,at:now},...(sh.history||[])].slice(0,20);
  return {before,count:next,change:next-before};
}

// ---------- PT 선물 ----------
// '!선물 닉네임 100' → 내 PT를 다른 청취자에게 줍니다. 한 번에 1~10,000PT, 하루 보내는 양 최대 10,000PT.
// 선물 한도: 1회 10,000PT, 하루 10,000PT.
export const GIFT_MAX=10000,GIFT_DAILY=10000;
// "닉네임 금액" 파싱. 금액 뒤에 pt/PT/포인트 허용, 쉼표 허용. 닉네임에는 공백이 있을 수 있어(비탐욕 매칭 .+?) 마지막 숫자 덩어리를 금액으로 봅니다.
// 끝의 "님"은 제거. 금액이 1~10,000 밖이면 Error.
export function parseGift(arg){
  const m=/^(.+?)\s+([\d,]+)\s*(?:pt|PT|포인트)?$/u.exec(String(arg||'').trim());
  if(!m)throw Error('사용법: !선물 닉네임 PT (예: !선물 하늘 100)');
  const amount=Number(m[2].replace(/,/g,''));
  if(!Number.isSafeInteger(amount)||amount<1||amount>GIFT_MAX)throw Error(`선물은 한 번에 1~${GIFT_MAX.toLocaleString('ko-KR')}PT까지 보낼 수 있어요.`);
  return {target:m[1].trim().replace(/님$/u,'').trim(),amount};
}
// PT 이체 실행(sender.pt 차감, receiver.pt 증가). day 는 오늘 KST 날짜 문자열.
// 순서대로 검사: 자기 자신 금지 -> (날짜가 바뀌었으면 하루 합계 초기화) -> 하루 한도 -> 잔액 부족. 어느 하나라도 걸리면 Error 이고 아무것도 바뀌지 않습니다.
// 반환 {left: 보낸 사람 남은 PT}.
export function giftPt(sender,receiver,amount,day){
  if(sender.id===receiver.id)throw Error('나에게는 선물할 수 없어요.');
  if(sender.giftDay!==day){sender.giftDay=day;sender.giftSent=0;}
  if((sender.giftSent||0)+amount>GIFT_DAILY)throw Error(`오늘은 ${(GIFT_DAILY-(sender.giftSent||0)).toLocaleString('ko-KR')}PT까지만 더 선물할 수 있어요. (하루 ${GIFT_DAILY.toLocaleString('ko-KR')}PT)`);
  if((sender.pt||0)<amount)throw Error(`PT가 부족해요. 보유 ${(sender.pt||0).toLocaleString('ko-KR')}PT`);
  sender.pt-=amount;receiver.pt=(receiver.pt||0)+amount;sender.giftSent=(sender.giftSent||0)+amount;
  return {left:sender.pt};
}
