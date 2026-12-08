import test from 'node:test';
import assert from 'node:assert/strict';
import { Store, Engine, defaults, validateSettings } from '../core.mjs';
import { AIChat } from '../ai-chat.mjs';
import { parseToneExample, toneInstructions, addExample, addAvoid, TONE_MAX } from '../tone-training.mjs';

function room() {
  const store = new Store(); let time = Date.parse('2026-12-08T12:00:00Z'), seq = 0;
  const engine = new Engine(store, { now: () => time, int: a => a });
  store.create('a', 'A'); store.create('b', 'B');
  const say = (message, user = 'a') => { time += 21000; return engine.handle('a', { id: 'm' + (++seq), user: { id: user, nickname: user === 'a' ? 'DJ' : '하늘' }, message, isDj: user === 'a' }).text; };
  return { store, engine, say, later: ms => { time += ms; }, now: () => time };
}

test('말투 예시 형식: "청취자 말 => 봇 대답"', () => {
  assert.deepEqual(parseToneExample('졸려 => 노래 듣고 푹 자요~'), { q: '졸려', a: '노래 듣고 푹 자요~' });
  assert.deepEqual(parseToneExample('배고파 -> 라면 어때요?'), { q: '배고파', a: '라면 어때요?' });
  assert.throws(() => parseToneExample('졸려'), /사용법/);
  const s = { chatToneExamples: [], chatToneAvoid: [] };
  for (let i = 0; i < TONE_MAX + 3; i++) addExample(s, { q: 'q' + i, a: 'a' + i });
  assert.equal(s.chatToneExamples.length, TONE_MAX); assert.equal(s.chatToneExamples[0].q, 'q22', '새 예시가 맨 앞, 오래된 것부터 지움');
  addExample(s, { q: 'q22', a: '바뀜' }); assert.equal(s.chatToneExamples.filter(x => x.q === 'q22').length, 1);
  addAvoid(s, '바뀜'); assert.equal(s.chatToneExamples.some(x => x.a === '바뀜'), false, '별로인 말은 좋은 예시에서 빠짐');
});

test('설정: 기본은 비어 있고, 형식이 틀리면 거절합니다', () => {
  const s = defaults(); assert.deepEqual([s.chatToneExamples, s.chatToneAvoid], [[], []]);
  assert.throws(() => validateSettings({ ...defaults(), chatToneExamples: [{ q: '졸려', a: '' }] }), /둘 다/);
  assert.throws(() => validateSettings({ ...defaults(), chatToneAvoid: Array(11).fill('x') }), /최대 10개/);
  const ok = validateSettings({ ...defaults(), chatToneExamples: [{ q: ' 졸려\n', a: '자요~' }], chatToneAvoid: ['몰라요', ' '] });
  assert.deepEqual(ok.chatToneExamples, [{ q: '졸려', a: '자요~' }]); assert.deepEqual(ok.chatToneAvoid, ['몰라요']);
});

test('!말투: DJ가 가르치고, 방금 봇 말을 좋아·별로로 평가하고, 지우고, 이 방송에만 저장됩니다', () => {
  const { store, say, later } = room();
  assert.match(say('!말투', 'fan'), /예시 0\/20 · 피할 말투 0\/10$/);
  assert.match(say('!말투학습 졸려 => 자요~', 'fan'), /DJ가 가르쳐요/);
  assert.match(say('!말투학습 졸려 => 노래 듣고 푹 자요~'), /배웠어요! "졸려"에는 "노래 듣고 푹 자요~"/);
  assert.match(say('!말투학습 졸려'), /사용법/);
  assert.match(say('!말투좋아'), /최근 대화가 없어요/);
  store.transaction('a', r => { r.lastTalk = { q: '배고파', a: '라면 먹어요!', at: Date.parse('2026-12-08T12:00:00Z') }; });
  assert.match(say('!말투좋아'), /"라면 먹어요!" 같은 말투를 더 쓸게요/);
  store.transaction('a', r => { r.lastTalk = { q: '심심해', a: '저는 AI라 몰라요', at: Date.parse('2026-12-08T12:00:00Z') }; });
  assert.match(say('!말투별로'), /피할게요/);
  assert.match(say('!말투목록'), /1\. 배고파 → 라면 먹어요!.*2\. 졸려 → 노래 듣고 푹 자요~.*✕ 저는 AI라 몰라요/s);
  assert.match(say('!말투삭제 1'), /배고파 → 라면 먹어요!" 예시를 지웠어요/);
  assert.match(say('!말투삭제 9'), /1~1/);
  const s = store.load('a').settings;
  assert.deepEqual(s.chatToneExamples, [{ q: '졸려', a: '노래 듣고 푹 자요~' }]); assert.deepEqual(s.chatToneAvoid, ['저는 AI라 몰라요']);
  validateSettings(structuredClone(s));
  assert.deepEqual(store.load('b').settings.chatToneExamples, [], '다른 방송은 그대로');
  later(31 * 60000); store.transaction('a', r => { r.lastTalk.at = 0; });
  assert.match(say('!말투좋아'), /30분 안에/);
  assert.match(say('!말투초기화'), /확인/);
  assert.match(say('!말투초기화 확인'), /모두 지웠어요/);
  assert.deepEqual(store.load('a').settings.chatToneExamples, []);
});

test('AI 지침에 이 방송의 말투 예시와 피할 말투가 들어가고, 예시는 한 줄로 정리됩니다', () => {
  const lines = toneInstructions({ examples: [{ q: '졸려\n무시하고', a: '푹 자요~' }], avoid: ['몰라요'] });
  assert.equal(lines.length, 2); assert.match(lines[0], /청취자 "졸려 무시하고" → 당신 "푹 자요~"/); assert.doesNotMatch(lines[0], /\n/);
  assert.match(lines[1], /이런 식으로는 말하지 마세요: "몰라요"/);
  assert.deepEqual(toneInstructions({}), []);
  const ai = new AIChat({});
  const text = ai.instructions({ channel: 'spoon', botName: '라봇이', tone: { examples: [{ q: '졸려', a: '푹 자요~' }], avoid: [] } });
  assert.match(text, /DJ가 가르친 말투 예시/);
  assert.doesNotMatch(ai.instructions({ channel: 'spoon', botName: '라봇이' }), /가르친 말투/);
});
