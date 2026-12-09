// ==============================================================================
// chosung.mjs : 초성 퀴즈 미니게임 (!초성 ...)
// ==============================================================================
// 청취자: "!초성" 으로 문제 시작 -> "!초성 정답" 으로 맞히기 / "!초성 힌트" / "!초성순위"
// DJ    : "!초성 포기"(종료), "!초성등록 단어 분류", "!초성삭제 단어", "!초성목록" 으로 방 전용 문제를 최대 30개까지 관리
// (※ quiz.mjs 의 !퀴즈와는 별개 기능입니다. 이쪽은 방당 동시에 1문제, 먼저 맞힌 사람이 승점.)
//
// 방 상태 r 필드
//   r.chosung        진행 중 문제 {word,category,initials,startedAt,hinted} (없으면 문제 없음)
//   r.chosungWords   DJ가 등록한 방 전용 단어 [{word,category}] (최대 30)
//   r.chosungScores  승수판 {사용자id: {name,wins}} (300명 초과 시 승수 가장 적은 1명 삭제)
// 호출 위치: core.mjs 의 !초성 계열 명령 처리. 명령이 들어올 때마다 finishIdleChosung 으로
//           시간 초과된 문제를 먼저 정리하고 안내 문구를 앞에 붙입니다.
// 규칙: 제한 시간 3분. 시간이 지나면 active()가 null 을 돌려 문제가 "닫힌" 것으로 취급.
// 초성 퀴즈: !초성 으로 문제를 내면 !초성 단어 로 맞힙니다. 먼저 맞힌 사람이 점수를 얻고, 3분이 지나면 문제가 닫힙니다.
// 문제 제한 시간 3분(ms).
export const CHOSUNG_MS=3*60000;
// 기본 문제 [정답, 분류]. 모든 방에서 항상 포함됩니다.
export const CHOSUNG_WORDS=[
  ['바나나','과일'],['딸기','과일'],['포도','과일'],['수박','과일'],['복숭아','과일'],['사과','과일'],
  ['김치찌개','음식'],['떡볶이','음식'],['비빔밥','음식'],['불고기','음식'],['치킨','음식'],['햄버거','음식'],['삼겹살','음식'],['라면','음식'],
  ['고양이','동물'],['강아지','동물'],['토끼','동물'],['코끼리','동물'],['기린','동물'],['펭귄','동물'],['다람쥐','동물'],
  ['아이스크림','디저트'],['초콜릿','디저트'],['케이크','디저트'],['마카롱','디저트'],
  ['라디오','방송'],['마이크','방송'],['스피커','방송'],['이어폰','방송'],['신청곡','방송'],
  ['도서관','장소'],['놀이공원','장소'],['해수욕장','장소'],['편의점','장소'],['지하철','탈것'],['비행기','탈것'],['자전거','탈것'],
  ['무지개','자연'],['단풍잎','자연'],['눈사람','겨울'],['크리스마스','기념일'],['생일파티','기념일'],
];
// 초성 19자. 한글 음절 인덱스를 588(=21*28)로 나눈 몫이 이 배열의 위치입니다.
const CHO=['ㄱ','ㄲ','ㄴ','ㄷ','ㄸ','ㄹ','ㅁ','ㅂ','ㅃ','ㅅ','ㅆ','ㅇ','ㅈ','ㅉ','ㅊ','ㅋ','ㅌ','ㅍ','ㅎ'];
// 단어 -> 초성 문자열. 한글 음절(U+AC00~U+D7A3, 코드 0~11171)만 초성으로 바꾸고 나머지 글자는 그대로.
// 예: "바나나" -> "ㅂㄴㄴ".
export function initials(word){return [...String(word)].map(ch=>{const c=ch.codePointAt(0)-0xAC00;return c>=0&&c<=11171?CHO[Math.floor(c/588)]:ch;}).join('');}
// 공백 제거(띄어 쓴 정답도 인정).
const norm=text=>String(text||'').replace(/\s+/gu,'');
// 진행 중이고 3분 안이면 그 문제, 아니면 null(만료된 문제는 r.chosung 에 남아 있어도 "없음"으로 취급).
const active=(r,now)=>r.chosung&&now-r.chosung.startedAt<=CHOSUNG_MS?r.chosung:null;

