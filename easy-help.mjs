// 쉬운 도움말: 청취자·DJ가 어렵지 않게 쓰도록 "짧고 굵은" 안내만 만듭니다.
//
// 쓰이는 곳(core.mjs):
//   · !시작 / !처음            → startText()   처음 온 청취자용 3줄 안내
//   · !도움말 신청곡|게임|정보|DJ → helpTopic()   주제별 한 줄 안내 (기존 !도움말, !도움말 2 는 그대로)
//   · "도움말" 같은 느낌표 없는 말 → isHelpAsk() 로 감지해 startText() 답장
//   · 틀린 명령어(!출선)        → suggestCommand() 가 가장 비슷한 명령어를 찾아 "혹시 !출석?" 안내
//
// 모든 문구는 한 번에 읽히도록 100자 안팎으로 유지합니다. (스푼 채팅 한 줄 최대 200자)

/** 느낌표 없이 이 말만 입력하면 도움말로 알려 줍니다. 띄어쓰기는 무시하고, 문장 일부가 아니라 "이 말 전체"일 때만 반응합니다. */
const HELP_WORDS=new Set(['도움말','도움','사용법','명령어','도와줘','뭐할수있어','어떻게해','어떻게써','어떻게하나요','쓰는법']);

/** 느낌표 없이 한 도움말 요청인지 확인합니다. 예) "도움말" → true / "도움말 좀 알려줄래요 방송 재밌어요" → false */
export function isHelpAsk(text){
  const t=String(text||'').replace(/[\s?!.~]+/gu,'');
  return t.length>0&&t.length<=8&&HELP_WORDS.has(t);
}

/** 처음 온 사람용 3단계 안내. 가장 짧고 확실한 세 가지(출석·내정보·신청곡)만 알려 줍니다. */
export function startText(){
  return '처음이세요? 👋 ① !출석 ② !내정보 ③ !신청곡 노래제목 — 더 보기: !도움말 게임 · !도움말 신청곡 · !도움말 정보';
}

/** 주제 이름 정리: 영문 대소문자·"디제이"·"디제이도움말" 같은 말을 같은 주제로 모읍니다. 모르는 주제면 null. */
export function helpTopicName(arg){
  const t=String(arg||'').trim().toLowerCase();
  if(['신청곡','노래','곡'].includes(t))return '신청곡';
  if(['게임','놀이','재미'].includes(t))return '게임';
  if(['정보','내정보','랭킹'].includes(t))return '정보';
  if(['dj','디제이','비제이','bj'].includes(t))return 'DJ';
  return null;
}

/**
 * 주제별 한 줄 도움말.
 * @param {string} topic helpTopicName() 이 돌려준 이름
 * @param {object} s     방 설정(켜진 게임만 보여 주려고 사용)
 * 반환 문구는 항상 200자 이내입니다.
 */
export function helpTopic(topic,s={}){
  if(topic==='신청곡')return '🎵 신청: !신청곡 제목 | 내 차례: !내순번 | 지금 곡: !현재곡 | 다음 곡: !다음곡';
  if(topic==='정보')return 'ℹ️ !내정보 | !랭킹 | !킵 | !운세 | !방송시간 | !출석랭킹 | !날짜 | !위로';
  if(topic==='DJ')return '🎙 DJ 필수: !빠른설정(한 번에 세팅) | !설정점검 | !봇상태 | !봇통계 | !봇상한 20 | !조용 on | !봇수다 조용 | !귀염 약하게 | !자리비움 → !복귀';
  const games=['!복권'];
  if(s.fishing)games.push('!낚시');
  if(s.odd)games.push('!홀','!짝');
  if(s.roulette)games.push('!룰렛');
  if(s.rps)games.push('!가위바위보');
  if(s.dice)games.push('!주사위');
  if(s.numberGuess)games.push('!숫자맞히기');
  if(s.quiz)games.push('!퀴즈');
  games.push('!초성','!끝말잇기');
  return `🎮 ${games.join(' · ')} (켜진 것만 돼요)`;
}

/** 두 낱말의 편집 거리(글자 추가·삭제·바꾸기 최소 횟수). 예) 출선→출석 = 1, 낚싯→낚시 = 1 */
export function editDistance(a,b){
  const x=[...a],y=[...b];
  let prev=Array.from({length:y.length+1},(_,i)=>i);
  for(let i=1;i<=x.length;i++){
    const cur=[i];
    for(let j=1;j<=y.length;j++)cur[j]=Math.min(prev[j]+1,cur[j-1]+1,prev[j-1]+(x[i-1]===y[j-1]?0:1));
    prev=cur;
  }
  return prev[y.length];
}

/**
 * 틀리게 친 명령어와 가장 비슷한 진짜 명령어를 찾습니다. 없으면 null.
 * 규칙: 2글자 이상, 한글 포함, 이미 진짜 명령어면 null.
 *       편집 거리 1 이하 또는 "앞부분 일치"(내정 → 내정보)면 후보.
 *       후보가 여러 개면 거리가 가장 작은 것, 같으면 목록에서 먼저 나온 것.
 * 예) suggestCommand('출선', ['출석','킵']) → '출석'
 */
export function suggestCommand(word,known){
  const w=String(word||'');
  if(w.length<2||!/[가-힣]/u.test(w)||known.includes(w))return null;
  const limit=1; // 한 글자 차이만: 두 글자 이상 다르면 다른 봇 명령어·퀴즈 오답일 수 있어 조용히 둡니다 (예: !노래추천 ≠ !메뉴추천)
  let best=null,bestDistance=99;
  for(const c of known){
    if(!/[가-힣]/u.test(c))continue;
    let d=editDistance(w,c);
    if(c.length>w.length&&c.startsWith(w))d=Math.min(d,1);
    if(d<=limit&&d<bestDistance){best=c;bestDistance=d;}
  }
  return best;
}

/** 추천 안내 문구. 예) "혹시 !출석 인가요? 🙂" */
export function suggestText(command){
  return `혹시 !${command} 인가요? 🙂`;
}
