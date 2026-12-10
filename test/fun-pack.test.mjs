// 같이 놀기 3종(마니또 · 릴레이 소설 · 이모지 퀴즈) 검사: 순수 함수 + 실제 채팅 흐름 + 잘못된 입력(버그 사냥).
// 새 문제/미션을 목록에 추가했을 때 길이·중복 규칙이 깨지지 않는지도 여기서 잡습니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Store } from '../core.mjs';
import {
  MISSIONS, MANITTO_MINUTES, MANITTO_MAX, pickManitto, manittoText,
  RELAY_MAX_LINES, RELAY_LINE_MAX, RELAY_IDLE_MINUTES, relayStart, relayAdd, relayText, relayFinish, relayActive,
  EMOJI_QUIZ, EMOJI_QUIZ_MINUTES, emojiStart, emojiActive, emojiGuess, emojiHint, emojiGiveUp, emojiQuestionText, normalizeAnswer, CHAT_LIMIT,
} from '../fun-pack.mjs';

const NOW = Date.parse('2026-12-09T03:00:00Z'), MIN = 60000;
const first = (a, b) => a; // 난수 고정: 항상 가장 앞 선택지

// ───── 데이터 규칙(문구를 늘릴 때 실수 방지) ─────
test('미션·이모지 문제 목록: 비어 있지 않고 중복 없고 채팅 한 줄 안에 들어간다', () => {
  assert.ok(MISSIONS.length >= 10 && new Set(MISSIONS).size === MISSIONS.length);
  for (const m of MISSIONS) assert.ok(m.trim() && [...m].length <= 40, m);
  assert.ok(EMOJI_QUIZ.length >= 20);
  const emojis = EMOJI_QUIZ.map(q => q.emoji);
  assert.equal(new Set(emojis).size, emojis.length, '같은 이모지 문제가 중복');
  for (const q of EMOJI_QUIZ) {
    assert.ok(q.answers.length >= 1 && q.answers.every(a => normalizeAnswer(a)), q.emoji);
    assert.ok([...emojiQuestionText({ index: EMOJI_QUIZ.indexOf(q) })].length <= CHAT_LIMIT);
  }
  // 서로 다른 문제가 같은 정답을 쓰면 헷갈리므로 정답 표기는 전체에서 유일해야 한다
  const all = EMOJI_QUIZ.flatMap(q => q.answers.map(normalizeAnswer));
  assert.equal(new Set(all).size, all.length, '정답 표기 중복: ' + all.filter((a, i) => all.indexOf(a) !== i));
});

// ───── 마니또 ─────
test('마니또: 나를 뺀 최근 채팅자 중에서 뽑고, 같은 날은 고정, 날짜가 바뀌면 새로 뽑는다', () => {
  const r = { chatRecent: { a: { name: '가', at: NOW }, b: { name: '나', at: NOW }, me: { name: '나자신', at: NOW } } };
  const me = { id: 'me', name: '나자신' };
  const p1 = pickManitto(r, me, NOW, '2026-12-09', first);
  assert.equal(p1.id, 'a'); assert.equal(p1.repeated, false);
  assert.notEqual(p1.id, 'me', '자기 자신은 뽑히지 않는다');
  // 난수가 달라도 오늘은 같은 짝
  const p2 = pickManitto(r, me, NOW + MIN, '2026-12-09', (x, y) => y);
  assert.equal(p2.id, 'a'); assert.equal(p2.repeated, true);
  // 다음 날은 새로
  const p3 = pickManitto(r, me, NOW + MIN, '2026-12-10', (x, y) => y);
  assert.equal(p3.id, 'b'); assert.equal(p3.repeated, false);
});

