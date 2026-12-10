// public/affinity.mjs — 애청지수(청취 시간+채팅 가산점)와 스푼 공식 애청온도 계산 모듈(순수 함수)
// 쓰임: 서버 쪽 로직과 관리 화면(app.js 의 팬랭킹)이 함께 가져다 씁니다. 화면을 그리지 않고 값만 계산합니다.
// 서버 API 호출 없음. 연결: app.js, 서버의 방송 상태(room.users[*].listeningMs 등)
// 애청지수 = 청취 분(分) + 채팅 가산점. 팬랭킹·공지의 기준 점수입니다.
// 청취 시간은 ms 단위로 저장되므로 60000 으로 나눠 분으로 바꿉니다(내림). 값이 없으면 0 으로 계산합니다.
export const affinityScore=user=>Math.floor((user.listeningMs||0)/60000)+(user.chatAffinityPoints||0);
// 채팅 가산점: 방송 중 청취자가 채팅하면 '1시간에 한 번만' 5점을 줍니다(도배로 점수를 올리지 못하게). 점수를 줬으면 true.
// room.live 가 아니거나 user 가 없으면 점수 없음. '시(hour) 구간'은 now(ms)를 3600000 으로 나눈 값이라 정각 기준입니다(10:59 와 11:01 채팅은 각각 가산될 수 있음). user 객체를 직접 수정하므로 호출 후 저장은 호출한 쪽 책임입니다.
export function creditChat(room,user,now){
 if(!room.live||!user)return false;const hour=Math.floor(now/3600000);
 if(user.chatAffinityHour===hour)return false;
 user.chatAffinityHour=hour;user.chatAffinityPoints=(user.chatAffinityPoints||0)+5;return true;
}
// 애청지수가 높은 순(같으면 경험치, 그다음 id 순)으로 청취자 배열을 정렬합니다.
// 동점 처리: 애청지수 -> 경험치(exp) -> id 사전순. users 는 {id: user} 객체이며 user.id 가 있어야 합니다.
export const affinityRank=users=>Object.values(users).sort((a,b)=>affinityScore(b)-affinityScore(a)||b.exp-a.exp||a.id.localeCompare(b.id));
// 5분 이상 지나 애청지수가 오른 청취자를 모아 '점수가 올랐어요' 알림 대상 목록을 만듭니다. 첫 관찰 때는 기준값만 저장하고 알리지 않습니다.
// 방송 중이고 조용 모드가 아니며 알림 설정이 켜져 있을 때만 동작합니다. 대상은 현재 방에 있는 청취자(listenerSnapshot)뿐입니다. 300000ms(5분) 이상 지났고 점수가 올랐을 때만 알림을 만들며, 이 함수가 user 의 affinityNotice* 기록을 갱신합니다(호출 즉시 상태가 바뀜).
export function collectAffinityNotices(room,now){
 if(!room.live||room.settings.quiet||!room.settings.affinityNotices)return [];
 const notices=[];
 for(const id of Object.keys(room.listenerSnapshot||{})){
  const user=room.users[id];if(!user)continue;const total=affinityScore(user);
  if(!Number.isFinite(user.affinityNoticeAt)){user.affinityNoticeAt=now;user.affinityNoticeScore=total;continue;}
  if(now-user.affinityNoticeAt<300000||total<=(user.affinityNoticeScore||0))continue;
  const gain=total-(user.affinityNoticeScore||0);
  user.affinityNoticeAt=now;user.affinityNoticeScore=total;user.affinityLastNotifiedGain=gain;
  notices.push({user:id,name:user.name,gain,total});
 }
 return notices;
}

// 스푼이 입장(JOIN) 이벤트로 알려 주는 공식 '애청온도'를 검사해 저장 형태로 바꿉니다. 형식이 이상하면 null (신뢰할 수 없는 값은 버립니다).
// JOIN 이벤트만 인정하고, user.id 가 1~100자 문자열이며 favoriteTemperature 키가 있어야 합니다(값은 null 허용 = 스푼이 안 줌, 숫자면 0 이상 유한수). 시간(time)은 Date.parse 가능한 문자열이어야 합니다. 반환: value, observedAt(스푼 이벤트 시각 ms), receivedAt(우리 서버 수신 시각 ms).
export function temperatureEvent(data,receivedAt=Date.now()){
 if(data?.type!=='JOIN'||typeof data.user?.id!=='string'||!data.user.id||data.user.id.length>100||!Object.hasOwn(data,'favoriteTemperature'))return null;
 const value=data.favoriteTemperature;if(value!==null&&(typeof value!=='number'||!Number.isFinite(value)||value<0))return null;
 const observedAt=Date.parse(data.time);if(!Number.isFinite(observedAt)||!Number.isFinite(receivedAt))return null;
 return {value,observedAt,receivedAt};
}
// 저장된 공식 온도 값이 유효한지 확인해 돌려줍니다(없거나 깨졌으면 null).
// 저장된 spoonTemperature 가 현재 형식에 맞는지 다시 검증합니다(과거 데이터·손상된 파일 방어). value 가 null 인 것은 유효한 '스푼 미제공' 상태입니다.
export function officialTemperature(user){
 const data=user?.spoonTemperature;if(!data||!Number.isFinite(data.observedAt)||!Number.isFinite(data.receivedAt)||!Number.isFinite(new Date(data.receivedAt).getTime()))return null;
 if(data.value!==null&&(typeof data.value!=='number'||!Number.isFinite(data.value)||data.value<0))return null;
 return data;
}
// 화면 표시용 온도 문구: 미수신 / 스푼 미제공 / 숫자°.
export function temperatureLabel(user){const data=officialTemperature(user);return !data?'미수신':data.value===null?'스푼 미제공':String(data.value)+'°';}
// 수신 시각을 한국 시간 'MM/DD HH:mm'(24시간) 형식으로 표시합니다. 유효한 온도 기록이 없으면 빈 문자열.
export function temperatureReceivedTime(user){const data=officialTemperature(user);return data?new Date(data.receivedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}):'';}
// 예) '스푼 애청온도 36.5° · 수신 12/07 21:30 (입장값)'. 온도는 청취자가 방에 입장한 순간의 값이라 최신 온도가 아닐 수 있어 '(입장값)'을 붙입니다.
export function temperatureSummary(user){const data=officialTemperature(user);return '스푼 애청온도 '+temperatureLabel(user)+(data?' · 수신 '+temperatureReceivedTime(user)+' (입장값)':'');}
// 공식 온도가 높은 순으로 정렬(온도가 없으면 맨 뒤, 같으면 id 순).
export function temperatureRank(users){
 // 온도가 없으면 -Infinity 로 취급해 내림차순 정렬에서 맨 뒤로 보냅니다.
 const value=user=>{const data=officialTemperature(user);return data?.value??-Infinity;};
 return Object.values(users).sort((a,b)=>{const av=value(a),bv=value(b);return av===bv?a.id.localeCompare(b.id):av>bv?-1:1;});
}
