import {createHash} from 'node:crypto';
// 오늘의 운세(!운세): 같은 사람은 같은 날(한국 시간) 항상 같은 결과를 받으므로 다시 입력해도 바뀌지 않고,
// 포인트·복권·경험치 같은 보상과는 연결하지 않습니다. 재미용 문구이며 실제 예측이 아닙니다.
const LEVELS=[
  {label:'대길 ★★★★★',line:'오늘은 뭘 해도 술술 풀려요!'},
  {label:'길 ★★★★',line:'좋은 소식이 슬며시 찾아와요.'},
  {label:'보통 ★★★',line:'무난하고 편안한 하루예요.'},
  {label:'소소 ★★',line:'천천히 가면 더 좋아져요.'},
  {label:'조심 ★',line:'급할수록 쉬어 가요. 물 한 잔 마셔요.'}
];
const WEIGHTS=[10,25,35,20,10];
const COLORS=['분홍','하늘','연두','노랑','보라','주황','흰색','민트'];
const TIPS=['좋아하는 노래 한 곡 듣기','따뜻한 차 마시기','가벼운 스트레칭','친구에게 안부 보내기','창문 열고 환기하기','맛있는 간식 먹기'];
export function fortuneOf(userId,day){
  const hash=createHash('sha256').update(`${day}|${userId}`).digest();
  let pick=hash.readUInt16BE(0)%WEIGHTS.reduce((a,b)=>a+b,0),index=0;
  while(pick>=WEIGHTS[index]){pick-=WEIGHTS[index];index++;}
  return {...LEVELS[index],number:hash[2]%45+1,color:COLORS[hash[3]%COLORS.length],tip:TIPS[hash[4]%TIPS.length]};
}
export function fortuneReply(name,userId,day){
  const f=fortuneOf(userId,day),who=[...String(name||'청취자')].slice(0,12).join('');
  return `🔮 ${who}님의 오늘 운세: ${f.label} ${f.line} 행운의 숫자 ${f.number} · 행운의 색 ${f.color} · 추천 ${f.tip} (재미로 보세요!)`;
}
