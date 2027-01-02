// 백업 복원 화면 정리: 설정 백업에 "이름표(이유)"를 붙이고, 복원하면 무엇이 바뀌는지 미리 알려 줍니다.
//
// 배경: 예전에는 백업 목록에 시각만 보여서 "어느 시점으로 돌아가야 하는지" 알기 어려웠습니다.
//   · 이제 백업을 만드는 순간의 이유('빠른 설정 직전', '메뉴판 초기화 직전' 등)를 함께 저장하고(core.mjs Store.backup),
//   · 복원 버튼을 누르면 서버(POST /api/restore-preview)가 describeDiff() 로 "지금 설정 → 백업 설정" 차이를 계산해 확인 창에 보여 줍니다.
//
// 이 파일은 순수 함수만 있어서(저장소·시간 의존 없음) 테스트하기 쉽습니다. settings 객체 두 개를 받아 문장 배열을 돌려줍니다.

/** 이유가 비어 있는 예전 백업에 보여 줄 기본 이름표. */
export const DEFAULT_BACKUP_LABEL='자동 백업';

/** 백업 이유 문자열 정리: 빈 값이면 기본 이름표, 길면 40자로 자름. (화면·DB에 그대로 보이므로 짧게 유지) */
export function backupLabel(reason){
  const text=String(reason||'').trim();
  return text?[...text].slice(0,40).join(''):DEFAULT_BACKUP_LABEL;
}

/** 켜져 있는 게임 개수(낚시·홀짝·가위바위보·주사위·숫자맞히기·퀴즈·룰렛). 복원 미리보기에서 비교합니다. */
export function gamesOn(s){
  return ['fishing','odd','rps','dice','numberGuess','quiz','roulette','slots','sponsorWheel'].filter(k=>s?.[k]).length;
}

/**
 * "지금 설정(current) → 백업 설정(backup)"으로 복원했을 때 눈에 띄게 바뀌는 항목들을 문장으로 돌려줍니다.
 * 비교 항목: 메뉴판 개수 · 퀴즈 문제 수 · 켜진 게임 수 · 신청곡 받기 · 출석 · 정규시간 · 조용 모드 · 봇 대화 방식(chatMode) · 공지/환영 문구
 * 그 밖의 세부 값(가격, 확률 등)은 일일이 나열하지 않고 "그 밖의 세부 설정 N곳"으로 묶어서 알려 줍니다.
 * 차이가 전혀 없으면 빈 배열입니다.
 */
export function describeDiff(current,backup){
  const out=[];
  const count=(a,b,label,unit)=>{if(a!==b)out.push(`${label} ${a}${unit} → ${b}${unit}`);};
  count(Object.keys(current.donationReactions||{}).length,Object.keys(backup.donationReactions||{}).length,'메뉴판','개');
  count((current.quizQuestions||[]).length,(backup.quizQuestions||[]).length,'퀴즈','문제');
  count(gamesOn(current),gamesOn(backup),'켜진 게임','개');
  const onOff=(a,b,label)=>{if(!!a!==!!b)out.push(`${label} ${a?'켬':'끔'} → ${b?'켬':'끔'}`);};
  onOff(current.requests!==false,backup.requests!==false,'신청곡 받기');
  onOff(current.attendance!==false,backup.attendance!==false,'출석');
  onOff(current.quiet,backup.quiet,'조용 모드');
  const text=(a,b,label)=>{if(String(a||'')!==String(b||''))out.push(`${label} 바뀜`);};
  text(current.regularSchedule,backup.regularSchedule,'정규시간');
  text(current.chatMode,backup.chatMode,'봇 대화 방식');
  text(current.notice,backup.notice,'공지 문구');
  text(current.welcome,backup.welcome,'환영 문구');
  // 위에서 이름 붙여 설명한 키들을 뺀 나머지 중 값이 다른 최상위 키 개수
  const named=new Set(['donationReactions','quizQuestions','fishing','odd','rps','dice','numberGuess','quiz','roulette','slots','sponsorWheel','requests','attendance','quiet','regularSchedule','chatMode','notice','welcome']);
  const keys=new Set([...Object.keys(current||{}),...Object.keys(backup||{})]);
  let others=0;
  for(const key of keys)if(!named.has(key)&&JSON.stringify(current?.[key])!==JSON.stringify(backup?.[key]))others++;
  if(others)out.push(`그 밖의 세부 설정 ${others}곳`);
  return out;
}

/** 확인 창에 띄울 문장. 예) "복원하면 이렇게 바뀌어요: 메뉴판 7개 → 0개, 켜진 게임 6개 → 0개" */
export function diffMessage(current,backup){
  const lines=describeDiff(current,backup);
  return lines.length?`복원하면 이렇게 바뀌어요: ${lines.join(', ')}`:'지금 설정과 같아서 바뀌는 것이 없어요.';
}

/**
 * !설정이력 답변: 최근 백업(=설정이 바뀌기 직전 모습)을 최신순으로 나열합니다.
 * rows: [{time(ms), reason}] 최신순. 한국 시간 "월/일 시:분 이유" 형식, 200자를 넘지 않게 자릅니다.
 */
export function historyText(rows,limit=5){
  if(!rows.length)return '📜 아직 설정 변경 기록이 없어요.';
  const fmt=ms=>{const d=new Date(ms+9*3600000);return `${d.getUTCMonth()+1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2,'0')}:${String(d.getUTCMinutes()).padStart(2,'0')}`;};
  const body=rows.slice(0,limit).map(x=>`${fmt(x.time)} ${backupLabel(x.reason)}`).join(' · ');
  return `📜 최근 설정 변경(직전 상태로 백업됨): ${body} — 되돌리기: !설정되돌리기`.slice(0,200);
}
