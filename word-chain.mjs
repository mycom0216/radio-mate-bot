// ==============================================================================
// word-chain.mjs : 끝말잇기 미니게임 (!끝말잇기 / !잇기 단어 / DJ: !끝말잇기 종료)
// ==============================================================================
// 방 상태 r 필드
//   r.wordChain   진행 중 게임 {words[],lastUser,lastName,lastAt,startedAt}
//   r.chainScores 순위표 {사용자id: {name,wins,words}} (300명 초과 시 최하위 1명 삭제)
// 호출 위치: core.mjs 의 !끝말잇기/!잇기 처리. 명령이 들어올 때마다 finishIdle 로
//           시간 초과 게임을 먼저 정리합니다(별도 타이머 없음).
//
// 규칙 요약 (사전 검사는 하지 않음 = 재미 우선)
//   - 한글 2~6글자, 앞 단어의 끝 글자로 시작(두음법칙 허용), 이미 나온 단어 금지, 같은 사람 연속 금지.
//   - 3분(CHAIN_IDLE_MS) 동안 아무도 잇지 못하면 "마지막으로 이은 사람" 승리 (최소 1번은 이어졌을 때만 승점).
//   - words 는 최대 300개까지(초과하면 첫 시작 단어 다음 것부터 제거해 메모리 폭주 방지).
// 끝말잇기: !끝말잇기 로 시작하면 봇이 첫 단어를 내고, 청취자는 !잇기 단어 로 이어 갑니다.
// 사전 검사는 하지 않고(재미 위주), 한글 2~6글자·앞 단어 끝 글자로 시작(두음법칙 허용)·이미 나온 단어 금지·
// 같은 사람 연속 금지만 지킵니다. 3분 동안 아무도 잇지 못하면 마지막으로 이은 사람이 이깁니다.
// 무응답 제한 3분(ms). 마지막 입력 시각 lastAt 기준.
export const CHAIN_IDLE_MS=3*60000;
// 봇이 처음 내는 단어 후보.
const START_WORDS=['기차','사과','하늘','바다','노래','라디오','고양이','우산','나무','토끼','별빛','구름','봄날','커피','달빛','기타','사진','여행','친구','강아지','과자','모자','시계','풍선','눈사람','초콜릿','딸기','연필','바람','호수'];
// 두음법칙에서 "ㅣ계열" 모음의 중성(jung) 인덱스: ㅑ(2) ㅕ(6) ㅖ(7) ㅛ(12) ㅠ(17) ㅣ(20).
const SOFT=new Set([2,6,7,12,17,20]); // ㅑ ㅕ ㅖ ㅛ ㅠ ㅣ

// 한글 음절 -> {cho,jung,jong} 인덱스. 음절이 아니면 null. (음절 = 0xAC00 + cho*588 + jung*28 + jong)
const split=ch=>{const code=ch.codePointAt(0)-0xAC00;if(code<0||code>11171)return null;return {cho:Math.floor(code/588),jung:Math.floor(code%588/28),jong:code%28};};
// split 의 반대: 인덱스로 음절 조립.
const join=({cho,jung,jong})=>String.fromCodePoint(0xAC00+cho*588+jung*28+jong);

// 끝 글자 last 로 시작할 수 있는 글자 목록(자기 자신 + 두음법칙 변형).
// ㄹ(cho 5): ㅣ계열이면 ㅇ(11) "리->이", 아니면 ㄴ(2) "라->나"
// ㄴ(cho 2)+ㅣ계열: ㅇ "녀->여". 한글이 아니면 [last] 그대로.
// 예: 마지막 글자 "리" -> ["리","이"], "라" -> ["라","나"], "녀" -> ["녀","여"]
// 끝 글자로 시작할 수 있는 글자들 (두음법칙: 녀→여, 라→나, 리→이 등)
export function startChars(last){
  const parts=split(last);if(!parts)return [last];
  const out=[last];
  if(parts.cho===5)out.push(join({...parts,cho:SOFT.has(parts.jung)?11:2}));
  if(parts.cho===2&&SOFT.has(parts.jung))out.push(join({...parts,cho:11}));
  return out;
}

// 진행 중(무응답 3분 이내)인 게임, 아니면 null.
const active=(r,now)=>r.wordChain&&now-r.wordChain.lastAt<=CHAIN_IDLE_MS?r.wordChain:null;
// 마지막 글자(코드포인트 기준).
const lastChar=word=>[...word].at(-1);
// 다음에 시작해야 할 글자 안내용: "'리'/'이'" 형태.
const nextChars=game=>startChars(lastChar(game.words.at(-1))).map(c=>`'${c}'`).join('/');
// 다음 단어 안내 문장.
const hint=game=>`${nextChars(game)}(으)로 시작하는 단어를 !잇기 단어 로 이어 주세요`;

// 지난 게임이 시간 초과로 끝났으면 결과 문구를 돌려주고 정리합니다.
// 끝말잇기 점수판: 이긴 판 수(wins)와 이은 단어 수(words)를 사람별로 쌓아 둡니다.
// 순위표에서 사람 행을 가져오거나 새로 만듦(이름 20자 제한). 300명 초과 시 (승수, 단어수) 최저인 1명을 제거.
const scoreRow=(r,id,name)=>{const board=r.chainScores??={};const row=board[id]??={name:'청취자',wins:0,words:0};if(name)row.name=String(name).slice(0,20);
  const keys=Object.keys(board);if(keys.length>300)delete board[keys.sort((a,b)=>board[a].wins-board[b].wins||board[a].words-board[b].words)[0]];return row;};
