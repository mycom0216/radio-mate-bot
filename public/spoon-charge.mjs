// public/spoon-charge.mjs — '!스푼' 충전 안내 문구와 공식 충전 주소
// 서버(채팅 명령)와 관리 화면(공지 화면의 충전 안내 입력)이 함께 씁니다. 서버 API 호출 없음.
// !스푼 명령 답장의 기본 안내 문구.
export const DEFAULT_CHARGE_NOTICE='공식 웹 충전은 결제 방식에 따라 더 저렴할 수 있습니다.';
// 예전 기본 문구(저장돼 있으면 새 기본값으로 바꾸기 위해 알아보는 용도).
export const LEGACY_CHARGE_NOTICE='/스푼 <<<< 스푼 할인 충전 안내를 확인해 보세요! 할인 적용 여부와 최종 결제 금액은 충전 화면에서 확인해 주세요.';
// 지역(kr/jp)별 스푼 공식 충전 주소. 알 수 없는 지역이면 오류.
export function spoonChargeUrl(region='kr'){
  if(!['kr','jp'].includes(region))throw Error('충전 지역을 확인하세요.');
  return `https://billing.spooncast.net/payment/spoon?country=${region}`;
}
// !스푼 명령의 최종 답장(안내 문구 + 충전 주소)을 만듭니다.
export function spoonChargeReply(notice,region='kr'){
  const url=spoonChargeUrl(region),disclaimer='채팅에 /스푼 입력 또는 아래 링크로 충전하세요. 할인 조건·최종 금액은 공식 충전창에서 확인해 주세요.';
  const message=notice===LEGACY_CHARGE_NOTICE?DEFAULT_CHARGE_NOTICE:String(notice||DEFAULT_CHARGE_NOTICE);
  const budget=200-url.length-disclaimer.length-2;
  return `${message.slice(0,budget).replace(/[\uD800-\uDBFF]$/,'')}\n${disclaimer}\n${url}`;
}
