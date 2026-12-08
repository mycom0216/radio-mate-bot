// 분위기 띄우기: !칭찬 [이름] 은 봇이 칭찬 한마디를, !아재개그 는 넌센스 문제를 냅니다.
// (!아재개그 정답 으로 방금 문제의 답을 봅니다.) 최근에 쓴 문구는 피합니다.
export const COMPLIMENTS=[
  '{n}님 채팅만 봐도 기분이 좋아져요 ☺️',
  '{n}님은 이 방의 비타민이에요 🍊',
  '{n}님 덕분에 방송이 더 따뜻해요 ♡',
  '오늘도 와 주신 {n}님, 최고예요 👍',
  '{n}님의 센스는 따라갈 수가 없네요 ✨',
  '{n}님이 있어서 든든해요 💪',
  '{n}님 말 한마디에 방송이 살아나요!',
  '{n}님, 오늘 하루도 정말 수고 많으셨어요 🌙',
  '{n}님은 존재 자체가 힐링이에요 🌿',
  '{n}님 리액션 장인 인정합니다 👏',
  '{n}님 같은 청취자를 만난 건 행운이에요 🍀',
  '{n}님 웃음소리가 들리는 것 같아요 😄',
  '{n}님의 하루가 반짝반짝 빛나길 ✨',
  '{n}님, 오늘 컨디션 최고로 보여요!',
  '{n}님은 말도 예쁘게 하시네요 🌸',
  '{n}님 덕분에 오늘 방송 분위기 맛집이에요 🍯',
  '{n}님, 늘 응원해 주셔서 고마워요 💖',
  '{n}님이 오면 채팅창이 환해져요 ☀️',
  '{n}님은 이 방의 숨은 MVP예요 🏆',
  '{n}님, 오늘도 멋짐 한도 초과입니다 😎',
];
export const JOKES=[
  ['세상에서 가장 가난한 왕은?','최저임금'],
  ['왕이 넘어지면?','킹콩'],
  ['소가 웃으면?','우하하'],
  ['바나나가 웃으면?','바나나킥'],
  ['세상에서 가장 뜨거운 과일은?','천도복숭아'],
  ['자동차를 발로 차면?','카놀라유'],
  ['개가 사람을 가르치면?','개인지도'],
  ['문이 뒤집어지면?','곰'],
  ['미소의 반대말은?','당기소'],
  ['오리가 얼면?','언덕'],
  ['가장 무서운 비는?','사이비'],
  ['딸기가 직장을 잃으면?','딸기시럽'],
  ['세상에서 제일 빠른 닭은?','후다닭'],
  ['토끼가 쓰는 빗은?','래빗'],
  ['물고기의 반대말은?','불고기'],
  ['왕이 궁에 들어가기 싫을 때 하는 말은?','궁시렁궁시렁'],
  ['아몬드가 죽으면?','다이아몬드'],
  ['신발이 화나면?','신발끈'],
  ['사과가 웃으면?','풋사과'],
  ['세상에서 가장 쉬운 숫자는?','190000 (십구만 → 쉽구만)'],
];
const pick=(list,key,r,int,keep)=>{
  const recent=Array.isArray(r[key])?r[key]:[];
  const pool=list.map((_,i)=>i).filter(i=>!recent.includes(i));
  const index=pool.length?pool[int(0,pool.length-1)]:int(0,list.length-1);
  r[key]=[...recent,index].slice(-keep);
  return index;
};

export function compliment(r,target,int){
  const name=String(target||'').trim().replace(/^@/u,'');
  if([...name].length>20||/[\r\n]/u.test(name))throw Error('이름은 20자 이내로 적어 주세요. 예: !칭찬 별님');
  return {name,text:COMPLIMENTS[pick(COMPLIMENTS,'complimentRecent',r,int,10)]};
}

export function joke(r,arg,int,now){
  const word=String(arg||'').trim();
  if(word==='정답'||word==='답'){
    const last=r.lastJoke;
    if(!last)throw Error('아직 낸 문제가 없어요. !아재개그 로 문제를 받아 보세요.');
    const [q,a]=JOKES[last.index]||[];
    if(!q)throw Error('아직 낸 문제가 없어요. !아재개그 로 문제를 받아 보세요.');
    return `😆 정답: ${a} (문제: ${q})`;
  }
  if(word)throw Error('사용법: !아재개그 · 방금 문제의 답은 !아재개그 정답');
  const index=pick(JOKES,'jokeRecent',r,int,15);
  r.lastJoke={index,at:now};
  return `🤣 아재개그! ${JOKES[index][0]} · 정답은 !아재개그 정답`;
}