// 끝말잇기 순위: 승수 -> 이은 단어 수 -> 이름순 상위 limit명.
export function chainBoard(r,limit=5){
  const rows=Object.values(r.chainScores||{}).sort((a,b)=>b.wins-a.wins||b.words-a.words||a.name.localeCompare(b.name)).slice(0,limit);
  return rows.length?`🏆 끝말잇기 순위: ${rows.map((x,i)=>`${i+1}. ${x.name} ${x.wins}승(${x.words}단어)`).join(' · ')}`:'아직 끝말잇기 기록이 없어요. !끝말잇기 로 시작해 보세요!';
}
// 승점 지급: 마지막으로 이은 사람이 있고 첫 단어 외에 1개 이상 이어졌을 때만 +1승. (봇이 낸 첫 단어만 있고 끝나면 승자 없음)
const creditWin=(r,game)=>{if(game.lastUser&&game.words.length>1)scoreRow(r,game.lastUser,game.lastName).wins++;};
// 시간 초과(3분)로 끝난 게임이 있으면 정리(승점 지급)하고 결과 문구 반환. 진행 중이거나 게임이 없으면 null.
// 한 번도 안 이어졌으면 문구 없이(null) 조용히 삭제만 합니다.
export function finishIdle(r,now){
  const game=r.wordChain;
  if(!game||now-game.lastAt<=CHAIN_IDLE_MS)return null;
  delete r.wordChain;creditWin(r,game);
  const count=game.words.length-1;
  return count>0?`⏰ 지난 끝말잇기는 ${count}번 이어졌어요! 마지막 승자: ${game.lastName}님 🏆`:null;
}

// 새 게임 시작. 이미 진행 중이면 Error. 봇이 START_WORDS 에서 첫 단어를 고릅니다.
export function startChain(r,now,int){
  if(active(r,now))throw Error(`이미 끝말잇기 중이에요. 지금 단어: ${r.wordChain.words.at(-1)} · ${hint(r.wordChain)}`);
  const word=START_WORDS[int(0,START_WORDS.length-1)];
  r.wordChain={words:[word],lastUser:null,lastName:'',lastAt:now,startedAt:now};
  return `🔤 끝말잇기 시작! 첫 단어는 '${word}' · ${hint(r.wordChain)} (3분 동안 아무도 못 이으면 마지막 사람이 승리)`;
}

// 현재 상황 문자열(몇 번째, 현재 단어, 마지막으로 이은 사람, 다음 글자 안내).
export function chainStatus(r,now){
  const game=active(r,now);
  if(!game)return '진행 중인 끝말잇기가 없어요. !끝말잇기 로 시작할 수 있어요.';
  return `🔤 끝말잇기 ${game.words.length-1}번째 · 지금 단어: ${game.words.at(-1)}${game.lastName?` (${game.lastName}님)`:''} · ${hint(game)}`;
}

// DJ의 !끝말잇기 종료: 게임을 끝내고 승점 지급, 결과 문구. 진행 중이 아니면 Error.
export function stopChain(r,now){
  const game=active(r,now);delete r.wordChain;
  if(!game)throw Error('진행 중인 끝말잇기가 없어요.');
  creditWin(r,game);
  const count=game.words.length-1;
  return `🔤 끝말잇기 끝! ${count}번 이어졌어요.${game.lastName?` 마지막 승자: ${game.lastName}님 🏆`:''}`;
}

// !잇기 단어: 규칙 검사(한글 2~6자, 연속 금지, 시작 글자, 중복 금지) 통과 시 단어 추가.
// 실패는 모두 Error(사용자에게 보일 안내). 성공 시 "N번째" 응답. id 는 문자열로 비교(숫자/문자열 혼용 방지).
export function playChain(r,{id,name},word,now){
  const game=active(r,now);
  if(!game)throw Error('진행 중인 끝말잇기가 없어요. !끝말잇기 로 시작할 수 있어요.');
  const w=String(word||'').trim();
  if(!/^[가-힣]{2,6}$/u.test(w))throw Error('한글 2~6글자 단어 하나로 이어 주세요. 예: !잇기 기러기');
  if(String(id)===String(game.lastUser))throw Error('같은 사람이 연달아 이을 수 없어요. 다른 분 차례예요!');
  const allowed=startChars(lastChar(game.words.at(-1)));
  if(!allowed.includes(w[0]))throw Error(`${nextChars(game)}(으)로 시작해야 해요. 지금 단어: ${game.words.at(-1)}`);
  if(game.words.includes(w))throw Error(`'${w}'는 이미 나온 단어예요.`);
  game.words.push(w);if(game.words.length>300)game.words.splice(1,1);
  game.lastUser=String(id);game.lastName=String(name||'청취자').slice(0,20);game.lastAt=now;scoreRow(r,game.lastUser,game.lastName).words++;
  return `⭕ ${game.lastName}님 '${w}' (${game.words.length-1}번째) · 다음은 ${nextChars(game)}(으)로 시작!`;
}
