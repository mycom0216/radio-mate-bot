// ==============================================================================
// fortune.mjs : 오늘의 운세 (!운세)
// ==============================================================================
// 같은 사람은 같은 날(KST) 항상 같은 결과(해시 기반)라 다시 입력해도 바뀌지 않으며, 포인트·복권·경험치 같은 보상과는 연결하지 않습니다.
// 재미용 문구이며 실제 예측이 아닙니다. 방 상태(r)는 사용하지 않는 순수 함수입니다.
// 호출 위치: core.mjs 의 !운세 처리(fortuneReply(닉네임, 사용자id, 오늘 KST 날짜)).
import {createHash} from 'node:crypto';
// 오늘의 운세(!운세): 같은 사람은 같은 날(한국 시간) 항상 같은 결과를 받으므로 다시 입력해도 바뀌지 않고,
// 포인트·복권·경험치 같은 보상과는 연결하지 않습니다. 재미용 문구이며 실제 예측이 아닙니다.
// 운세 등급(대길~조심)과 한마디.
const LEVELS=[
  {label:'대길 ★★★★★',line:'오늘은 뭘 해도 술술 풀려요!'},
  {label:'길 ★★★★',line:'좋은 소식이 슬며시 찾아와요.'},
  {label:'보통 ★★★',line:'무난하고 편안한 하루예요.'},
  {label:'소소 ★★',line:'천천히 가면 더 좋아져요.'},
  {label:'조심 ★',line:'급할수록 쉬어 가요. 물 한 잔 마셔요.'}
];
// 등급별 확률 가중치(합 100): 대길 10% / 길 25% / 보통 35% / 소소 20% / 조심 10%. 가운데가 가장 흔하도록.
const WEIGHTS=[10,25,35,20,10];
// 행운의 색 후보.
const COLORS=['분홍','하늘','연두','노랑','보라','주황','흰색','민트'];
// 추천 행동 후보.
const TIPS=['좋아하는 노래 한 곡 듣기','따뜻한 차 마시기','가벼운 스트레칭','친구에게 안부 보내기','창문 열고 환기하기','맛있는 간식 먹기'];
// (날짜|사용자id) sha256 해시의 바이트들로 결과를 결정. 앞 2바이트 -> 등급(가중치 구간 누적 방식: 난수를 WEIGHTS 로 차례로 빼며 구간 찾기),
// 3번째 바이트 -> 행운의 숫자 1~45, 4번째 -> 색, 5번째 -> 추천 행동. 같은 입력 = 같은 출력.
export function fortuneOf(userId,day){
  const hash=createHash('sha256').update(`${day}|${userId}`).digest();
  let pick=hash.readUInt16BE(0)%WEIGHTS.reduce((a,b)=>a+b,0),index=0;
  while(pick>=WEIGHTS[index]){pick-=WEIGHTS[index];index++;}
  return {...LEVELS[index],number:hash[2]%45+1,color:COLORS[hash[3]%COLORS.length],tip:TIPS[hash[4]%TIPS.length]};
}
// 채팅 응답 한 줄. 이름은 12자로 자름(길이 제한 대비).
export function fortuneReply(name,userId,day){
  const f=fortuneOf(userId,day),who=[...String(name||'청취자')].slice(0,12).join('');
  return `🔮 ${who}님의 오늘 운세: ${f.label} ${f.line} 행운의 숫자 ${f.number} · 행운의 색 ${f.color} · 추천 ${f.tip} (재미로 보세요!)`;
}