test('마니또: 후보가 없거나(혼자) 오래 말 없던 사람뿐이면 null이고 안내 문장이 나온다', () => {
  assert.equal(pickManitto({}, { id: 'me' }, NOW, 'd', first), null);
  assert.equal(pickManitto({ chatRecent: { me: { name: 'x', at: NOW } } }, { id: 'me' }, NOW, 'd', first), null, '나만 있음');
  const old = { chatRecent: { a: { name: '가', at: NOW - (MANITTO_MINUTES + 1) * MIN } } };
  assert.equal(pickManitto(old, { id: 'me' }, NOW, 'd', first), null, '2시간 넘은 사람은 후보 아님');
  assert.match(manittoText('나', null), /아직 마니또로 정할/);
  // null 이어도 상태가 망가지지 않아 이후 사람이 생기면 정상 동작
  const r = {}; pickManitto(r, { id: 'me' }, NOW, 'd', first);
  r.chatRecent = { a: { name: '가', at: NOW } };
  assert.equal(pickManitto(r, { id: 'me' }, NOW, 'd', first).id, 'a');
});

test('마니또: 이름에 이모지·긴 문자열이 있어도 문장은 200자 이내, 짝 기록은 300개를 넘지 않는다', () => {
  const pick = { id: 'x', name: '😀'.repeat(20), mission: MISSIONS[0], repeated: false };
  assert.ok([...manittoText('가'.repeat(20), pick)].length <= CHAT_LIMIT);
  const r = { chatRecent: { z: { name: 'z', at: NOW } } };
  for (let i = 0; i < MANITTO_MAX + 25; i++) pickManitto(r, { id: 'u' + i }, NOW, 'd', first);
  assert.ok(Object.keys(r.manitto.map).length <= MANITTO_MAX);
});

// ───── 릴레이 ─────
test('릴레이: 시작 → 이어 쓰기 → 결과 → 끝, 연달아 쓰기 금지', () => {
  const r = {};
  assert.match(relayText(r, NOW), /진행 중인 릴레이가 없어요/);
  assert.throws(() => relayAdd(r, { id: 'a', name: '가' }, '문장', NOW), /진행 중인 릴레이가 없어요/);
  relayStart(r, '  비 오는   날 ', NOW);
  assert.equal(r.relay.title, '비 오는 날', '공백 정리');
  assert.match(relayText(r, NOW), /첫 문장/);
  relayAdd(r, { id: 'a', name: '가' }, '문이 열렸어요', NOW);
  assert.throws(() => relayAdd(r, { id: 'a', name: '가' }, '또 내가', NOW), /방금 내가 썼어요/);
  relayAdd(r, { id: 'b', name: '나' }, '비가 쏟아졌어요', NOW + MIN);
  assert.match(relayText(r, NOW + MIN), /"비 오는 날" 2\/30: 문이 열렸어요 비가 쏟아졌어요/);
  const end = relayFinish(r, NOW + MIN);
  assert.match(end, /완성!.*참여 2명/); assert.equal(r.relay, undefined);
  assert.throws(() => relayFinish(r, NOW), /끝낼 릴레이가 없어요/);
});

test('릴레이: 잘못된 입력 거절(빈 문장·명령어·링크·너무 긴 문장·제어문자) 하고 상태는 그대로', () => {
  const r = {}; relayStart(r, '제목', NOW);
  let n = 0;
  const add = t => relayAdd(r, { id: 'a' + (++n), name: '가' }, t, NOW); // 매번 다른 사람이 쓰는 것으로
  assert.throws(() => add(''), /문장을 적어/);
  assert.throws(() => add('   \n\t '), /문장을 적어/);
  assert.throws(() => add('!봇끄기'), /느낌표/);
  assert.throws(() => add('http://spam.example 클릭'), /주소/);
  assert.throws(() => add('www.spam.example'), /주소/);
  assert.throws(() => add('가'.repeat(RELAY_LINE_MAX + 1)), /60자 이내/);
  assert.equal(r.relay.lines.length, 0, '거절된 문장은 저장되지 않음');
  add('가'.repeat(RELAY_LINE_MAX)); // 정확히 60자는 허용(경계값)
  const l = add('줄\u0000바꿈\n섞임');
  assert.equal(l.line.text, '줄 바꿈 섞임', '제어문자·줄바꿈 정리');
  assert.throws(() => relayStart({}, '', NOW), /사용법/);
  assert.throws(() => relayStart({}, 'ㅋ'.repeat(31), NOW), /30자 이내/);
});

