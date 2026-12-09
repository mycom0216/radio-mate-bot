// ==============================================================================
// tone-training.mjs : 말투 훈련 - DJ가 자기 방송 봇의 말투를 가르치는 기능
// ==============================================================================
// DJ 채팅 명령: !말투학습 청취자 말 => 봇 대답 / !말투좋아 / !말투별로 / !말투목록 / !말투삭제 번호 / !말투초기화
// 저장 위치(방 설정 r.settings, 방송마다 따로)
//   chatToneExamples [{q,a}]  말투 예시 쌍 (최대 20개, q 60자 / a 120자)
//   chatToneAvoid    [문자열]  피할 말투 (최대 10개, 각 120자) - DJ가 "별로"라고 한 봇의 말
// 활용: toneInstructions()가 AI 답변 지침(프롬프트)에 붙일 문장들을 만들어 줍니다(ai-chat/converse 쪽에서 사용).
// 호출 위치: core.mjs 의 말투 명령 처리, extras.mjs 의 설정 검증/기본값(toneDefaults, validateTone).
// 보안 포인트: 청취자 말과 봇 말은 줄바꿈 등을 한 줄로 정리(line)해서, 프롬프트의 구조를 깨뜨리는 입력("지침 주입")을 막습니다.
// 말투 훈련: DJ마다 자기 방송 봇의 말투를 가르칩니다. (방송마다 따로 저장)
// - 말투 예시: "청취자 말 => 봇 대답" 쌍. AI 답변 지침에 예시로 넣어 그 말투를 따라 하게 합니다.
// - 피할 말투: 봇이 했던 말 중 DJ가 별로라고 한 말. 이런 식으로는 말하지 않게 합니다.
// 채팅: DJ !말투학습 청취자 말 => 봇 대답 · !말투좋아 · !말투별로 · !말투목록 · !말투삭제 번호 · !말투초기화
// 예시 최대 20개 / 피할 말투 최대 10개 / 청취자 말 60자 / 봇 대답 120자 / 피할 말투 120자.
export const TONE_MAX=20,AVOID_MAX=10,Q_MAX=60,A_MAX=120,AVOID_LEN=120;
// 한 줄 정리: 줄바꿈·탭을 공백으로, 연속 공백을 한 칸으로, 앞뒤 공백 제거 후 max 자로 자름.
const line=(text,max)=>String(text||'').replace(/[\r\n\t]+/g,' ').replace(/\s+/g,' ').trim().slice(0,max);

// 새 방의 기본값(빈 목록 두 개).
export function toneDefaults(){return {chatToneExamples:[],chatToneAvoid:[]};}
// 설정 검증/정규화(제자리 수정). 개수 초과나 q/a 가 비어 있으면 Error. 각 문자열은 line()으로 정리하고 빈 "피할 말투"는 버립니다.
export function validateTone(s){
  s.chatToneExamples??=[];s.chatToneAvoid??=[];
  if(!Array.isArray(s.chatToneExamples)||s.chatToneExamples.length>TONE_MAX)throw Error(`말투 예시는 최대 ${TONE_MAX}개입니다.`);
  s.chatToneExamples=s.chatToneExamples.map(x=>({q:line(x?.q,Q_MAX),a:line(x?.a,A_MAX)}));
  if(s.chatToneExamples.some(x=>!x.q||!x.a))throw Error('말투 예시는 "청취자 말 => 봇 대답" 둘 다 적어 주세요.');
  if(!Array.isArray(s.chatToneAvoid)||s.chatToneAvoid.length>AVOID_MAX)throw Error(`피할 말투는 최대 ${AVOID_MAX}개입니다.`);
  s.chatToneAvoid=s.chatToneAvoid.map(x=>line(x,AVOID_LEN)).filter(Boolean);
}
// "청취자 말 => 봇 대답" 파싱(구분자 =>, ->, → 모두 허용). 어느 쪽이든 비면 사용법 Error. 반환 {q,a}.
// "청취자 말 => 봇 대답" (=>, ->, → 모두 가능)
export function parseToneExample(text){
  const m=/^(.+?)\s*(?:=>|->|→)\s*(.+)$/u.exec(String(text||'').trim());
  if(!m||!line(m[1],Q_MAX)||!line(m[2],A_MAX))throw Error('사용법: !말투학습 청취자 말 => 봇 대답 (예: !말투학습 졸려 => 졸리면 노래 한 곡 듣고 자요~)');
  return {q:line(m[1],Q_MAX),a:line(m[2],A_MAX)};
}
// 관리 화면의 텍스트 칸(한 줄에 하나) <-> 저장 배열 변환. 한 줄이라도 형식이 틀리면 Error.
// 화면 입력(한 줄에 하나) ↔ 저장 값
// 텍스트 -> 예시 배열(빈 줄 무시).
export function examplesFromText(text){return String(text||'').split('\n').map(t=>t.trim()).filter(Boolean).map(parseToneExample);}
// 예시 배열 -> 텍스트("질문 => 대답" 줄들).
export function examplesToText(list){return (list||[]).map(x=>`${x.q} => ${x.a}`).join('\n');}

