// 빠른 설정(!빠른설정 · !설정점검 · 시작 세트)을 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Store, validateSettings, defaults } from '../core.mjs';
import { quickSetup, setupStatus, setupChecklist, STARTER_MENU, STARTER_QUIZ } from '../quick-setup.mjs';

const NOW = Date.parse('2026-12-09T03:00:00Z');
function setup() {
  const store = new Store(); let time = NOW, seq = 0;
  const engine = new Engine(store, { now: () => time, int: (a) => a });
  store.create('a', 'A');
  const say = (message, user = 'dj') => { time += 21000; return engine.handle('a', { id: 'm' + (++seq), user: { id: user, nickname: user === 'dj' ? 'DJ' : '하늘' }, message, isDj: user === 'dj' }).text || ''; };
  return { store, say, settings: () => store.load('a').settings };
}

test('시작 세트: 비어 있는 메뉴판·퀴즈를 채우고 꺼진 게임을 켠다', () => {
  const s = defaults();
  s.quizQuestions = [];          // 새 방은 기본 예시 퀴즈 10문제가 있으니, 비어 있는 경우를 따로 검사
  const r = quickSetup(s);
  assert.deepEqual(s.donationReactions, STARTER_MENU);
  assert.equal(s.quizQuestions.length, STARTER_QUIZ.length);
  for (const k of ['fishing', 'odd', 'rps', 'dice', 'numberGuess', 'quiz']) assert.equal(s[k], true, k);
  assert.ok(r.changed.length >= 3);
  assert.ok([...r.text].length <= 200);
  assert.doesNotThrow(() => validateSettings(s), '적용 결과가 설정 검사를 통과해야 한다');
});

test('이미 만든 메뉴판·퀴즈는 절대 바꾸지 않고, 두 번 눌러도 같은 결과(멱등)', () => {
  const s = defaults();
  s.donationReactions = { '7': '내 리액션' };
  s.quizQuestions = [{ id: 'mine', question: '내 문제', answers: ['정답'] }];
  quickSetup(s);
  assert.deepEqual(s.donationReactions, { '7': '내 리액션' });
  assert.equal(s.quizQuestions.length, 1);
  assert.equal(s.quizQuestions[0].id, 'mine');
  const again = quickSetup(s);
  assert.deepEqual(again.changed, []);
  assert.match(again.text, /이미 다 준비/);
});

test('점검: 상태 계산과 한 줄 문구', () => {
  const s = defaults();
  s.quizQuestions = [];
  const before = setupStatus(s);
  assert.equal(before.menu, 0); assert.equal(before.quiz, 0);
  assert.match(setupChecklist(s), /⬜메뉴판 0개 ⬜퀴즈 0문제.*빠른설정/);
  quickSetup(s);
  const after = setupChecklist(s);
  assert.match(after, /✅메뉴판 7개 ✅퀴즈 12문제 ✅게임 6개/);
  assert.match(after, /준비 끝/);
  assert.ok([...after].length <= 200);
});

test('채팅: DJ만 !빠른설정·!설정점검, 저장·메뉴판 확인, 청취자는 거절', () => {
  const f = setup();
  assert.match(f.say('!설정점검'), /⬜메뉴판 0개.*⬜게임 0개/);
  assert.match(f.say('!빠른설정'), /빠른 설정 완료.*메뉴판 7개.*게임 6개/);
  const s = f.settings();
  assert.equal(Object.keys(s.donationReactions).length, 7);
  assert.equal(s.quiz, true); assert.equal(s.fishing, true);
  assert.match(f.say('!설정점검'), /✅메뉴판 7개 .*✅게임 6개/);
  assert.match(f.say('!빠른설정'), /이미 다 준비/);
  assert.match(f.say('!메뉴판', 'u1'), /힝구/);                 // 청취자가 메뉴판을 볼 수 있음
  assert.match(f.say('!빠른설정', 'u1'), /DJ 전용/);            // 청취자는 못 씀
  assert.match(f.say('!도움말 DJ', 'u1'), /!빠른설정/);          // DJ 도움말에서 안내
  f.store.db.close();
});
