// 후원 메뉴판 제목과 '한 번에 붙여넣기'를 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Store, validateSettings, defaults } from '../core.mjs';
import { parseMenuPaste, mergeMenu } from '../public/menu-paste.mjs';

const PASTE = `🩷 𝑺𝒑𝒐𝒐𝒏 𝑹𝒆𝒂𝒄𝒕𝒊𝒐𝒏 🩷

10─ 오이데 오이데🩷
15 ─힝구 😭
20 ─ 룰렛 🎰
30 ─ 띠드버거 🧀
50─  토리토리 🐿️
100 ─ 원하는 동요 노래 1절 🫠 
500 ─ 손 그림(원하는거 살짝쿵 말해봐) (˶˃ ᵕ ˂˶)
1000 ─ 귀요미송(캐스트 올려볼께) ✨ (˶ᵔ ᵕ ᵔ˶)✨`;

test('DJ가 쓰는 메뉴판 글을 그대로 붙여 넣으면 제목과 8개 메뉴로 나눕니다', () => {
  const { title, items, skipped } = parseMenuPaste(PASTE);
  assert.equal(title, '🩷 𝑺𝒑𝒐𝒐𝒏 𝑹𝒆𝒂𝒄𝒕𝒊𝒐𝒏 🩷');
  assert.deepEqual(items.map(i => i.amount), ['10', '15', '20', '30', '50', '100', '500', '1000']);
  assert.equal(items[0].text, '오이데 오이데🩷');
  assert.equal(items[1].text, '힝구 😭');
  assert.equal(items[4].text, '토리토리 🐿️');
  assert.equal(items[7].text, '귀요미송(캐스트 올려볼께) ✨ (˶ᵔ ᵕ ᵔ˶)✨');
  assert.deepEqual(skipped, []);
  const settings = { ...defaults(), donationReactions: mergeMenu({}, items), donationMenuTitle: title };
  assert.doesNotThrow(() => validateSettings(settings), '붙여 넣은 결과는 서버 검사도 통과');
});

test('여러 구분 기호·쉼표 금액을 알아듣고, 금액 없는 줄과 너무 긴 문구는 건너뜁니다', () => {
  const { title, items, skipped } = parseMenuPaste('10 - 하트\n1,000스푼: 노래\n20. 박수\n30) 춤\n중간 설명 줄\n40 ' + '가'.repeat(101) + '\n50 ─');
  assert.equal(title, '');
  assert.deepEqual(items, [{ amount: '10', text: '하트' }, { amount: '1000', text: '노래' }, { amount: '20', text: '박수' }, { amount: '30', text: '춤' }]);
  assert.deepEqual(skipped.map(s => s.reason), ['금액으로 시작하지 않음', '100자 초과', '문구 없음']);
  assert.deepEqual(parseMenuPaste('10 하나\n10 둘').items, [{ amount: '10', text: '둘' }], '같은 금액은 마지막 줄');
});

test('붙여넣기는 기존 메뉴에 더하거나 통째로 바꿉니다', () => {
  const items = [{ amount: '10', text: '새 하트' }, { amount: '30', text: '춤' }];
  assert.deepEqual(mergeMenu({ 10: '하트', 20: '박수' }, items), { 10: '새 하트', 20: '박수', 30: '춤' });
  assert.deepEqual(mergeMenu({ 10: '하트', 20: '박수' }, items, { replace: true }), { 10: '새 하트', 30: '춤' });
});

function setup() {
  const store = new Store(); let time = Date.parse('2026-12-08T00:00:00Z'), seq = 0;
  const engine = new Engine(store, { now: () => time, int: a => a });
  store.create('a', 'A');
  const say = (message, dj = false) => { time += 21000; return engine.handle('a', { id: 'm' + (++seq), user: { id: dj ? 'dj' : 'u1', nickname: dj ? 'DJ' : '청취자' }, message, isDj: dj }).text; };
  return { store, say };
}

test('!메뉴판 제목으로 제목을 정하면 메뉴판 맨 위에 보이고, 지우기로 기본으로 돌아갑니다', () => {
  const f = setup();
  f.say('!메뉴판 추가 10 오이데 오이데🩷', true);
  assert.doesNotMatch(f.say('!메뉴판'), /후원 메뉴판/, '제목이 없으면 예전처럼 목록만');
  assert.match(f.say('!메뉴판 제목 🩷 Spoon Reaction 🩷'), /DJ 전용/);
  assert.match(f.say('!메뉴판 제목 🩷 Spoon Reaction 🩷', true), /바꿨어요/);
  assert.equal(f.say('!메뉴판'), '🩷 Spoon Reaction 🩷\n10스푼 · 오이데 오이데🩷');
  assert.match(f.say('!메뉴판 제목 ' + '가'.repeat(41), true), /40자/);
  assert.match(f.say('!메뉴판 제목 지우기', true), /기본/);
  assert.equal(f.store.load('a').settings.donationMenuTitle, '');
});

