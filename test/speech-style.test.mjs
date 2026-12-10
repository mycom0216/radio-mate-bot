// 봇 말씨(존댓말·반말·반항·섞기): 변환 규칙, 안전장치, 명령, 실제 보내는 글에 적용되는지를 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Store } from '../core.mjs';
import { cuteText } from '../cute-tone.mjs';
import { banmal, rebel, styleText, styleStatusText, styleSampleText, applyStyle, warmPercent, STYLES, MIX_PERCENT, REBEL_PREFIX, WARM_RAMP_MIN, WARM_MAX_PERCENT } from '../speech-style.mjs';

test('반말 변환: 해요체·합쇼체·특수형', () => {
  const cases = [
    ['저장했어요~ 🌸', '저장했어~ 🌸'],
    ['신청곡이에요', '신청곡이야'],
    ['방송 중이 아니에요.', '방송 중이 아니야.'],
    ['가수예요.', '가수야.'],
    ['저장했습니다.', '저장했어.'],
    ['좋습니다.', '좋아.'],
    ['신청곡입니다.', '신청곡이야.'],
    ['가수입니다', '가수야'],
    ['처리합니다.', '처리해.'],
    ['프로필이 자동으로 만들어집니다~ ✨', '프로필이 자동으로 만들어져~ ✨'],
    ['곧 갑니다.', '곧 가.'],
    ['메뉴판을 바꿉니다.', '메뉴판을 바꿔.'],
    ['설정을 씁니다.', '설정을 써.'],
    ['곧 보냅니다', '곧 보내'],
    ['기록을 남깁니다.', '기록을 남겨.'],
    ['퀴즈를 만듭니다.', '퀴즈를 만들어.'],
    ['주사위를 굴립니다.', '주사위를 굴려.'],
    ['!출석 하세요', '!출석 해'],
    ['잠깐만 기다려 주세요!', '잠깐만 기다려 줘!'],
    ['저는 봇이에요', '나는 봇이야'],
    ['제가 알려 드릴게요', '내가 알려 드릴게'],
    ['대단하네요!', '대단하네!'],
    ['그렇죠?', '그렇지?'],
    ['여기 있어요, 확인해 보세요.', '여기 있어, 확인해 봐.'],
  ];
  for (const [from, to] of cases) assert.equal(banmal(from), to, from);
});

test('반말 변환: 낱말 속 글자와 보호 낱말은 건드리지 않는다', () => {
  assert.equal(banmal('필요해요'), '필요해');
  assert.equal(banmal('필요.'), '필요.', '명사 필요 보호');
  assert.equal(banmal('중요합니다'), '중요해');
  assert.equal(banmal('요리 시간이에요'), '요리 시간이야', '문장 앞 요리는 그대로');
  assert.equal(banmal('저기 요금 보세요'), '저기 요금 봐', '문장 중간 낱말 저기는 그대로');
  assert.equal(banmal(''), '');
});

test('반항: 반말 + 추임새, 이모티콘은 끝에 남고 길이 한도를 지킨다', () => {
  const out = rebel('저장했어요~ 🌸');
  assert.ok(REBEL_PREFIX.some(p => out.startsWith(p)), out);
  assert.match(out, /저장했어/);
  assert.ok(out.endsWith('~ 🌸') || out.endsWith('🌸'), out);
  assert.equal(rebel('저장했어요~ 🌸'), out, '같은 문장은 같은 결과');
  assert.match(rebel('뭐 하는 거예요?'), /뭐 하는 거야\?/, '물음표는 살림');
  const long = '가'.repeat(190) + '해요';
  assert.ok([...rebel(long)].length <= 200);
  assert.ok(!/흥|칫|거든|알았/.test(rebel(long).slice(5)), '한도를 넘으면 추임새를 뺌');
});

test('styleText: 존댓말은 그대로, URL 은 건드리지 않음, 섞기는 문장마다 결정적이고 비율이 맞다', () => {
  assert.equal(styleText('저장했어요', undefined), '저장했어요');
  assert.equal(styleText('저장했어요', '존댓말'), '저장했어요');
  assert.equal(styleText('주소는 https://example.com 이에요', '반말'), '주소는 https://example.com 이에요');
  assert.equal(styleText('저장했어요', '반말'), '저장했어');
  assert.equal(styleText('저장했어요', '모르는값'), '저장했어요');
  let banmalCount = 0;
  for (let i = 0; i < 400; i++) {
    const a = styleText('문장 ' + i + '번이에요', '섞기', { key: 'k' + i });
    assert.equal(a, styleText('문장 ' + i + '번이에요', '섞기', { key: 'k' + i }), '같은 입력은 같은 결과');
    if (a.endsWith('이야')) banmalCount++;
  }
  assert.ok(banmalCount > 400 * (MIX_PERCENT - 10) / 100 && banmalCount < 400 * (MIX_PERCENT + 10) / 100, '반말 비율 ' + banmalCount);
  assert.deepEqual(STYLES, ['존댓말', '반말', '반항', '섞기', '친해지기']);
  assert.match(styleStatusText(undefined), /존댓말/);
});

test('귀염과 함께: 귀염이 만든 해요체도 반말로, 귀염을 끈 합쇼체도 반말로', () => {
  assert.equal(styleText(cuteText('저장했습니다.', { level: '약하게' }), '반말'), '저장했어~');
  assert.equal(styleText('저장했습니다.', '반말'), '저장했어.');
});