test('릴레이: 30문장이 차면 완성 표시, 긴 이야기는 끝부분만 200자 안에 보여 준다, 오래 방치되면 접힌다', () => {
  const r = {}; relayStart(r, '긴 이야기', NOW);
  let res;
  for (let i = 0; i < RELAY_MAX_LINES; i++) res = relayAdd(r, { id: 'u' + (i % 2), name: '사람' + (i % 2) }, `이것은 ${i}번째 문장이에요 아주 길게 이어져요`, NOW + i);
  assert.equal(res.done, true); assert.equal(res.count, RELAY_MAX_LINES);
  const text = relayText(r, NOW + 100, { done: true });
  assert.ok([...text].length <= CHAT_LIMIT, '길이 ' + [...text].length);
  assert.match(text, /완성!/); assert.match(text, /29번째 문장/, '마지막 문장이 보임'); assert.doesNotMatch(text, /이것은 0번째/);
  // 방치: 3시간+ 지나면 비활성, 추가 시도 시 상태 정리
  assert.equal(relayActive(r, NOW + (RELAY_IDLE_MINUTES + 1) * MIN + 100), false);
  assert.throws(() => relayAdd(r, { id: 'zz', name: 'z' }, '늦은 문장', NOW + (RELAY_IDLE_MINUTES + 2) * MIN), /진행 중인 릴레이가 없어요/);
  assert.equal(r.relay, undefined);
});

// ───── 이모지 퀴즈 ─────
test('이모지 퀴즈: 정규화(공백·대소문자·구두점·전각) 와 여러 표기 허용', () => {
  assert.equal(normalizeAnswer(' 아이스 크림! '), '아이스크림');
  assert.equal(normalizeAnswer('ＡＢＣ'), 'abc', '전각 → 반각');
  assert.equal(normalizeAnswer(null), '');
  const r = {}; emojiStart(r, NOW, () => EMOJI_QUIZ.findIndex(q => q.emoji === '🍗🍺'));
  assert.deepEqual(emojiGuess(r, '치 맥!', NOW), { correct: true, answer: '치맥' });
  assert.equal(r.emojiQuiz, undefined, '맞히면 문제가 닫힘');
});

test('이모지 퀴즈: 오답은 시도만 세고, 빈 답은 정답이 아니며, 힌트는 정답을 노출하지 않는다', () => {
  const r = {}; emojiStart(r, NOW, () => 0);
  assert.equal(emojiGuess(r, '', NOW).correct, false);
  assert.equal(emojiGuess(r, '엉뚱', NOW).tries, 2);
  const hint = emojiHint(r.emojiQuiz), ans = EMOJI_QUIZ[0].answers[0];
  assert.match(hint, new RegExp(`${[...ans].length}글자`));
  assert.ok(!hint.includes(ans), '힌트에 정답 전체가 들어가면 안 됨');
  assert.equal(r.emojiQuiz.hinted, true);
  assert.match(emojiGiveUp(r, NOW), new RegExp(ans)); assert.equal(r.emojiQuiz, undefined);
  assert.throws(() => emojiGiveUp(r, NOW), /닫을 이모지 퀴즈가 없어요/);
  assert.throws(() => emojiGuess(r, 'x', NOW), /진행 중인 이모지 퀴즈가 없어요/);
});

test('이모지 퀴즈: 10분 지나면 자동 종료, 같은 문제가 연달아 나오지 않는다', () => {
  const r = {}; emojiStart(r, NOW, () => 3);
  assert.ok(emojiActive(r, NOW + (EMOJI_QUIZ_MINUTES - 1) * MIN));
  assert.equal(emojiActive(r, NOW + (EMOJI_QUIZ_MINUTES + 1) * MIN), null);
  assert.equal(r.emojiQuiz, undefined);
  emojiStart(r, NOW, () => 5); const prev = r.emojiQuiz.index;
  emojiStart(r, NOW, () => prev); assert.notEqual(r.emojiQuiz.index, prev);
  // 마지막 문제 다음은 처음으로 돌아가 범위를 넘지 않는다
  const last = EMOJI_QUIZ.length - 1; r.emojiQuiz = { index: last, at: NOW };
  emojiStart(r, NOW, () => last); assert.equal(r.emojiQuiz.index, 0);
  // 저장된 index 가 목록 밖(문제를 줄인 뒤 옛 상태)이어도 터지지 않고 닫힘
  r.emojiQuiz = { index: 999, at: NOW }; assert.equal(emojiActive(r, NOW), null);
});

