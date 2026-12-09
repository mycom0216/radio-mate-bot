// 쉬운 도움말(!시작·주제별 도움말·"도움말" 일반 말·비슷한 명령어 추천)을 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Store } from '../core.mjs';
import { isHelpAsk, startText, helpTopic, helpTopicName, editDistance, suggestCommand, suggestText } from '../easy-help.mjs';

const NOW = Date.parse('2026-12-09T03:00:00Z');
function setup() {
  const store = new Store(); let time = NOW, seq = 0;
  const engine = new Engine(store, { now: () => time, int: (a) => a });
  store.create('a', 'A');
  const say = (message, user = 'u1') => { time += 21000; return engine.handle('a', { id: 'm' + (++seq), user: { id: user, nickname: '하늘' }, message, isDj: user === 'dj' }).text || ''; };
  return { store, say };
}

test('느낌표 없는 "도움말"·"사용법" 같은 말 전체만 도움말로 인식한다', () => {
  for (const w of ['도움말', '사용법', '명령어', '도와줘', '뭐 할 수 있어?', '어떻게 해요?'.replace('해요', '해')]) assert.equal(isHelpAsk(w), true, w);
  for (const w of ['도움말 좀 알려줄래요 방송 재밌어요', '안녕', '', '출석']) assert.equal(isHelpAsk(w), false, w);
});

test('편집 거리와 명령어 추천: 한 글자 오타는 찾고 엉뚱한 말·진짜 명령어는 무시한다', () => {
  assert.equal(editDistance('출선', '출석'), 1);
  const known = ['출석', '내정보', '신청곡', '킵', '낚시'];
  assert.equal(suggestCommand('출선', known), '출석');
  assert.equal(suggestCommand('내정', known), '내정보');   // 앞부분 일치
  assert.equal(suggestCommand('신청', known), '신청곡');
  assert.equal(suggestCommand('출석', known), null);       // 이미 진짜 명령어
  assert.equal(suggestCommand('ㅋㅋ', known), null);
  assert.equal(suggestCommand('완전다른말', known), null);
  assert.equal(suggestCommand('노래추천', [...known, '메뉴추천']), null);  // 두 글자 다르면 추천하지 않음(다른 봇 명령어·퀴즈 오답과 구분)
  assert.equal(suggestText('출석'), '혹시 !출석 인가요? 🙂');
});

test('주제 이름 정리와 문구 길이: 모든 안내가 짧다', () => {
  assert.equal(helpTopicName('DJ'), 'DJ'); assert.equal(helpTopicName('디제이'), 'DJ'); assert.equal(helpTopicName('노래'), '신청곡');
  assert.equal(helpTopicName('2'), null); assert.equal(helpTopicName(''), null);
  for (const t of ['신청곡', '게임', '정보', 'DJ']) assert.ok([...helpTopic(t, { fishing: true, odd: true, roulette: true, rps: true, dice: true, numberGuess: true, quiz: true })].length <= 120, t);
  assert.ok([...startText()].length <= 120);
  assert.ok(!helpTopic('게임', {}).includes('낚시'), '꺼진 게임은 숨김');
  assert.ok(helpTopic('게임', { fishing: true }).includes('!낚시'));
});

test('채팅에서: !시작 · 도움말 · 주제별 도움말 · !DJ도움말 · 오타 추천, 기존 !도움말은 그대로', () => {
  const f = setup();
  assert.match(f.say('!시작'), /!출석.*!내정보.*!신청곡/);
  assert.match(f.say('도움말', 'u2'), /!출석/);
  assert.match(f.say('!도움말 게임', 'u3'), /!복권/);
  assert.match(f.say('!도움말 신청곡', 'u4'), /!내순번/);
  assert.match(f.say('!DJ도움말', 'u5'), /!봇상태/);
  assert.match(f.say('!도움말 DJ', 'u6'), /!조용/);
  assert.match(f.say('!출선', 'u7'), /혹시 !출석/);
  assert.equal(f.say('!완전다른말씀', 'u8'), '', '비슷한 게 없으면 조용히 무시');
  assert.match(f.say('!도움말', 'u9'), /!내정보/);        // 기존 1쪽
  assert.match(f.say('!도움말 2', 'u10'), /!내순번/);      // 기존 2쪽
  f.store.db.close();
});
