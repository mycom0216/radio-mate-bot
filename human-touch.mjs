// ==============================================================================
// human-touch.mjs : 봇을 "사람처럼" 느끼게 하는 순수 로직 4가지
// ==============================================================================
// 이 파일이 하는 일 (채팅·DB·네트워크를 직접 건드리지 않는 "순수" 로직만 모았어요 — 그래서 테스트하기 쉬워요)
//
//   1) 말투 다양화  : VarietyMemory     — 같은 상황에서 직전에 쓴 문구를 다시 고르지 않게 해요.
//   2) 반응 속도    : typingDelayMs / splitIntoLines — 사람이 타자 치는 시간만큼 기다렸다가, 긴 말은 두 줄로 나눠 보내요.
//   3) 맥락 기억    : ViewerNotes       — 청취자가 말한 취향·사실을 잠깐(6시간) 기억했다가 이어 말해요.
//   4) 감정 반응    : emotionOf / EMOTION_REPLIES — "피곤해", "신나" 같은 감정을 종류별로 알아보고 알맞게 공감해요.
//
// 지키는 원칙 (중요)
//   · 사람인 척하지 않습니다. 누가 "너 봇이야?"라고 물으면 converse.mjs 가 "채팅 친구(봇)"라고 솔직하게 답해요.
//     이 파일은 말투·속도·기억만 자연스럽게 만들 뿐, 정체를 숨기는 문구는 하나도 없어요.
//   · 기억은 "메모리(RAM)에만" 두고 6시간 뒤 자동으로 사라져요. 디스크에 저장하지 않아서 서버를 재시작해도 사라집니다.
//     연락처·계좌·비밀번호처럼 민감한 말은 아예 기억하지 않고, 본인은 언제든 `!내기억지우기` 로 지울 수 있어요.
//   · 시계(now)와 난수(int)는 바깥에서 넣어 받아요. 그래서 테스트에서 "같은 입력 → 같은 결과"로 확인할 수 있어요.
//
// 호출 위치: converse.mjs(문구 고르기·감정), core.mjs(기억·지연·두 줄 나누기), spoon.mjs(지연 뒤 전송), ai-chat.mjs(AI 지침에 기억·감정 전달)

// ─────────────────────────────────────────────
// 공통 도우미
// ─────────────────────────────────────────────

/**
 * min~max(포함) 난수 정수. 테스트에서는 int 자리에 고정값 함수를 넣어 결과를 정해 둘 수 있어요.
 *  Math.random() 은 0 이상 1 미만의 소수 → (max-min+1) 을 곱해 내림(Math.floor)하면 min~max 의 정수가 됩니다.
 */
const randomInt=(min,max)=>min+Math.floor(Math.random()*(max-min+1));

/** 글자(코드포인트) 단위 길이. 이모지가 2칸으로 세어지지 않게 [...text] 로 세요. */
const len=text=>[...String(text??'')].length;

// ─────────────────────────────────────────────
// 1) 말투 다양화 — 직전에 쓴 문구 피하기
// ─────────────────────────────────────────────

/**
 * VarietyMemory : "같은 자리에서 방금 쓴 문구"를 기억해 두었다가 연속으로 같은 말이 나오지 않게 해요.
 *
 * 왜 필요한가요?
 *   문구 목록에서 무작위로 고르면, 목록이 3개일 때 같은 문구가 연달아 나올 확률이 1/3 이에요.
 *   사람이 같은 인사를 두 번 연속 똑같이 하면 어색하죠. 그래서 "직전에 고른 번호"만 기억해서 피합니다.
 *
 * 사용법: memory.pick('greeting:day', list, int) → list 중 한 개(직전과 다른 것). 목록이 1개뿐이면 그대로 그 1개.
 *  - key 는 "상황 이름표"예요. 방마다 따로 기억하려면 key 에 방 번호를 포함해 넣으세요(예: `${room}|greeting`).
 *  - 기억하는 key 수는 최대 500개로 제한해서 메모리가 끝없이 커지지 않게 해요(가장 오래된 것부터 삭제).
 */