// DJ가 방 전용 문제를 더하는 기능: !초성등록 단어 분류 / !초성삭제 단어 / !초성목록 (최대 30개)
// 방 전용 문제 최대 30개.
export const CHOSUNG_CUSTOM_MAX=30;
// DJ 명령: 방 전용 문제 등록. 단어는 한글 2~8자, 분류는 6자 이내(생략하면 "직접").
// 같은 단어를 다시 등록하면 분류만 갱신(기존 항목을 걷어내고 다시 넣음). 30개가 가득 차면 Error. 반환: 안내 문자열.
export function addChosungWord(r,word,category){
  const w=norm(word),c=String(category||'').replace(/\s+/gu,' ').trim()||'직접';
  if(!/^[가-힣]{2,8}$/u.test(w))throw Error('사용법: !초성등록 단어 분류 (한글 2~8글자, 예: !초성등록 붕어빵 간식)');
  if([...c].length>6)throw Error('분류는 6글자 이내로 적어 주세요. 예: !초성등록 붕어빵 간식');
  const list=(r.chosungWords??=[]).filter(x=>x.word!==w);
  if(list.length>=CHOSUNG_CUSTOM_MAX)throw Error(`방 전용 문제는 최대 ${CHOSUNG_CUSTOM_MAX}개까지예요. !초성삭제 단어 로 정리해 주세요.`);
  r.chosungWords=[...list,{word:w,category:c}];
  return `🔡 초성 문제를 더했어요: ${w}(${initials(w)}) · ${c} · 방 전용 ${r.chosungWords.length}개`;
}
// DJ 명령: 방 전용 문제 삭제. 없는 단어면 Error.
export function removeChosungWord(r,word){
  const w=norm(word),before=(r.chosungWords||[]).length;
  r.chosungWords=(r.chosungWords||[]).filter(x=>x.word!==w);
  if(r.chosungWords.length===before)throw Error('방 전용 문제에 없는 단어예요. !초성목록 으로 확인해 주세요.');
  return `🔡 '${w}' 문제를 뺐어요. 방 전용 ${r.chosungWords.length}개`;
}
// 방 전용 문제 목록 문자열(200자로 자름). 없으면 사용 안내.
export function listChosungWords(r){
  const list=r.chosungWords||[];
  return list.length?`🔡 방 전용 초성 문제 ${list.length}개: ${list.map(x=>`${x.word}(${x.category})`).join(', ')}`.slice(0,200):'방 전용 초성 문제가 없어요. !초성등록 단어 분류 로 더해 보세요. (기본 문제 '+CHOSUNG_WORDS.length+'개는 항상 나와요)';
}
// 새 문제 시작. 이미 진행 중이면 현재 문제를 다시 알려 줌. 기본+방 전용 문제를 합쳐 int(a,b)로 무작위 선택.
// int 는 엔진의 난수 함수(양끝 포함)입니다.
export function startChosung(r,now,int){
  const game=active(r,now);
  if(game)return `🔡 이미 초성 퀴즈 중이에요! ${game.initials} (${game.category}) · !초성 정답 으로 맞혀 보세요`;
  const pool=[...CHOSUNG_WORDS,...(r.chosungWords||[]).map(x=>[x.word,x.category])];
  const [word,category]=pool[int(0,pool.length-1)];
  r.chosung={word,category,initials:initials(word),startedAt:now,hinted:false};
  return `🔡 초성 퀴즈! ${r.chosung.initials} (${category}, ${[...word].length}글자) · !초성 정답 으로 맞혀 보세요 (3분) · 힌트는 !초성 힌트`;
}
// !초성 뒤의 말을 처리. "힌트" -> 첫 글자 공개(hinted 표시). 정답이면 승수 +1 하고 문제 종료, 오답이면 Error(응답용 안내).
// 문제가 없거나 시간이 지났으면 r.chosung 정리 후 Error. 점수판이 300명을 넘으면 승수 최저 1명을 지웁니다.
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
// !초성 포기(DJ 전용은 core 에서 확인): 정답 공개 후 종료. 진행 중이 아니면 Error.
export function giveUpChosung(r,now){
  const game=active(r,now);delete r.chosung;
  if(!game)throw Error('진행 중인 초성 퀴즈가 없어요.');
  return `🔡 초성 퀴즈 종료! 정답은 '${game.word}'였어요.`;
}
// 시간이 지나 막 닫힌 문제가 있으면 정리하고 "시간 종료" 문구를 반환, 아니면 null. (active() 와 달리 만료된 상태 데이터 정리까지 함)
// 시간이 지나 닫힌 문제의 정답을 알려 주는 문구 (없으면 null)
export function finishIdleChosung(r,now){
  const game=r.chosung;if(!game||now-game.startedAt<=CHOSUNG_MS)return null;
  delete r.chosung;return `⏰ 초성 퀴즈 시간 종료! 정답은 '${game.word}'였어요.`;
}
// !초성순위: 승수 상위 limit명(동점이면 이름순).
export function chosungBoard(r,limit=5){
  const rows=Object.values(r.chosungScores||{}).sort((a,b)=>b.wins-a.wins||a.name.localeCompare(b.name)).slice(0,limit);
  return rows.length?`🏆 초성 퀴즈 순위: ${rows.map((x,i)=>`${i+1}. ${x.name} ${x.wins}승`).join(' · ')}`:'아직 초성 퀴즈 기록이 없어요. !초성 으로 시작해 보세요!';
}
