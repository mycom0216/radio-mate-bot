// human-touch.mjs (사람처럼 말하기: 문구 반복 피하기 · 뜸 들이기/두 줄 나누기 · 기억 · 감정 공감) 단위 테스트 + 엔진 통합 확인.
// 읽는 법: test('설명', () => { ... }) 한 덩어리가 "확인 하나"예요. assert.* 가 하나라도 틀리면 그 테스트가 실패합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {Engine,Store} from '../core.mjs';
import {VarietyMemory,typingDelayMs,splitIntoLines,ViewerNotes,NOTE_TTL_MS,NOTE_MAX_PER_USER,emotionOf,EMOTION_REPLIES,EMOTION_GUIDE,humanGuideLines} from '../human-touch.mjs';
import {smallTalk} from '../converse.mjs';
import {AIChat} from '../ai-chat.mjs';

const len=s=>[...s].length;

test('말투 다양화: 난수가 같은 값만 내놓아도 연속으로 같은 문구가 나오지 않는다', () => {
  const memory=new VarietyMemory();
  const list=['가','나','다'];
  const picks=[];for(let i=0;i<6;i++)picks.push(memory.pick('k',list,()=>1));   // 난수는 항상 1번을 고르려 함
  for(let i=1;i<picks.length;i++)assert.notEqual(picks[i],picks[i-1],`${i}번째가 직전과 같음`);
  assert.equal(memory.pick('one',['단하나'],()=>0),'단하나','목록이 1개면 그대로');
  assert.equal(memory.pick('none',[],()=>0),undefined,'빈 목록은 undefined');
  // 이름표(key)가 다르면 서로의 직전 기억에 영향을 주지 않는다.
  assert.equal(memory.pick('a',list,()=>0),'가');assert.equal(memory.pick('b',list,()=>0),'가');
  // 기억하는 key 수는 한도를 넘지 않는다(메모리 무한 증가 방지).
  const small=new VarietyMemory({limit:3});for(let i=0;i<10;i++)small.pick('k'+i,list,()=>0);
  assert.equal(small.last.size,3);
});

test('말투 다양화: smallTalk 는 memory 를 주면 같은 인사를 연달아 반복하지 않고, 안 주면 예전과 똑같다', () => {
  const memory=new VarietyMemory();
  const texts=[];for(let i=0;i<5;i++)texts.push(smallTalk('안녕하세요',{name:'민수',hour:14,int:()=>0,memory,scope:'r'}));
  for(let i=1;i<texts.length;i++)assert.notEqual(texts[i],texts[i-1]);
  // memory 가 없으면 int 가 0 일 때 항상 첫 문구(기존 동작 유지).
  assert.equal(smallTalk('안녕하세요',{name:'민수',hour:14,int:()=>0}),smallTalk('안녕하세요',{name:'민수',hour:14,int:()=>0}));
});

test('반응 속도: 글자가 길수록 오래 기다리되 0.8~3.5초를 벗어나지 않는다', () => {
  assert.equal(typingDelayMs('네',()=>0),800,'아주 짧아도 최소 0.8초');
  assert.ok(typingDelayMs('가'.repeat(300),()=>0)<=3500,'아주 길어도 최대 3.5초');
  assert.ok(typingDelayMs('가'.repeat(40),()=>0)>typingDelayMs('가'.repeat(10),()=>0));
  for(let i=0;i<50;i++){const ms=typingDelayMs('안녕하세요 오늘 기분 어때요',undefined);assert.ok(ms>=800&&ms<=3500);}
});

test('긴 말 두 줄 나누기: 짧거나 문장이 하나면 그대로, 길고 문장이 여럿이면 절반쯤에서 두 줄로', () => {
  assert.deepEqual(splitIntoLines('안녕하세요!'),['안녕하세요!']);
  const oneLong='가'.repeat(80);assert.deepEqual(splitIntoLines(oneLong),[oneLong],'문장부호가 없으면 못 나눔');
  const text='오늘 정말 고생 많았어요! 푹 쉬고 따뜻한 차 한 잔 마셔요. 내일은 더 좋은 하루가 될 거예요 ㅎㅎ';
  const lines=splitIntoLines(text);
  assert.equal(lines.length,2);
  assert.equal(lines.join(' '),text,'나눠도 글자가 사라지지 않음');
  assert.ok(lines.every(l=>len(l)>=8));
  // 절반에 가까운 경계를 골랐는지(두 줄 길이 차이가 전체의 절반 이내).
  assert.ok(Math.abs(len(lines[0])-len(lines[1]))<len(text)/2);
  assert.deepEqual(splitIntoLines(''),['']);
  assert.deepEqual(splitIntoLines(null),['']);
});

