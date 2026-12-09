// 끝말잇기: !끝말잇기 로 시작하면 봇이 첫 단어를 내고, 청취자는 !잇기 단어 로 이어 갑니다.
// 사전 검사는 하지 않고(재미 위주), 한글 2~6글자·앞 단어 끝 글자로 시작(두음법칙 허용)·이미 나온 단어 금지·
// 같은 사람 연속 금지만 지킵니다. 3분 동안 아무도 잇지 못하면 마지막으로 이은 사람이 이깁니다.
export const CHAIN_IDLE_MS=3*60000;
const START_WORDS=['기차','사과','하늘','바다','노래','라디오','고양이','우산','나무','토끼','별빛','구름','봄날','커피','달빛','기타','사진','여행','친구','강아지','과자','모자','시계','풍선','눈사람','초콜릿','딸기','연필','바람','호수'];
const SOFT=new Set([2,6,7,12,17,20]); // ㅑ ㅕ ㅖ ㅛ ㅠ ㅣ

const split=ch=>{const code=ch.codePointAt(0)-0xAC00;if(code<0||code>11171)return null;return {cho:Math.floor(code/588),jung:Math.floor(code%588/28),jong:code%28};};
const join=({cho,jung,jong})=>String.fromCodePoint(0xAC00+cho*588+jung*28+jong);

// 끝 글자로 시작할 수 있는 글자들 (두음법칙: 녀→여, 라→나, 리→이 등)
export function startChars(last){
  const parts=split(last);if(!parts)return [last];
  const out=[last];
  if(parts.cho===5)out.push(join({...parts,cho:SOFT.has(parts.jung)?11:2}));
  if(parts.cho===2&&SOFT.has(parts.jung))out.push(join({...parts,cho:11}));
  return out;
}

const active=(r,now)=>r.wordChain&&now-r.wordChain.lastAt<=CHAIN_IDLE_MS?r.wordChain:null;
const lastChar=word=>[...word].at(-1);
const nextChars=game=>startChars(lastChar(game.words.at(-1))).map(c=>`'${c}'`).join('/');
const hint=game=>`${nextChars(game)}(으)로 시작하는 단어를 !잇기 단어 로 이어 주세요`;

// 지난 게임이 시간 초과로 끝났으면 결과 문구를 돌려주고 정리합니다.
// 끝말잇기 점수판: 이긴 판 수(wins)와 이은 단어 수(words)를 사람별로 쌓아 둡니다.
const scoreRow=(r,id,name)=>{const board=r.chainScores??={};const row=board[id]??={name:'청취자',wins:0,words:0};if(name)row.name=String(name).slice(0,20);
  const keys=Object.keys(board);if(keys.length>300)delete board[keys.sort((a,b)=>board[a].wins-board[b].wins||board[a].words-board[b].words)[0]];return row;};
export function chainBoard(r,limit=5){
  const rows=Object.values(r.chainScores||{}).sort((a,b)=>b.wins-a.wins||b.words-a.words||a.name.localeCompare(b.name)).slice(0,limit);
  return rows.length?`🏆 끝말잇기 순위: ${rows.map((x,i)=>`${i+1}. ${x.name} ${x.wins}승(${x.words}단어)`).join(' · ')}`:'아직 끝말잇기 기록이 없어요. !끝말잇기 로 시작해 보세요!';
}
const creditWin=(r,game)=>{if(game.lastUser&&game.words.length>1)scoreRow(r,game.lastUser,game.lastName).wins++;};
export function finishIdle(r,now){
  const game=r.wordChain;
  if(!game||now-game.lastAt<=CHAIN_IDLE_MS)return null;
  delete r.wordChain;creditWin(r,game);
  const count=game.words.length-1;
  return count>0?`⏰ 지난 끝말잇기는 ${count}번 이어졌어요! 마지막 승자: ${game.lastName}님 🏆`:null;
}

export function startChain(r,now,int){
  if(active(r,now))throw Error(`이미 끝말잇기 중이에요. 지금 단어: ${r.wordChain.words.at(-1)} · ${hint(r.wordChain)}`);
  const word=START_WORDS[int(0,START_WORDS.length-1)];
  r.wordChain={words:[word],lastUser:null,lastName:'',lastAt:now,startedAt:now};
  return `🔤 끝말잇기 시작! 첫 단어는 '${word}' · ${hint(r.wordChain)} (3분 동안 아무도 못 이으면 마지막 사람이 승리)`;
}

export function chainStatus(r,now){
  const game=active(r,now);
  if(!game)return '진행 중인 끝말잇기가 없어요. !끝말잇기 로 시작할 수 있어요.';
  return `🔤 끝말잇기 ${game.words.length-1}번째 · 지금 단어: ${game.words.at(-1)}${game.lastName?` (${game.lastName}님)`:''} · ${hint(game)}`;
}

export function stopChain(r,now){
  const game=active(r,now);delete r.wordChain;
  if(!game)throw Error('진행 중인 끝말잇기가 없어요.');
  creditWin(r,game);
  const count=game.words.length-1;
  return `🔤 끝말잇기 끝! ${count}번 이어졌어요.${game.lastName?` 마지막 승자: ${game.lastName}님 🏆`:''}`;
}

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