test('메뉴판 제목 설정 검사: 40자·한 줄, 예전 방은 빈 제목', () => {
  assert.throws(() => validateSettings({ ...defaults(), donationMenuTitle: '가'.repeat(41) }), /40자/);
  assert.throws(() => validateSettings({ ...defaults(), donationMenuTitle: '한\n줄' }), /40자/);
  const old = defaults(); delete old.donationMenuTitle;
  assert.equal(validateSettings(old).donationMenuTitle, '');
});

test('!메뉴판 추가: 스푼 금액별 리액션을 여러 개 한 번에, "1스푼" 표기도 받습니다', () => {
  const f = setup();
  assert.match(f.say('!메뉴판 추가 1 힝구 / 5 구구까까'), /DJ 전용/);
  assert.match(f.say('!메뉴판 추가 1 힝구 / 5 구구까까 / 30 토리토리도토리', true), /리액션 3개를 메뉴판에 넣었어요: 1스푼·5스푼·30스푼 \(새로 3개, 수정 0개\)/);
  assert.equal(f.say('!메뉴판'), '1스푼 · 힝구\n5스푼 · 구구까까\n30스푼 · 토리토리도토리');
  assert.match(f.say('!메뉴판 추가 1스푼 힝구힝구', true), /1스푼 리액션을 수정했습니다/);
  assert.match(f.say('!메뉴판 추가 1,000스푼 귀요미송', true), /1,000스푼 리액션을 등록했습니다/);
  assert.equal(f.store.load('a').settings.donationReactions['1'], '힝구힝구');
  assert.match(f.say('!메뉴판 삭제 30스푼', true), /30스푼 리액션을 삭제했습니다/);
  for (const bad of ['!메뉴판 추가', '!메뉴판 추가 하트', '!메뉴판 추가 10', '!메뉴판 추가 0 영스푼', '!메뉴판 추가 1 힝구 / 5'])
    assert.match(f.say(bad, true), /사용법/, bad);
  assert.equal(Object.keys(f.store.load('a').settings.donationReactions).length, 3);
});

test('메뉴판은 DJ가 직접 입력: 처음엔 비어 있고, !메뉴판 입력 후 한 줄씩 적으면 추가됩니다', async () => {
  const store = new Store(); let time = Date.parse('2026-12-09T00:00:00Z'), seq = 0;
  const engine = new Engine(store, { now: () => time, int: a => a });
  store.create('a', 'A');
  const say = async (message, dj = false) => { time += 21000; return (await engine.handleAsync('a', { id: 'm' + (++seq), user: { id: dj ? 'a' : 'u1', nickname: dj ? 'DJ' : '청취자' }, message, isDj: dj })).text || ''; };
  assert.deepEqual(store.load('a').settings.donationReactions, {}, '미리 넣어 둔 항목 없음');
  assert.match(await say('!메뉴판'), /아직 DJ가 후원 메뉴판을 등록하지 않았어요/);
  assert.match(await say('!메뉴판', true), /!메뉴판 입력/);
  assert.match(await say('!메뉴판 입력'), /DJ 전용/);
  assert.match(await say('!메뉴판 입력', true), /한 줄씩/);
  assert.match(await say('1 힝구', true), /1스푼 리액션을 등록했습니다/);
  assert.match(await say('5스푼 구구까까', true), /5스푼 리액션을 등록했습니다/);
  assert.match(await say('30 토리토리도토리\n50 사랑해', true), /리액션 2개/);
  assert.doesNotMatch(await say('99 해킹'), /등록/, '청취자 글은 메뉴판에 안 들어감');
  assert.doesNotMatch(await say('오늘 날씨 좋다', true), /등록/, '금액으로 시작하지 않는 DJ 말은 그대로 대화');
  assert.match(await say('!메뉴판 완료', true), /입력을 마쳤어요\. 지금 메뉴판에 4개/);
  assert.doesNotMatch(await say('100 노래', true), /등록/, '완료 뒤에는 추가 안 됨');
  assert.equal(await say('!메뉴판'), '1스푼 · 힝구\n5스푼 · 구구까까\n30스푼 · 토리토리도토리\n50스푼 · 사랑해');
  assert.match(await say('!메뉴판 등록 10 하트', true), /10스푼 리액션을 등록했습니다/);
  assert.match(await say('!메뉴판 초기화', true), /초기화 확인/);
  assert.match(await say('!메뉴판 초기화 확인'), /DJ 전용/);
  assert.match(await say('!메뉴판 초기화 확인', true), /비웠어요/);
  assert.deepEqual(store.load('a').settings.donationReactions, {});
});

test('메뉴판 입력 모드는 10분 동안 아무 입력이 없으면 끝납니다', async () => {
  const store = new Store(); let time = Date.parse('2026-12-09T00:00:00Z'), seq = 0;
  const engine = new Engine(store, { now: () => time, int: a => a });
  store.create('a', 'A');
  const say = (message, gap = 21000) => { time += gap; return engine.handle('a', { id: 'm' + (++seq), user: { id: 'a', nickname: 'DJ' }, message, isDj: true }).text || ''; };
  say('!메뉴판 입력');
  assert.doesNotMatch(say('1 힝구', 11 * 60000), /등록/);
  assert.deepEqual(store.load('a').settings.donationReactions, {});
});
