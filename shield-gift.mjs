// 방송 중 자잘한 기능: 실드 카운터(!실드)와 청취자끼리 PT 선물(!선물)

// ---------- 실드 ----------
// DJ가 방송 중 쌓아 두는 '실드'(벌칙 면제권 등) 개수입니다. 누구나 !실드 로 보고, DJ만 늘리거나 줄입니다.
export const SHIELD_MAX=9999;
export function shieldText(r){
  const sh=r.shield||{count:0,history:[]};
  const last=sh.history?.[0];
  return `🛡 실드 ${sh.count||0}개${last?` (최근 ${last.delta>0?'+':''}${last.delta})`:''}`;
}
// arg: '+3', '-1', '3'(= +3), '초기화'/'리셋'/'0개로' → 새 개수와 변화량
export function parseShield(arg){
  const text=String(arg||'').trim().replace(/개$/u,'');
  if(/^(초기화|리셋|reset|비우기)$/iu.test(text))return {reset:true};
  const m=/^([+-]?)\s*(\d{1,4})$/u.exec(text);
  if(!m||Number(m[2])===0)throw Error('사용법: !실드 (보기) · DJ !실드 +3 / !실드 -1 / !실드 초기화');
  return {delta:(m[1]==='-'?-1:1)*Number(m[2])};
}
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
export const GIFT_MAX=10000,GIFT_DAILY=10000;
export function parseGift(arg){
  const m=/^(.+?)\s+([\d,]+)\s*(?:pt|PT|포인트)?$/u.exec(String(arg||'').trim());
  if(!m)throw Error('사용법: !선물 닉네임 PT (예: !선물 하늘 100)');
  const amount=Number(m[2].replace(/,/g,''));
  if(!Number.isSafeInteger(amount)||amount<1||amount>GIFT_MAX)throw Error(`선물은 한 번에 1~${GIFT_MAX.toLocaleString('ko-KR')}PT까지 보낼 수 있어요.`);
  return {target:m[1].trim().replace(/님$/u,'').trim(),amount};
}
export function giftPt(sender,receiver,amount,day){
  if(sender.id===receiver.id)throw Error('나에게는 선물할 수 없어요.');
  if(sender.giftDay!==day){sender.giftDay=day;sender.giftSent=0;}
  if((sender.giftSent||0)+amount>GIFT_DAILY)throw Error(`오늘은 ${(GIFT_DAILY-(sender.giftSent||0)).toLocaleString('ko-KR')}PT까지만 더 선물할 수 있어요. (하루 ${GIFT_DAILY.toLocaleString('ko-KR')}PT)`);
  if((sender.pt||0)<amount)throw Error(`PT가 부족해요. 보유 ${(sender.pt||0).toLocaleString('ko-KR')}PT`);
  sender.pt-=amount;receiver.pt=(receiver.pt||0)+amount;sender.giftSent=(sender.giftSent||0)+amount;
  return {left:sender.pt};
}