// ───── 실제 채팅 흐름(엔진) ─────
function chatFixture() {
  const store = new Store(); let time = NOW, seq = 0;
  const engine = new Engine(store, { now: () => time, int: (a) => a });
  store.create('a', 'A');
  const say = (message, user = 'u1', nickname = '하늘') => { time += 21000; return engine.handle('a', { id: 'm' + (++seq), user: { id: user, nickname }, message, isDj: user === 'dj' }).text || ''; };
  return { store, say };
}

test('!마니또: 채팅한 사람이 있어야 뽑히고 같은 날은 같은 짝', () => {
  const f = chatFixture();
  assert.match(f.say('!마니또', 'u1', '하늘'), /아직 마니또로 정할/);
  f.say('안녕하세요', 'u2', '바다');
  assert.match(f.say('!마니또', 'u1', '하늘'), /하늘님의 오늘의 마니또는 바다님/);
  assert.match(f.say('!마니또', 'u1', '하늘'), /오늘 정한 짝/);
});

test('!릴레이 채팅 흐름: 청취자는 시작 못 하고, DJ 시작 후 이어 쓰고, 완성·끝', () => {
  const f = chatFixture();
  assert.match(f.say('!릴레이'), /진행 중인 릴레이가 없어요/);
  assert.match(f.say('!릴레이 시작 비 오는 날', 'u1'), /DJ만 시작/);
  assert.match(f.say('!릴레이 시작 비 오는 날', 'dj'), /"비 오는 날" 시작/);
  assert.match(f.say('!릴레이 문이 열렸어요', 'u1', '하늘'), /1\/30: 문이 열렸어요/);
  assert.match(f.say('!릴레이 또 쓸래요', 'u1', '하늘'), /방금 내가 썼어요/);
  assert.match(f.say('!릴레이 비가 왔어요', 'u2', '바다'), /2\/30: 문이 열렸어요 비가 왔어요/);
  assert.match(f.say('!릴레이 결과'), /2\/30/);
  assert.match(f.say('!릴레이 끝', 'u1'), /DJ만/);
  assert.match(f.say('!릴레이 끝', 'dj'), /완성!.*참여 2명/);
  assert.match(f.say('!릴레이 결과'), /진행 중인 릴레이가 없어요/);
});

test('!이모지퀴즈 채팅 흐름: DJ 시작 → 오답 → 힌트 → 정답', () => {
  const f = chatFixture();
  assert.match(f.say('!이모지퀴즈'), /진행 중인 이모지 퀴즈가 없어요/);
  assert.match(f.say('!이모지퀴즈 시작', 'u1'), /DJ만/);
  const q = f.say('!이모지퀴즈 시작', 'dj');
  assert.match(q, /🧩 이모지 퀴즈! 🍚🔥/); // 테스트 엔진의 int 는 항상 최솟값 → 첫 문제
  assert.match(f.say('!이모지퀴즈', 'u1'), /🍚🔥/, '인자 없이 치면 문제 다시 보기');
  assert.match(f.say('!이모지퀴즈 김치찌개', 'u1', '하늘'), /아쉬워요/);
  assert.match(f.say('!이모지퀴즈 힌트', 'u2'), /3글자, 첫 글자는 "볶"/);
  assert.match(f.say('!이모지퀴즈 볶음밥', 'u2', '바다'), /바다님 정답! "볶음밥"/);
  assert.match(f.say('!이모지퀴즈 볶음밥', 'u2', '바다'), /진행 중인 이모지 퀴즈가 없어요/);
});