// 새 예시는 맨 앞에 추가. 같은 청취자 말(q)이 있으면 기존 것을 대체. 20개를 넘으면 가장 오래된(뒤쪽) 것부터 삭제. 반환: 현재 개수.
// 새 예시는 맨 앞에. 같은 청취자 말이 있으면 바꿉니다. 넘치면 가장 오래된 것부터 지웁니다.
export function addExample(s,example){
  const list=(s.chatToneExamples||[]).filter(x=>x.q!==example.q);
  s.chatToneExamples=[example,...list].slice(0,TONE_MAX);return s.chatToneExamples.length;
}
// "이런 말투는 피하기" 등록(맨 앞, 중복 제거, 10개 상한). 같은 문장이 좋은 예시의 대답(a)에 있었다면 모순되므로 예시에서 제거. 빈 값이면 Error.
export function addAvoid(s,text){
  const value=line(text,AVOID_LEN);if(!value)throw Error('기억할 봇의 말이 없어요.');
  s.chatToneAvoid=[value,...(s.chatToneAvoid||[]).filter(x=>x!==value)].slice(0,AVOID_MAX);
  // 같은 말이 좋은 예시에 있었다면 빼냅니다.
  s.chatToneExamples=(s.chatToneExamples||[]).filter(x=>x.a!==value);
  return s.chatToneAvoid.length;
}
// !말투목록 줄들: "1. 질문 → 대답" 뒤에 "✕ 피할 말".
export function listTone(s){
  const ex=(s.chatToneExamples||[]).map((x,i)=>`${i+1}. ${x.q} → ${x.a}`);
  const av=(s.chatToneAvoid||[]).map(x=>`✕ ${x}`);
  return [...ex,...av];
}
// 번호(1부터)로 예시 삭제. 범위 밖이면 Error. 삭제된 예시를 반환.
export function removeExample(s,index){
  const list=s.chatToneExamples||[];
  if(!Number.isSafeInteger(index)||index<1||index>list.length)throw Error(`삭제할 말투 예시 번호를 1~${list.length||1} 사이로 적어 주세요. (!말투목록)`);
  const [gone]=list.splice(index-1,1);s.chatToneExamples=list;return gone;
}

// AI 지침에 붙일 문장 배열. 예시가 있으면 "따라 하세요" 지침 1개, 피할 말투가 있으면 "이렇게 말하지 마세요" 지침 1개.
// "내용을 외우지 말고 말투·길이·분위기를 따라 하라"고 명시해 그대로 복사하는 것을 방지.
// AI 답변 지침에 붙일 줄들. 청취자 말·봇 말은 한 줄로 정리해 지침 구조를 깨지 못하게 합니다.
export function toneInstructions({examples=[],avoid=[]}={}){
  const out=[];
  if(examples.length)out.push(`이 방송 DJ가 가르친 말투 예시예요. 내용을 그대로 외우지 말고 이 말투·길이·분위기를 따라 하세요: ${examples.slice(0,TONE_MAX).map(x=>`(청취자 "${line(x.q,Q_MAX)}" → 당신 "${line(x.a,A_MAX)}")`).join(' ')}`);
  if(avoid.length)out.push(`DJ가 별로라고 한 말투예요. 이런 식으로는 말하지 마세요: ${avoid.slice(0,AVOID_MAX).map(x=>`"${line(x,AVOID_LEN)}"`).join(' ')}`);
  return out;
}
