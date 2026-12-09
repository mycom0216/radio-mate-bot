// 귀엽고 사랑스러운 말투(해요체·'~'·이모티콘)와 먼저 말 걸 때의 애교를 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Store } from '../core.mjs';
import { Outbox } from '../outbox.mjs';
import { cuteText, aegyoText, CUTE_EMOJI, AEGYO_PREFIX } from '../cute-tone.mjs';

const hasEmoji = t => /\p{Extended_Pictographic}/u.test(t);

test('딱딱한 끝맺음을 해요체로 바꾸고 이모티콘을 붙입니다', () => {
  assert.match(cuteText('신청 접수합니다.'), /^신청 접수해요~ \S+$/u);
  assert.match(cuteText('후원자님, 10 스푼 감사합니다!'), /^후원자님, 10 스푼 감사해요! \S+$/u);
  assert.match(cuteText('여기는 라디오입니다.'), /^여기는 라디오예요~ \S+$/u, '받침 없는 말 뒤는 예요');
  assert.match(cuteText('여기는 방송국입니다.'), /^여기는 방송국이에요~ \S+$/u, '받침 있는 말 뒤는 이에요');
  assert.match(cuteText('좋습니다.'), /^좋아요~/u, '양성 모음은 아요');
  assert.match(cuteText('없습니다.'), /^없어요~/u, '음성 모음은 어요');
  assert.match(cuteText('했습니다.'), /^했어요~/u, '았·었·겠 뒤는 어요');
  assert.match(cuteText('잘 부탁드립니다.'), /^잘 부탁드려요~/u);
  assert.match(cuteText('안녕하세요'), /^안녕하세요~ \S+$/u, '문장 끝 요는 ~');
  assert.match(cuteText('오늘도 즐거웠어요.'), /^오늘도 즐거웠어요~ \S+$/u);
});

test('이미 이모티콘이 있거나 주소가 있으면 건드리지 않고, 두 번 적용해도 같음', () => {
  assert.equal(cuteText('🎲 하늘님, 7 나왔어요.'), '🎲 하늘님, 7 나왔어요~');
  assert.equal(cuteText('https://youtu.be/abc 신청 완료입니다.'), 'https://youtu.be/abc 신청 완료입니다.');
  const once = cuteText('감사합니다.');
  assert.equal(cuteText(once), once);
  assert.equal(cuteText(''), '');
  assert.equal(cuteText('같은 글은 같은 이모티콘'), cuteText('같은 글은 같은 이모티콘'));
  assert.ok(CUTE_EMOJI.some(e => cuteText('안녕').endsWith(e)));
});

test('길이 제한(200자)을 넘기지 않습니다', () => {
  const long = '가'.repeat(199);
  assert.ok([...cuteText(long)].length <= 200);
  const exact = '나'.repeat(200);
  assert.equal(cuteText(exact), exact, '더 붙일 자리가 없으면 그대로');
  assert.ok([...aegyoText('안녕하세요 '.repeat(25))].length <= 200);
});

test('먼저 말 걸 때는 매번 애교 한마디와 끝맺음이 붙습니다', () => {
  const out = aegyoText('하늘님은 오늘 하루 어땠어요?');
  assert.ok(AEGYO_PREFIX.some(p => out.startsWith(p)), out);
  assert.ok(hasEmoji(out));
  assert.match(out, /하늘님은 오늘 하루 어땠어요/);
  assert.equal(aegyoText('하늘님은 오늘 하루 어땠어요?'), out, '같은 글은 같은 결과');
  const variants = new Set(['오늘 뭐 했어요?', '배고프지 않아요?', '노래 신청해요~', '졸리지 않아요?', '방송 어때요?', '날씨 좋아요'].map(t => aegyoText(t).split(' ')[0]));
  assert.ok(variants.size > 1, '문장마다 조금씩 달라요');
});

test('전송 대기열: 일반 답은 귀엽게, 봇이 먼저 거는 말은 애교로, !귀염 끄기면 그대로', () => {
  const store = new Store(), outbox = new Outbox(store);
  store.create('r', '방');
  outbox.enqueue('r', 'k1', '신청 접수합니다.');
  outbox.enqueue('r', 'chat-opener:1', '오늘 하루 어땠어요?');
  const rows = outbox.list('r').map(x => [x.text]);
  assert.match(rows[0][0], /^신청 접수해요~ \S+$/u);
  assert.ok(AEGYO_PREFIX.some(p => rows[1][0].startsWith(p)), rows[1][0]);
  store.transaction('r', r => { r.cuteOff = true; });
  outbox.enqueue('r', 'k2', '신청 접수합니다.');
  assert.equal(outbox.list('r').at(-1).text, '신청 접수합니다.');
  outbox.enqueue('nobody', 'k3', '없는 방입니다.'); // 방이 없으면 건드리지 않음(오류 없이 저장 시도만)
});

test('!귀염: DJ만 켜기·끄기·상태, 기본은 켜짐', () => {
  const store = new Store(); let time = Date.parse('2026-12-09T03:00:00Z'), seq = 0;
  const engine = new Engine(store, { now: () => time, int: (a) => a });
  store.create('a', 'A');
  const say = (message, user = 'u1') => { time += 21000; return engine.handle('a', { id: 'm' + (++seq), user: { id: user, nickname: '하늘' }, message, isDj: user === 'dj' }).text || ''; };
  assert.match(say('!귀염 끄기'), /DJ 전용/);
  assert.match(say('!귀염 상태', 'dj'), /켜져 있어요/);
  assert.match(say('!귀염 끄기', 'dj'), /꺼져 있어요/);
  assert.equal(store.load('a').cuteOff, true);
  assert.match(say('!귀염 켜기', 'dj'), /켜져 있어요/);
  assert.equal(store.load('a').cuteOff, false);
  assert.match(say('!귀염 뭐', 'dj'), /사용법/);
});
