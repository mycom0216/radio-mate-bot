// 초성 퀴즈: !초성 으로 문제를 내면 !초성 단어 로 맞힙니다. 먼저 맞힌 사람이 점수를 얻고, 3분이 지나면 문제가 닫힙니다.
export const CHOSUNG_MS=3*60000;
export const CHOSUNG_WORDS=[
  ['바나나','과일'],['딸기','과일'],['포도','과일'],['수박','과일'],['복숭아','과일'],['사과','과일'],
  ['김치찌개','음식'],['떡볶이','음식'],['비빔밥','음식'],['불고기','음식'],['치킨','음식'],['햄버거','음식'],['삼겹살','음식'],['라면','음식'],
  ['고양이','동물'],['강아지','동물'],['토끼','동물'],['코끼리','동물'],['기린','동물'],['펭귄','동물'],['다람쥐','동물'],
  ['아이스크림','디저트'],['초콜릿','디저트'],['케이크','디저트'],['마카롱','디저트'],
  ['라디오','방송'],['마이크','방송'],['스피커','방송'],['이어폰','방송'],['신청곡','방송'],
  ['도서관','장소'],['놀이공원','장소'],['해수욕장','장소'],['편의점','장소'],['지하철','탈것'],['비행기','탈것'],['자전거','탈것'],
  ['무지개','자연'],['단풍잎','자연'],['눈사람','겨울'],['크리스마스','기념일'],['생일파티','기념일'],
];
const CHO=['ㄱ','ㄲ','ㄴ','ㄷ','ㄸ','ㄹ','ㅁ','ㅂ','ㅃ','ㅅ','ㅆ','ㅇ','ㅈ','ㅉ','ㅊ','ㅋ','ㅌ','ㅍ','ㅎ'];
export function initials(word){return [...String(word)].map(ch=>{const c=ch.codePointAt(0)-0xAC00;return c>=0&&c<=11171?CHO[Math.floor(c/588)]:ch;}).join('');}
const norm=text=>String(text||'').replace(/\s+/gu,'');
const active=(r,now)=>r.chosung&&now-r.chosung.startedAt<=CHOSUNG_MS?r.chosung:null;

export function startChosung(r,now,int){
  const game=active(r,now);
  if(game)return `🔡 이미 초성 퀴즈 중이에요! ${game.initials} (${game.category}) · !초성 정답 으로 맞혀 보세요`;
  const [word,category]=CHOSUNG_WORDS[int(0,CHOSUNG_WORDS.length-1)];
  r.chosung={word,category,initials:initials(word),startedAt:now,hinted:false};
  return `🔡 초성 퀴즈! ${r.chosung.initials} (${category}, ${[...word].length}글자) · !초성 정답 으로 맞혀 보세요 (3분) · 힌트는 !초성 힌트`;
}
export function answerChosung(r,{id,name},guess,now){
  const game=active(r,now);
  if(!game){delete r.chosung;throw Error('진행 중인 초성 퀴즈가 없어요. !초성 으로 시작할 수 있어요.');}
  const text=norm(guess);
  if(text==='힌트'){game.hinted=true;return `💡 힌트: 첫 글자는 '${[...game.word][0]}' · ${game.initials} (${game.category})`;}
  if(text!==game.word)throw Error(`❌ '${String(guess).slice(0,20)}'은(는) 아니에요. ${game.initials} (${game.category})`);
  const scores=r.chosungScores??={};
  const row=scores[id]??={name:String(name||'청취자').slice(0,20),wins:0};row.name=String(name||row.name).slice(0,20);row.wins++;
  const keys=Object.keys(scores);if(keys.length>300)delete scores[keys.sort((a,b)=>scores[a].wins-scores[b].wins)[0]];
  delete r.chosung;
  return `🎉 ${row.name}님 정답! '${game.word}' · 누적 ${row.wins}승`;
}
export function giveUpChosung(r,now){
  const game=active(r,now);delete r.chosung;
  if(!game)throw Error('진행 중인 초성 퀴즈가 없어요.');
  return `🔡 초성 퀴즈 종료! 정답은 '${game.word}'였어요.`;
}
// 시간이 지나 닫힌 문제의 정답을 알려 주는 문구 (없으면 null)
export function finishIdleChosung(r,now){
  const game=r.chosung;if(!game||now-game.startedAt<=CHOSUNG_MS)return null;
  delete r.chosung;return `⏰ 초성 퀴즈 시간 종료! 정답은 '${game.word}'였어요.`;
}
export function chosungBoard(r,limit=5){
  const rows=Object.values(r.chosungScores||{}).sort((a,b)=>b.wins-a.wins||a.name.localeCompare(b.name)).slice(0,limit);
  return rows.length?`🏆 초성 퀴즈 순위: ${rows.map((x,i)=>`${i+1}. ${x.name} ${x.wins}승`).join(' · ')}`:'아직 초성 퀴즈 기록이 없어요. !초성 으로 시작해 보세요!';
}