test('맥락 기억: 취향·사실을 6시간 기억하고 같은 종류는 덮어쓰며, 민감한 말과 질문은 기억하지 않는다', () => {
  const notes=new ViewerNotes();const T=1000000;
  assert.equal(notes.learn('r','u1','메이트야 나는 치킨 좋아해',T).text,'치킨을(를) 좋아한대요');
  assert.equal(notes.learn('r','u1','오늘 라면 먹었어',T+1000).kind,'ate');
  assert.equal(notes.summary('r','u1',T+2000),'치킨을(를) 좋아한대요 · 오늘 라면을(를) 먹었대요');
  // 같은 종류(좋아하는 것)가 또 나오면 최신으로 덮어쓴다.
  notes.learn('r','u1','나는 피자 좋아해',T+3000);
  assert.ok(notes.summary('r','u1',T+4000).includes('피자')&&!notes.summary('r','u1',T+4000).includes('치킨'));
  // 사람·방이 다르면 서로 섞이지 않는다.
  assert.deepEqual(notes.recall('r','u2',T+4000),[]);assert.deepEqual(notes.recall('r2','u1',T+4000),[]);
  // 민감한 낱말·질문·너무 긴 말은 기억하지 않는다.
  assert.equal(notes.learn('r','u3','나는 우울증 약 먹어서 좋아해'),null);
  assert.equal(notes.learn('r','u3','내 전화번호 알려줄게 나는 치킨 좋아해'),null);
  assert.equal(notes.learn('r','u3','나는 치킨 좋아해?'),null);
  assert.equal(notes.learn('r','u3','나는 '+'가'.repeat(120)+' 좋아해'),null);
  assert.equal(notes.learn('r','u3','오늘 날씨 좋다'),null,'기억할 패턴이 없으면 null');
  // 링크·멘션·따옴표 같은 것은 지워지고 길이가 제한된다.
  const odd=notes.learn('r','u4','나는 @해커 https://x.y "치킨" 좋아해',T);
  assert.ok(odd&&!/[@"]|https?:/u.test(odd.text),odd?.text);
});

test('맥락 기억: 6시간이 지나면 자동으로 사라지고, 본인이 지울 수 있고, 개수 상한이 있다', () => {
  const notes=new ViewerNotes();const T=5000000;
  notes.learn('r','u1','나는 치킨 좋아해',T);
  assert.equal(notes.recall('r','u1',T+NOTE_TTL_MS-1).length,1);
  assert.equal(notes.recall('r','u1',T+NOTE_TTL_MS).length,0,'6시간 뒤에는 없음');
  assert.equal(notes.summary('r','u1',T+NOTE_TTL_MS),'');
  notes.learn('r','u1','나는 치킨 좋아해',T);notes.learn('r','u1','나는 오이 싫어해',T);
  assert.equal(notes.forget('r','u1'),2);assert.equal(notes.forget('r','u1'),0);
  // 종류가 서로 다른 메모를 상한(4개) 넘게 넣어도 최근 것만 남는다.
  for(const m of ['나는 치킨 좋아해','나는 오이 싫어해','오늘 라면 먹었어','내 취미는 독서야','나는 학교 다녀'])notes.learn('r','u9',m,T);
  assert.equal(notes.recall('r','u9',T).length,NOTE_MAX_PER_USER);
  notes.clearRoom('r');assert.deepEqual(notes.recall('r','u9',T),[]);
});

test('맥락 기억: followUp 은 가장 최근 메모를 한 줄로, 없으면 빈 문자열', () => {
  const notes=new ViewerNotes();
  assert.equal(notes.followUp('r','u1',1,'민수'),'');
  notes.learn('r','u1','나는 치킨 좋아해',1);
  assert.match(notes.followUp('r','u1',2,'민수'),/^민수님 아직|^민수님 아까 치킨을\(를\) 좋아한대요 얘기했던 거 기억해요/u);
  assert.match(notes.followUp('r','u1',2),/^아까 /u);
});

test('감정 반응: 종류를 알아보고 종류별 공감 문구를 쓴다', () => {
  const cases={'오늘 너무 우울해':'sad','시험 걱정돼':'worry','진짜 피곤하다':'tired','외로워':'lonely','짜증나':'angry','네가 보고 싶어':'love','배고파':'hungry','졸려':'sleepy','심심해':'bored','너무 신나':'happy'};
  for(const [text,kind] of Object.entries(cases))assert.equal(emotionOf(text),kind,text);
  assert.equal(emotionOf('오늘 날씨 맑네'),'');assert.equal(emotionOf(null),'');
  for(const kind of Object.keys(cases).map(k=>cases[k])){assert.ok(EMOTION_REPLIES[kind]?.length>=2,kind);assert.ok(EMOTION_GUIDE[kind],kind);for(const t of EMOTION_REPLIES[kind])assert.ok(len(t)<=80,t);}
  // smallTalk 의 감정 답이 종류에 맞게 나온다.
  assert.match(smallTalk('너무 피곤해',{name:'민수',int:()=>0,emotion:true}),/고생|고단|수고/u);
  assert.match(smallTalk('너무 신나!',{name:'민수',int:()=>0,emotion:true}),/좋은 일|기분|행복|기뻐|신나/u);
});

test('AI 지침: 반복 금지·정체 숨기지 않기는 항상, 기억·감정은 있을 때만 들어간다', () => {
  const base=humanGuideLines();
  assert.equal(base.length,1);assert.match(base[0],/AI라는 사실은 숨기지 않아요/u);
  const full=humanGuideLines({notes:[{text:'치킨을(를) 좋아한대요'}],mood:'sad'});
  assert.equal(full.length,3);assert.match(full[1],/치킨/u);assert.match(full[2],/공감/u);
  // ai-chat 의 instructions 에 실제로 이어 붙는다(스푼 채널일 때만).
  const ai=new AIChat({key:'k'});
  const spoon=ai.instructions({channel:'spoon',botName:'메이트',talk:'lively',notes:[{text:'치킨을(를) 좋아한대요'}],mood:'tired'});
  assert.match(spoon,/치킨/u);assert.match(spoon,/지쳐 있어요/u);assert.match(spoon,/AI라는 사실은 숨기지 않아요/u);
  assert.doesNotMatch(ai.instructions({channel:'web',botName:'메이트',notes:[{text:'비밀 메모'}]}),/비밀 메모/u);
});

// ───── 엔진 통합: 가짜 lifestyle 로 AI 호출 없이 흐름만 검증 ─────
const START=new Date('2026-12-11T03:00:00Z').getTime(); // 금요일 낮(KST 12시)
function chatRoom(extra={}){
  const store=new Store();store.create('room','방송');store.transaction('room',r=>{r.cuteOff=true;});
  store.transaction('room',r=>Object.assign(r.settings,{chatMode:'auto',chatTalk:'lively',responseGap:1},extra));
  let now=START;const engine=new Engine(store,{now:()=>now,int:a=>a}),calls=[];
  let reply='네, 들었어요!';
  engine.lifestyle={resolveRegion:()=>null,answerParts:async()=>['요청 답변'],answer:async()=>'단건 답변',converse:async(text,context)=>{calls.push({text,context});return {text:reply};}};
  let sequence=0;
  const say=(message,{user='u1',nickname='민수',isDj=false}={})=>engine.handleAsync('room',{id:'e'+(++sequence),user:{id:user,nickname},message,isDj,delivery:true});
  const outbox=()=>store.db.prepare('SELECT event_key,text,due,created FROM outbox WHERE room=? ORDER BY rowid').all('room');
  return {store,engine,calls,say,outbox,advance:ms=>{now+=ms;},setReply:text=>{reply=text;}};
}

test('엔진: 자연스러운 대화 답은 타자 시간만큼 보낼 시각이 미뤄지고, 명령어 답은 바로 나간다', async () => {
  const t=chatRoom();
  const chat=await t.say('메이트야 안녕');
  assert.ok(chat.text);assert.ok(chat.humanDelayMs>=800&&chat.humanDelayMs<=3500,String(chat.humanDelayMs));
  let rows=t.outbox();assert.equal(rows.length,1);
  assert.equal(rows[0].due-rows[0].created,chat.humanDelayMs,'due 가 지연만큼 뒤');
  t.advance(10000);
  const cmd=await t.say('!내기억');
  assert.ok(cmd.text);assert.equal(cmd.humanDelayMs,undefined);
  rows=t.outbox();const last=rows.at(-1);assert.equal(last.due,last.created,'명령 답은 지연 없음');
});

test('엔진: 긴 대화 답은 두 줄로 나뉘어 둘 다 대기열에 쌓이고, !사람처럼 끄기 이후에는 지연·나누기가 없다', async () => {
  const t=chatRoom();
  t.setReply('오늘 정말 고생 많았어요! 푹 쉬고 따뜻한 차 한 잔 마셔요. 내일은 더 좋은 하루가 될 거예요 ㅎㅎ');
  const out=await t.say('메이트야 오늘 힘들었어');
  assert.ok(out.text.includes('\n'),JSON.stringify(out)); // 호출한 쪽에는 두 줄을 줄바꿈으로 이어서 돌려줌
  assert.equal(t.outbox().length,2);
  assert.equal(t.outbox().map(r=>r.text).join(' '),'오늘 정말 고생 많았어요! 푹 쉬고 따뜻한 차 한 잔 마셔요. 내일은 더 좋은 하루가 될 거예요 ㅎㅎ');
  // DJ 만 켜고 끌 수 있다.
  t.advance(20000);
  const denied=await t.say('!사람처럼 끄기',{user:'u2',nickname:'손님'});
  assert.match(denied.text,/DJ 전용/u);
  t.advance(20000);
  const off=await t.say('!사람처럼 끄기',{user:'room',nickname:'DJ',isDj:true});
  assert.match(off.text,/꺼져|끄/u);
  assert.match((await (async()=>{t.advance(20000);return t.say('!사람처럼 상태',{user:'room',nickname:'DJ',isDj:true});})()).text,/꺼져 있어요/u);
  t.advance(20000);
  const plain=await t.say('메이트야 오늘 힘들었어',{user:'u3',nickname:'별'});
  assert.equal(plain.humanDelayMs,undefined);assert.ok(!plain.text.includes('\n'),'끄면 두 줄로 나누지 않음');
  t.advance(20000);
  assert.match((await t.say('!사람처럼 켜기',{user:'room',nickname:'DJ',isDj:true})).text,/켜져 있어요/u);
});

test('엔진: 청취자가 한 말을 기억해 AI 에 넘기고, !내기억 으로 보여 주며, !내기억지우기 로 지운다', async () => {
  const t=chatRoom();
  await t.say('메이트야 나는 치킨 좋아해');
  assert.equal(t.calls.at(-1).context.notes.length,1,'방금 말한 것은 곧바로 AI 맥락에 포함');
  assert.match(t.calls.at(-1).context.notes[0].text,/치킨/u);
  t.advance(20000);
  assert.match((await t.say('!내기억')).text,/치킨/u);
  // 다른 사람에게는 보이지 않는다.
  t.advance(20000);
  assert.match((await t.say('!내기억',{user:'u2',nickname:'별'})).text,/기억해 둔 게 없어요/u);
  t.advance(20000);
  assert.match((await t.say('!내기억지우기')).text,/1가지를 모두 지웠어요/u);
  t.advance(20000);
  assert.match((await t.say('!내기억')).text,/기억해 둔 게 없어요/u);
  // 감정은 AI 맥락에 mood 로 전달된다.
  t.advance(20000);await t.say('메이트야 오늘 너무 피곤해',{user:'u3',nickname:'달'});
  assert.equal(t.calls.at(-1).context.mood,'tired');
});