function setup() {
  const store = new Store(); let time = Date.parse('2026-12-09T03:00:00Z'), seq = 0;
  const engine = new Engine(store, { now: () => time, int: (a) => a });
  store.create('a', 'A');
  const say = (message, user = 'dj', extra = {}) => { time += 21000; return engine.handle('a', { id: 's' + (++seq), user: { id: user, nickname: user === 'dj' ? 'DJ' : '하늘' }, message, isDj: user === 'dj', ...extra }).text; };
  const sent = () => store.db.prepare('SELECT text FROM outbox WHERE room=? ORDER BY created').all('a').map(x => x.text);
  return { store, say, sent };
}

test('!말씨 명령: DJ만, 모드 바꾸기·줄임말·상태·사용법', () => {
  const f = setup();
  assert.match(f.say('!말씨'), /지금 봇 말씨: 존댓말/);
  assert.match(f.say('!말씨 반말', 'u1'), /DJ 전용/);
  assert.match(f.say('!말씨 반말'), /지금 봇 말씨: 반말/);
  assert.equal(f.store.load('a').speechStyle, '반말');
  assert.match(f.say('!반항'), /반항/);
  assert.equal(f.store.load('a').speechStyle, '반항');
  assert.match(f.say('!섞기'.replace('!섞기', '!말씨 섞기')), /섞기/);
  assert.match(f.say('!존댓말'), /존댓말/);
  assert.equal(f.store.load('a').speechStyle, undefined, '존댓말은 설정을 지움');
  assert.match(f.say('!말씨 외계어'), /사용법/);
  f.store.db.close();
});

test('실제 보내는 글에 적용: 반말·반항 모드에서 같은 답이 다르게 나간다', () => {
  const f = setup();
  f.say('!출석', 'u1', { delivery: true });
  const polite = f.sent().at(-1);
  f.say('!말씨 반말');
  f.say('!출석', 'u2', { delivery: true });
  const casual = f.sent().at(-1);
  assert.ok(polite && casual);
  assert.notEqual(casual, polite);
  assert.ok(!/요[~.!?]?\s*\p{Extended_Pictographic}*$/u.test(casual), '반말이면 말끝에 요가 없어야 함: ' + casual);
  f.say('!반항');
  f.say('!출석', 'u3', { delivery: true });
  const rebellious = f.sent().at(-1);
  assert.ok(REBEL_PREFIX.some(p => rebellious.startsWith(p)), rebellious);
  assert.ok([...rebellious].length <= 200);
  f.store.db.close();
});

test('친해지기: 반말 확률이 시간에 따라 0%에서 최대치까지 오르고 끝까지 존댓말이 남는다', () => {
  const t0 = Date.parse('2026-12-09T03:00:00Z'), min = 60000;
  assert.equal(warmPercent(t0, 0), 0, '시작 시각이 없으면 0');
  assert.equal(warmPercent(t0, t0), 0);
  assert.equal(warmPercent(t0 + 30 * min, t0), Math.floor(WARM_MAX_PERCENT / 2));
  assert.equal(warmPercent(t0 + WARM_RAMP_MIN * min, t0), WARM_MAX_PERCENT);
  assert.equal(warmPercent(t0 + 999 * min, t0), WARM_MAX_PERCENT, '최대치에서 멈춤');
  assert.equal(warmPercent(t0 - 5 * min, t0), 0, '시계가 거꾸로 가도 0');
  const share = (now) => { let n = 0; for (let i = 0; i < 400; i++) if (styleText('문장 ' + i + '번이에요', '친해지기', { key: 'k' + i, now, since: t0 }).endsWith('이야')) n++; return n / 400; };
  assert.equal(share(t0), 0, '처음엔 전부 존댓말');
  const mid = share(t0 + 30 * min), late = share(t0 + 90 * min);
  assert.ok(mid > 0.2 && mid < 0.5, '중간 ' + mid);
  assert.ok(late > 0.6 && late < 0.8, '끝 ' + late);
  assert.ok(late < 1, '끝까지 존댓말이 섞임');
  assert.match(styleStatusText('친해지기', { now: t0 + 30 * min, since: t0 }), /친해지기 \(지금 반말 확률 35%\)/);
});

test('applyStyle: 설정·삭제·친해지기 시작 시각·잘못된 값', () => {
  const r = {};
  applyStyle(r, '반말', 5);
  assert.deepEqual(r, { speechStyle: '반말' });
  applyStyle(r, '친해지기', 77);
  assert.deepEqual(r, { speechStyle: '친해지기', speechSince: 77 });
  applyStyle(r, '섞기', 99);
  assert.deepEqual(r, { speechStyle: '섞기' }, '친해지기가 아니면 시작 시각을 지움');
  applyStyle(r, '존댓말', 1);
  assert.deepEqual(r, {});
  assert.throws(() => applyStyle(r, '외계어', 1), /말씨는/);
});

test('!말씨 미리보기와 친해지기 명령', () => {
  const f = setup();
  const preview = f.say('!말씨 미리보기');
  assert.match(preview, /존댓말:.*반말:.*반항:/);
  assert.ok([...preview].length <= 200);
  assert.ok([...styleSampleText()].length <= 200);
  assert.match(f.say('!말씨 미리보기', 'u1'), /DJ 전용/);
  assert.match(f.say('!친해지기'), /친해지기 \(지금 반말 확률 0%\)/);
  assert.equal(f.store.load('a').speechStyle, '친해지기');
  assert.ok(f.store.load('a').speechSince > 0);
  assert.match(f.say('!말씨 존댓말'), /존댓말/);
  assert.equal(f.store.load('a').speechSince, undefined);
  f.store.db.close();
});