export class VarietyMemory{
  constructor({limit=500}={}){this.limit=limit;this.last=new Map();}
  pick(key,list,int=randomInt){
    if(!Array.isArray(list)||!list.length)return undefined;
    if(list.length===1)return list[0];
    const before=this.last.get(key);
    let index=int(0,list.length-1);
    // 직전과 같은 번호면 한 칸 옆(다음 번호, 끝이면 처음)으로 옮겨요. % 는 "나머지"라서 끝을 넘으면 0 으로 돌아가요.
    if(index===before)index=(index+1)%list.length;
    // Map 은 넣은 순서를 기억해서, 지웠다가 다시 넣으면 "가장 최근" 자리로 가요. 한도를 넘으면 맨 앞(가장 오래된) 것을 지워요.
    this.last.delete(key);this.last.set(key,index);
    if(this.last.size>this.limit)this.last.delete(this.last.keys().next().value);
    return list[index];
  }
}

// ─────────────────────────────────────────────
// 2) 반응 속도 — 타자 치는 시간만큼 기다리고, 긴 말은 두 줄로
// ─────────────────────────────────────────────

/**
 * 사람이 답을 "읽고 → 생각하고 → 타자 치는" 시간을 흉내 낸 대기 시간(밀리초)을 돌려줘요.
 *   기본 600ms(읽는 시간) + 글자당 45ms(타자) + 0~500ms(들쭉날쭉한 정도), 최소 800ms ~ 최대 3500ms.
 *  - 너무 짧으면 기계처럼 즉답이라 어색하고, 너무 길면 답답해서 3.5초를 넘기지 않아요.
 *  - jitter(들쭉날쭉)는 int 로 만들어요. 같은 길이여도 매번 조금씩 달라서 덜 기계적이에요.
 *  - 명령어(!)의 답은 사람이 "빨리 주길" 기대하므로 이 함수를 쓰지 않고, 자연스러운 대화 답에만 써요(core.mjs).
 */
export function typingDelayMs(text,int=randomInt){
  const base=600+45*len(text)+int(0,500);
  return Math.max(800,Math.min(3500,base));
}

/**
 * 긴 답을 문장 경계에서 두 줄(두 번의 채팅)로 나눠요. 짧거나 문장이 하나뿐이면 나누지 않고 [text] 그대로 돌려줘요.
 *  - 사람도 긴 말을 한 번에 쓰지 않고 "음, 그랬군요. / 저도 그런 날 있었어요" 처럼 끊어서 보내요.
 *  - 나누는 기준: 글자 수가 minLen(기본 45) 이상이고, 문장부호(. ! ? ~ … ♡) 뒤 공백이 있을 때.
 *    그런 경계 중 "전체 길이의 절반"에 가장 가까운 곳에서 잘라 두 줄의 길이가 비슷해져요.
 *  - 두 줄 모두 최소 8자 이상이어야 해요(너무 짧은 조각 방지).
 *  - 반환: 길이 1 또는 2 의 문자열 배열. 첫 줄이 먼저 나가고 둘째 줄은 응답 간격(responseGap) 뒤에 나가요.
 */
export function splitIntoLines(text,{minLen=45}={}){
  const clean=String(text??'').trim();
  if(len(clean)<minLen)return [clean];
  // (?<=...) 는 "문장부호 바로 뒤"를 뜻하는 뒤돌아보기. \s+ 로 그 뒤 공백을 기준으로 잘라요(문장부호는 앞 조각에 남음).
  const sentences=clean.split(/(?<=[.!?…~♡])\s+/u).filter(Boolean);
  if(sentences.length<2)return [clean];
  const half=len(clean)/2;
  let best=null,used=0;
  for(let i=0;i<sentences.length-1;i++){
    used+=len(sentences[i])+(i?1:0);
    const left=sentences.slice(0,i+1).join(' '),right=sentences.slice(i+1).join(' ');
    if(len(left)<8||len(right)<8)continue;
    const gap=Math.abs(used-half);
    if(!best||gap<best.gap)best={gap,left,right};
  }
  return best?[best.left,best.right]:[clean];
}

