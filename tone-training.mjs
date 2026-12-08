// 말투 훈련: DJ마다 자기 방송 봇의 말투를 가르칩니다. (방송마다 따로 저장)
// - 말투 예시: "청취자 말 => 봇 대답" 쌍. AI 답변 지침에 예시로 넣어 그 말투를 따라 하게 합니다.
// - 피할 말투: 봇이 했던 말 중 DJ가 별로라고 한 말. 이런 식으로는 말하지 않게 합니다.
// 채팅: DJ !말투학습 청취자 말 => 봇 대답 · !말투좋아 · !말투별로 · !말투목록 · !말투삭제 번호 · !말투초기화
export const TONE_MAX=20,AVOID_MAX=10,Q_MAX=60,A_MAX=120,AVOID_LEN=120;
const line=(text,max)=>String(text||'').replace(/[\r\n\t]+/g,' ').replace(/\s+/g,' ').trim().slice(0,max);

export function toneDefaults(){return {chatToneExamples:[],chatToneAvoid:[]};}
export function validateTone(s){
  s.chatToneExamples??=[];s.chatToneAvoid??=[];
  if(!Array.isArray(s.chatToneExamples)||s.chatToneExamples.length>TONE_MAX)throw Error(`말투 예시는 최대 ${TONE_MAX}개입니다.`);
  s.chatToneExamples=s.chatToneExamples.map(x=>({q:line(x?.q,Q_MAX),a:line(x?.a,A_MAX)}));
  if(s.chatToneExamples.some(x=>!x.q||!x.a))throw Error('말투 예시는 "청취자 말 => 봇 대답" 둘 다 적어 주세요.');
  if(!Array.isArray(s.chatToneAvoid)||s.chatToneAvoid.length>AVOID_MAX)throw Error(`피할 말투는 최대 ${AVOID_MAX}개입니다.`);
  s.chatToneAvoid=s.chatToneAvoid.map(x=>line(x,AVOID_LEN)).filter(Boolean);
}
// "청취자 말 => 봇 대답" (=>, ->, → 모두 가능)
export function parseToneExample(text){
  const m=/^(.+?)\s*(?:=>|->|→)\s*(.+)$/u.exec(String(text||'').trim());
  if(!m||!line(m[1],Q_MAX)||!line(m[2],A_MAX))throw Error('사용법: !말투학습 청취자 말 => 봇 대답 (예: !말투학습 졸려 => 졸리면 노래 한 곡 듣고 자요~)');
  return {q:line(m[1],Q_MAX),a:line(m[2],A_MAX)};
}
// 화면 입력(한 줄에 하나) ↔ 저장 값
export function examplesFromText(text){return String(text||'').split('\n').map(t=>t.trim()).filter(Boolean).map(parseToneExample);}
export function examplesToText(list){return (list||[]).map(x=>`${x.q} => ${x.a}`).join('\n');}

// 새 예시는 맨 앞에. 같은 청취자 말이 있으면 바꿉니다. 넘치면 가장 오래된 것부터 지웁니다.
export function addExample(s,example){
  const list=(s.chatToneExamples||[]).filter(x=>x.q!==example.q);
  s.chatToneExamples=[example,...list].slice(0,TONE_MAX);return s.chatToneExamples.length;
}
export function addAvoid(s,text){
  const value=line(text,AVOID_LEN);if(!value)throw Error('기억할 봇의 말이 없어요.');
  s.chatToneAvoid=[value,...(s.chatToneAvoid||[]).filter(x=>x!==value)].slice(0,AVOID_MAX);
  // 같은 말이 좋은 예시에 있었다면 빼냅니다.
  s.chatToneExamples=(s.chatToneExamples||[]).filter(x=>x.a!==value);
  return s.chatToneAvoid.length;
}
export function listTone(s){
  const ex=(s.chatToneExamples||[]).map((x,i)=>`${i+1}. ${x.q} → ${x.a}`);
  const av=(s.chatToneAvoid||[]).map(x=>`✕ ${x}`);
  return [...ex,...av];
}
export function removeExample(s,index){
  const list=s.chatToneExamples||[];
  if(!Number.isSafeInteger(index)||index<1||index>list.length)throw Error(`삭제할 말투 예시 번호를 1~${list.length||1} 사이로 적어 주세요. (!말투목록)`);
  const [gone]=list.splice(index-1,1);s.chatToneExamples=list;return gone;
}

// AI 답변 지침에 붙일 줄들. 청취자 말·봇 말은 한 줄로 정리해 지침 구조를 깨지 못하게 합니다.
export function toneInstructions({examples=[],avoid=[]}={}){
  const out=[];
  if(examples.length)out.push(`이 방송 DJ가 가르친 말투 예시예요. 내용을 그대로 외우지 말고 이 말투·길이·분위기를 따라 하세요: ${examples.slice(0,TONE_MAX).map(x=>`(청취자 "${line(x.q,Q_MAX)}" → 당신 "${line(x.a,A_MAX)}")`).join(' ')}`);
  if(avoid.length)out.push(`DJ가 별로라고 한 말투예요. 이런 식으로는 말하지 마세요: ${avoid.slice(0,AVOID_MAX).map(x=>`"${line(x,AVOID_LEN)}"`).join(' ')}`);
  return out;
}