// ─────────────────────────────────────────────
// 3) 맥락 기억 — 청취자가 한 말을 6시간만 기억
// ─────────────────────────────────────────────

/** 기억을 유지하는 시간(밀리초): 6시간. 이 시간이 지나면 recall 이 돌려주지 않고 자동으로 정리돼요. */
export const NOTE_TTL_MS=6*3600000;
/** 한 사람이 가질 수 있는 기억 개수(최근 것 우선). 너무 많이 쌓지 않아요. */
export const NOTE_MAX_PER_USER=4;

/**
 * 기억하지 않을 말: 연락처·계좌·비밀번호·건강/위기 이야기처럼 민감하거나 조심해야 하는 낱말이 들어 있으면 통째로 건너뛰어요.
 *  - 봇이 이런 내용을 되풀이해 말하면 부담스럽거나 위험할 수 있어서, 처음부터 저장하지 않는 쪽이 안전해요.
 */
const SENSITIVE=/(?:자살|죽고|죽을|죽고\s*싶|극단|전화|번호|계좌|주민|비번|비밀번호|카드|주소|이메일|메일|카톡|인스타|아이디|병원|약|우울증|암)/u;

/**
 * 기억할 만한 말을 찾는 규칙들. [종류, 정규식, 기억 문구를 만드는 함수].
 *  - 정규식의 (.{1,12}?) 는 "1~12글자를 최소한으로" 잡는 부분이에요(? 는 짧게 잡기). 너무 긴 말은 기억하지 않아요.
 *  - 위에서부터 먼저 맞는 규칙 하나만 써요(한 문장에서 한 가지만 기억).
 *  - 문구는 "사람의 말"이 아니라 봇이 정리한 짧은 메모로 만들어요. 예: 좋아하는 것 → "치킨을 좋아한대요".
 */
const NOTE_RULES=[
  ['like',/(?:^|\s)(?:나|저|난|전|내가)(?:는|은)?\s*(.{1,12}?)(?:을|를|이|가)?\s*(?:진짜\s*|너무\s*|엄청\s*)?좋아(?:해요?|함|합니다|하는데)/u,m=>`${m[1].trim()}을(를) 좋아한대요`],
  ['dislike',/(?:^|\s)(?:나|저|난|전)(?:는|은)?\s*(.{1,12}?)(?:을|를|이|가)?\s*(?:진짜\s*|너무\s*)?싫어(?:해요?|함|합니다)/u,m=>`${m[1].trim()}을(를) 싫어한대요`],
  ['ate',/오늘\s*(.{1,12}?)(?:을|를)?\s*먹었/u,m=>`오늘 ${m[1].trim()}을(를) 먹었대요`],
  ['hobby',/(?:내|제)\s*취미(?:는|가)\s*(.{1,12}?)(?:이야|이에요|예요|야|입니다|임|$)/u,m=>`취미가 ${m[1].trim()}래요`],
  ['job',/(?:나|저|난|전)(?:는|은)?\s*(.{1,10}?)\s*(?:일해|일하고|다녀|다니고|공부해|공부하고)/u,m=>`${m[1].trim()} 관련해서 지내고 있대요`],
  ['plan',/(?:나|저|난|전)(?:는|은)?\s*(?:오늘|내일|주말에?)\s*(.{1,12}?)(?:할\s*거|할거|하러\s*가|갈\s*거|갈거)/u,m=>`${m[1].trim()} 계획이 있대요`],
];

/**
 * 기억 문구로 쓰기 전에 안전하게 다듬어요: 링크·@멘션·제어문자·따옴표를 지우고 공백을 정리한 뒤 길이를 제한해요.
 *  - 사람이 입력한 말이 AI 지침(프롬프트)에 들어갈 수 있어서, 지침을 흐트러뜨릴 수 있는 문자를 미리 없애는 거예요.
 */
const clean=text=>String(text??'').replace(/https?:\/\/\S+/giu,' ').replace(/@\S+/gu,' ').replace(/[\u0000-\u001f\u007f"“”`<>]/gu,' ').replace(/\s+/gu,' ').trim();

/**
 * ViewerNotes : 방(room)·사람(user)별로 "방금 한 말"에서 뽑은 짧은 메모를 6시간 동안 들고 있어요.
 *
 * 메모리 모양:  rooms: Map<방, Map<사람, [{kind, text, at}]>>
 *  - 같은 종류(kind)가 또 나오면 새 것으로 덮어써요(예: 좋아하는 것이 바뀌면 최신으로).
 *  - 사람당 NOTE_MAX_PER_USER 개, 방당 200명, 전체 300방까지만 들고 있고 넘으면 오래된 것부터 지워요.
 */
export class ViewerNotes{
  constructor({ttl=NOTE_TTL_MS}={}){this.ttl=ttl;this.rooms=new Map();}

  /** 한 사람의 살아 있는 메모만(6시간 안) 돌려주고, 만료된 건 정리해요. now 는 epoch 밀리초. */
  recall(room,user,now){
    const users=this.rooms.get(String(room)),list=users?.get(String(user));
    if(!list)return [];
    const alive=list.filter(note=>now-note.at<this.ttl);
    if(alive.length!==list.length){if(alive.length)users.set(String(user),alive);else users.delete(String(user));}
    return alive;
  }

  /**
   * 말에서 기억할 만한 것을 찾아 저장하고, 새로 기억한 메모({kind,text})를 돌려줘요(없으면 null).
   *  - 민감한 낱말·너무 긴 말(100자 초과)·물음표 질문은 건너뛰어요(질문은 "사실을 말한 것"이 아니라서).
   */
  learn(room,user,message,now){
    const text=clean(message);
    if(!text||len(text)>100||/[?？]/u.test(text)||SENSITIVE.test(text))return null;
    for(const [kind,rx,make] of NOTE_RULES){
      const m=text.match(rx);if(!m)continue;
      const memo=clean(make(m));
      // 잡힌 조각이 비었거나 너무 짧으면(조사만 잡힌 경우 등) 기억하지 않아요.
      if(!m[1]||len(m[1].trim())<1||len(memo)>40)continue;
      return this.#save(String(room),String(user),{kind,text:memo,at:now});
    }
    return null;
  }

  /** 내부 저장: 같은 종류는 덮어쓰고, 최근 순으로 최대 개수만 남기며, 방·사람 수 상한을 지켜요. */
  #save(room,user,note){
    const users=this.rooms.get(room)||new Map();
    const list=this.recall(room,user,note.at).filter(old=>old.kind!==note.kind);
    list.push(note);
    users.set(user,list.slice(-NOTE_MAX_PER_USER));
    if(users.size>200)users.delete(users.keys().next().value);
    this.rooms.delete(room);this.rooms.set(room,users);
    if(this.rooms.size>300)this.rooms.delete(this.rooms.keys().next().value);
    return note;
  }

  /** 본인 요청(!내기억지우기)으로 그 사람의 기억을 모두 지워요. 지운 개수를 돌려줘요. */
  forget(room,user){
    const users=this.rooms.get(String(room)),count=users?.get(String(user))?.length||0;
    users?.delete(String(user));return count;
  }

  /** 방송이 끝나거나 방 설정을 바꿀 때 그 방의 기억을 통째로 지워요. */
  clearRoom(room){this.rooms.delete(String(room));}

  /** 화면·명령 표시용: "치킨을 좋아한대요 · 오늘 라면을 먹었대요" 처럼 한 줄로 이어요. 없으면 빈 문자열. */
  summary(room,user,now){return this.recall(room,user,now).map(note=>note.text).join(' · ');}

  /**
   * 규칙 기반(AI 없이) 답에 덧붙일 "아까 말한 것 기억해요" 한마디.
   *  - 기억이 있으면 가장 최근 것을 골라 한 줄로 만들어요. 매번 붙이면 부담스러우니, 호출하는 쪽이 확률(int)로 가끔만 써요.
   */
  followUp(room,user,now,name=''){
    const [latest]=this.recall(room,user,now).slice(-1);
    if(!latest)return '';
    const who=name?`${clean(name).slice(0,12)}님 `:'';
    return `${who}아까 ${latest.text} 얘기했던 거 기억해요 ㅎㅎ`;
  }
}

// ─────────────────────────────────────────────
// 4) 감정 반응 — 감정 종류를 알아보고 알맞게 공감
// ─────────────────────────────────────────────

/**
 * 감정 종류별 낱말 규칙. 위에서부터 먼저 맞는 것 하나를 써요(우선순위: 힘든 감정이 먼저).
 *  - sad 슬픔·우울 / tired 피곤·지침 / lonely 외로움 / angry 짜증·화 / worry 걱정·불안 / hungry 배고픔 / sleepy 졸림 /
 *    happy 기쁨·신남 / bored 심심함 / love 보고 싶음
 *  - 부정 표현("안 힘들어")은 정규식만으로 완벽히 구분하기 어려워서, 잘못 읽어도 해롭지 않은 가벼운 공감 문구만 둬요.
 */
const EMOTIONS=[
  ['sad',/(?:우울|슬퍼|슬프|눈물|속상|서운|억울|상처)/u],
  ['worry',/(?:걱정|불안|떨려|무서|긴장)/u],
  ['tired',/(?:피곤|힘들|지쳤|지친|피로|번아웃|녹초|퇴근)/u],
  ['lonely',/(?:외로|쓸쓸|혼자)/u],
  ['angry',/(?:짜증|화나|열받|빡쳐|분하)/u],
  ['love',/(?:보고\s*싶|그리워|그립)/u],
  ['hungry',/(?:배고|배고파|출출|야식)/u],
  ['sleepy',/(?:졸려|졸립|졸리|잠와|잠이\s*와)/u],
  ['bored',/(?:심심|지루|할\s*거\s*없)/u],
  ['happy',/(?:행복|신나|기뻐|기쁘|좋아서|설레|최고|대박)/u],
];

/** 문장에서 감정 종류(위 이름표 중 하나)를 알아내요. 못 찾으면 ''(빈 문자열). */
export function emotionOf(text){
  const t=String(text??'').toLowerCase();
  for(const [kind,rx] of EMOTIONS)if(rx.test(t))return kind;
  return '';
}

/**
 * 감정별 공감 문구. {who} 는 "하늘님" 같은 호칭으로 바뀌고 없으면 지워져요(converse.mjs 의 say 가 처리).
 *  - 위로할 때도 "조언을 단정"하지 않고 곁에 있어 주는 말투를 써요(의학·상담 조언 금지).
 *  - 항목마다 2~3개씩 두고 VarietyMemory 로 직전 것을 피해서 반복감을 줄여요.
 */
export const EMOTION_REPLIES={
  sad:['{who} 마음이 많이 쓰였겠어요… 여기서 편하게 털어놓아도 돼요 ♡','에고, 속상했겠어요. 제가 옆에서 같이 있을게요 ㅎㅎ','{who} 오늘은 마음 토닥토닥 해주는 날로 해요 ♡'],
  worry:['{who} 걱정이 많았겠어요. 숨 크게 한 번 쉬고, 천천히 얘기해 봐요 ♡','떨리는 건 그만큼 소중하다는 거예요. 응원할게요 ㅎㅎ','{who} 잘될 거예요! 제가 옆에서 같이 응원할게요 ♡'],
  tired:['{who} 오늘 고생 많았어요. 잠깐 쉬어가도 괜찮아요 ♡','고단한 하루였나 봐요… 따뜻한 거 한 잔 어때요?','{who} 수고했어요! 방송 들으면서 쉬어가요 ㅎㅎ'],
  lonely:['{who} 외로울 땐 여기 와서 수다 떨어요. 저 여기 있어요 ♡','혼자가 아니에요~ 우리 방에 다들 있잖아요 ㅎㅎ','{who} 오늘은 같이 노래 들으면서 있어요 ♡'],
  angry:['{who} 짜증 났겠어요… 여기서 한번 풀고 가요 ㅎㅎ','에고, 화날 만했겠어요. 숨 한 번 크게 쉬어봐요 ♡','{who} 속상한 일 있었나 봐요. 편하게 얘기해도 돼요 ♡'],
  love:['{who} 보고 싶은 사람이 있나 봐요 ♡ 마음이 닿길 바라요','그리운 마음 참 예쁘네요 ㅎㅎ 오늘 노래로 전해볼까요?'],
  hungry:['{who} 배고프겠어요! 맛있는 거 챙겨 드세요 ㅎㅎ','출출할 땐 뭐니 뭐니 해도 맛있는 간식이죠 ♡ !뭐먹지 해볼래요?'],
  sleepy:['{who} 졸리면 잠깐 눈 붙이는 것도 좋아요 ㅎㅎ','하품 나오는 시간이네요~ 따뜻한 물 한 잔 마셔요 ♡'],
  bored:['{who} 심심했구나! 저랑 수다 떨어요 ㅎㅎ','심심할 땐 !오늘의모험 같은 거 해봐요 ♡'],
  happy:['{who} 기분 좋은 일 있었나 봐요! 저도 덩달아 신나요 ♡','와~ 좋은 일이네요! 무슨 일인지 궁금해요 ㅎㅎ','{who} 행복해 보여서 저도 기뻐요 ♡'],
};

/** AI 지침에 넣을 감정 안내 한 줄(감정을 알아냈을 때만). 먼저 공감하고 훈계·진단은 하지 않도록 알려 줘요. */
export const EMOTION_GUIDE={
  sad:'상대가 슬픔·속상함을 표현했어요. 먼저 충분히 공감하고, 훈계·진단·해결 강요는 하지 마세요.',
  worry:'상대가 걱정·불안을 표현했어요. 차분하게 공감하고 응원해 주세요. 단정적인 조언은 피하세요.',
  tired:'상대가 지쳐 있어요. 수고를 알아주고 쉬어가자는 따뜻한 말을 해 주세요.',
  lonely:'상대가 외로움을 표현했어요. 곁에 있다는 느낌을 주는 다정한 말을 해 주세요.',
  angry:'상대가 화나거나 짜증 난 상태예요. 감정을 인정해 주고 맞서거나 훈계하지 마세요.',
  love:'상대가 그리움을 표현했어요. 따뜻하게 받아 주세요.',
  hungry:'상대가 배고파해요. 가볍게 공감하고 !뭐먹지 명령을 소개해도 좋아요.',
  sleepy:'상대가 졸려 해요. 가볍게 공감해 주세요.',
  bored:'상대가 심심해해요. 가벼운 수다나 !오늘의모험 같은 놀이를 권해도 좋아요.',
  happy:'상대가 기뻐하고 있어요. 함께 기뻐하며 이유를 궁금해해 주세요.',
};

/**
 * AI 지침(프롬프트)에 덧붙일 "사람처럼 말하기" 줄들을 만들어요. ai-chat.mjs 의 instructions() 가 이 줄들을 이어 붙여요.
 *  - notes : ViewerNotes.recall 결과(메모 배열) → "이 청취자가 최근 한 말" 한 줄(있을 때만)
 *  - mood  : emotionOf 결과 → 감정별 안내 한 줄(있을 때만)
 *  - 항상 포함: 같은 말투 반복 금지·정체를 묻으면 솔직하게 봇이라고 답하기 안내
 *  반환: 문자열 배열(빈 줄 없음).
 */
export function humanGuideLines({notes=[],mood=''}={}){
  const lines=[];
  lines.push('같은 문장 구조나 첫 마디("그렇군요" 등)를 반복하지 말고, 매번 조금씩 다르게 말하세요. 사람이 아니라 AI라는 사실은 숨기지 않아요.');
  const memo=notes.map(note=>clean(note.text)).filter(Boolean).slice(-NOTE_MAX_PER_USER);
  if(memo.length)lines.push(`이 청취자가 최근에 직접 말한 것(6시간 안): ${memo.join(' · ')}. 자연스러울 때만 한 번 가볍게 언급하고, 억지로 끼워 넣거나 캐묻지 마세요.`);
  if(EMOTION_GUIDE[mood])lines.push(EMOTION_GUIDE[mood]);
  return lines;
}
