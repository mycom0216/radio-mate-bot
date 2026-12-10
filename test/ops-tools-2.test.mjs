// 말투 강도·답장 밀림 안내·방 전용 초성 문제·출석 기념일·지난 방송 요약·도배 기록/해제를 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Store } from '../core.mjs';
import { Outbox } from '../outbox.mjs';
import { cuteText, aegyoText, AEGYO_PREFIX, CUTE_LEVELS } from '../cute-tone.mjs';
import { addChosungWord, removeChosungWord, listChosungWords, CHOSUNG_WORDS, CHOSUNG_CUSTOM_MAX } from '../chosung.mjs';
import { attendanceMilestone, kstStamp, saveBroadcastLog, broadcastLogLine } from '../broadcast-tools.mjs';

const NOW = Date.parse('2026-12-09T03:00:00Z'); // 한국 시간 2026-12-09 12:00
function setup({ int = (a, b) => a, step = 21000 } = {}) {
  const store = new Store(); let time = NOW, seq = 0;
  const engine = new Engine(store, { now: () => time, int });
  store.create('a', 'A');
  const say = (message, user = 'u1', nickname = '하늘') => { time += step; return engine.handle('a', { id: 'm' + (++seq), user: { id: user, nickname }, message, isDj: user === 'dj' }).text || ''; };
  return { store, engine, say, advance: ms => { time += ms; }, now: () => time };
}

test('말투 강도: 약하게는 이모티콘 없이, 강하게는 이모티콘 2개와 애교 끝맺음', () => {
  assert.deepEqual(CUTE_LEVELS, ['약하게', '보통', '강하게', '최강']);
  assert.equal(cuteText('감사합니다.', { level: '약하게' }), '감사해요~');
  const normal = cuteText('감사합니다.'), strong = cuteText('감사합니다.', { level: '강하게' });
  assert.match(normal, /^감사해요~ \p{Extended_Pictographic}$/u);
  assert.match(strong, /^감사해요~ \p{Extended_Pictographic}\p{Extended_Pictographic}$/u);
  assert.equal(aegyoText('오늘 어땠어요?', { level: '약하게' }), cuteText('오늘 어땠어요?', { level: '약하게' }), '약하게는 애교 없음');
  assert.ok(AEGYO_PREFIX.some(p => aegyoText('오늘 어땠어요?').startsWith(p)));
  assert.ok(aegyoText('오늘 어땠어요?', { level: '강하게' }).endsWith('💕💕'));
  assert.ok([...aegyoText('안녕하세요 '.repeat(25), { level: '강하게' })].length <= 200);
});

test('!귀염 강도: 약하게·보통·강하게로 정하면 전송 대기열에 반영, 끄기는 그대로', () => {
  const f = setup();
  assert.match(f.say('!귀염 약하게', 'dj'), /\(약하게\)/);
  assert.equal(f.store.load('a').cuteLevel, '약하게');
  const outbox = new Outbox(f.store);
  outbox.enqueue('a', 'k1', '신청 접수합니다.');
  assert.equal(outbox.list('a').at(-1).text, '신청 접수해요~');
  assert.match(f.say('!귀염 강하게', 'dj'), /\(강하게\)/);
  outbox.enqueue('a', 'k2', '신청 접수합니다.');
  assert.match(outbox.list('a').at(-1).text, /\p{Extended_Pictographic}{2}$/u);
  assert.match(f.say('!귀염 상태', 'dj'), /\(강하게\)/);
  assert.match(f.say('!귀염 보통', 'dj'), /\(보통\)/);
  assert.match(f.say('!귀염 끄기', 'dj'), /꺼져 있어요/);
  assert.match(f.say('!귀염 약하게', 'dj'), /켜져 있어요.*\(약하게\)/, '강도를 고르면 다시 켜짐');
  assert.match(f.say('!귀염 뭐', 'dj'), /약하게 · 보통 · 강하게/);
});

test('!봇점검: 전송 대기가 5건 이상이거나 오래 밀리면 알려 줍니다', () => {
  const f = setup();
  assert.doesNotMatch(f.say('!봇점검', 'dj'), /밀리고/);
  const add = (n, created) => f.store.db.prepare("INSERT INTO outbox(id,room,event_key,text,created,due,attempts,status) VALUES(?,?,?,?,?,?,0,'pending')").run('o' + n, 'a', 'k' + n, 'x', created, created + 999999999);
  for (let i = 0; i < 5; i++) add(i, f.now() - 1000);
  assert.match(f.say('!봇점검', 'dj'), /전송 대기 5건 ⚠ 답이 밀리고 있어요/);
  f.store.db.prepare("DELETE FROM outbox WHERE room='a'").run();
  add(9, f.now() - 120000);
  assert.match(f.say('!봇점검', 'dj'), /전송 대기 1건 ⚠ 답이 밀리고 있어요/, '1건이어도 1분 넘게 밀리면');
});

test('방 전용 초성 문제: 더하기·빼기·목록·검증·출제', () => {
  const r = {};
  assert.match(addChosungWord(r, '붕어빵', '간식'), /붕어빵\(ㅂㅇㅃ\) · 간식 · 방 전용 1개/);
  assert.match(addChosungWord(r, '붕어빵', '겨울'), /방 전용 1개/, '같은 단어는 덮어씀');
  assert.equal(r.chosungWords[0].category, '겨울');
  for (const bad of [['abc', '영어'], ['가', '한글자'], ['아주아주긴단어입니다', '길이']]) assert.throws(() => addChosungWord({}, ...bad), /사용법/);
  assert.throws(() => addChosungWord({}, '단어', '일곱글자분류야'), /6글자/);
  assert.match(addChosungWord({}, '호떡'), /직접/, '분류를 안 쓰면 직접');
  const big = {}; for (let i = 0; i < CHOSUNG_CUSTOM_MAX; i++) addChosungWord(big, '단어' + '가나다라마바사아자차카타파하'[i % 14] + '가나다라마바사아자차카타파하'[Math.floor(i / 14)], '분류');
  assert.throws(() => addChosungWord(big, '마지막', '분류'), /최대 30개/);
  assert.match(listChosungWords(r), /^🔡 방 전용 초성 문제 1개: 붕어빵\(겨울\)/);
  assert.match(listChosungWords({}), /기본 문제 \d+개는 항상/);
  assert.match(removeChosungWord(r, '붕어빵'), /방 전용 0개/);
  assert.throws(() => removeChosungWord(r, '붕어빵'), /없는 단어/);

  const f = setup({ int: (a, b) => b }); // 마지막 문제 = 방 전용 문제
  assert.match(f.say('!초성등록 붕어빵 간식'), /DJ만 관리/);
  assert.match(f.say('!초성등록 붕어빵 간식', 'dj'), /붕어빵\(ㅂㅇㅃ\)/);
  assert.match(f.say('!초성목록'), /붕어빵\(간식\)/);
  assert.match(f.say('!초성'), /ㅂㅇㅃ \(간식, 3글자\)/);
  assert.match(f.say('!초성 붕어빵', 'u2', '바다'), /바다님 정답/);
  assert.match(f.say('!초성등록 abc', 'dj'), /사용법/);
  assert.match(f.say('!초성삭제 붕어빵', 'dj'), /방 전용 0개/);
  assert.match(f.say('!초성삭제 붕어빵', 'dj'), /없는 단어/);
  assert.ok(CHOSUNG_WORDS.length >= 40);
});

test('출석 기념일: 연속 7일 등에 축하 문구', () => {
  assert.equal(attendanceMilestone(7), ' · 🎉 7일 연속 출석! 정말 대단해요');
  assert.equal(attendanceMilestone(8), '');
  const f = setup();
  f.say('!내정보 생성');
  const first = f.say('!출석');
  assert.doesNotMatch(first, /🎉/);
  f.store.transaction('a', r => { const u = r.users.u1; u.attendance = '2026-12-08'; u.attendStreak = 6; });
  assert.match(f.say('!출석'), /연속 7일 · 🎉 7일 연속 출석!/);
  f.store.transaction('a', r => { const u = r.users.u1; u.attendance = '2026-12-08'; u.attendStreak = 29; });
  assert.match(f.say('!출석'), /연속 30일 · 🎉 30일 연속 출석!/);
});

test('지난 방송 요약: 방송이 끝나면 저장, 같은 방송은 덮어쓰기, 짧은 연결은 제외, !지난방송(DJ)', () => {
  assert.equal(kstStamp(NOW), '12/09 12:00');
  const logs = {};
  assert.equal(saveBroadcastLog(logs, { start: 1, minutes: 2 }), false, '3분 미만은 저장 안 함');
  assert.equal(saveBroadcastLog(logs, { start: 1, minutes: 30, requests: 1, donations: 0, text: 'a' }), true);
  saveBroadcastLog(logs, { start: 1, minutes: 40, requests: 2, donations: 0, text: 'b' });
  saveBroadcastLog(logs, { start: 5, minutes: 10, requests: 0, donations: 0, text: 'c' });
  assert.deepEqual(logs.broadcastLogs.map(x => [x.start, x.minutes]), [[5, 10], [1, 40]]);
  assert.match(broadcastLogLine({ start: NOW, minutes: 60, requests: 4, donations: 2, attended: 3 }, 0), /^1\. 12\/09 12:00 · 60분 · 신청 4곡 · 후원 2건 · 출석 3명$/);

  const f = setup();
  assert.match(f.say('!지난방송'), /DJ 전용/);
  assert.match(f.say('!지난방송', 'dj'), /아직 저장된 지난 방송 요약이 없어요/);
  f.store.transaction('a', r => {
    r.live = true;
    f.engine.liveStart(r, f.now());
    r.report.requests = 4; r.report.donations = 2; r.report.spoons = 30;
    f.engine.liveMaintain(r, f.now() + 60 * 60000); // 방송이 이어지는 동안 확인 신호
    f.engine.liveEnd(r, f.now() + 60 * 60000 + 1000);
  });
  const saved = f.store.load('a').broadcastLogs;
  assert.equal(saved.length, 1);
  assert.equal(saved[0].minutes, 60);
  assert.equal(saved[0].requests, 4);
  assert.match(saved[0].text, /오늘도 함께해 주셔서 고마워요/);
  const list = f.say('!지난방송', 'dj');
  assert.match(list, /^📚 지난 방송 1개 · 자세히는 !지난방송 번호 \| 1\. .* · 60분 · 신청 4곡 · 후원 2건/);
  assert.equal(f.say('!지난방송 1', 'dj'), saved[0].text);
  assert.match(f.say('!지난방송 9', 'dj'), /사용법/);
  // 아주 짧은 연결은 기록하지 않음
  f.store.transaction('a', r => { f.engine.liveStart(r, f.now() + 7200000); f.engine.liveEnd(r, f.now() + 7200000 + 30000); });
  assert.equal(f.store.load('a').broadcastLogs.length, 1);
});

test('도배 기록·해제: 제한된 사람을 기록하고 DJ가 닉네임으로 풀어 줍니다', () => {
  const f = setup({ step: 0 });
  assert.match(f.say('!도배기록'), /DJ 전용/);
  assert.match(f.say('!도배기록', 'dj'), /제한된 청취자가 없어요/);
  for (let i = 0; i < 5; i++) f.say('!출석현황');
  assert.equal(f.engine.spam.isMuted('a', 'u1', f.now()), true);
  const log = f.store.load('a').spamLog;
  assert.deepEqual([log[0].id, log[0].name, log[0].reason], ['u1', '하늘', '같은 말 반복']);
  assert.match(f.say('!도배기록', 'dj'), /^🛡️ 최근 도배 제한 1건 \| 하늘 12\/09 \d\d:\d\d \(같은 말 반복\)/);
  assert.match(f.say('!도배해제', 'dj'), /사용법/);
  assert.match(f.say('!도배해제 없는사람', 'dj'), /찾지 못했어요/);
  assert.match(f.say('!도배해제 하늘', 'dj'), /하늘님의 도배 제한을 풀었어요/);
  assert.equal(f.engine.spam.isMuted('a', 'u1', f.now()), false);
  assert.match(f.say('!도배해제 하늘', 'dj'), /지금 제한 중이 아니에요/);
  for (let i = 0; i < 5; i++) f.say('!건배', 'u2', '바다');
  assert.equal(f.engine.spam.isMuted('a', 'u2', f.now()), true);
  assert.match(f.say('!도배해제 전체', 'dj'), /모두 풀었어요/);
  assert.equal(f.engine.spam.isMuted('a', 'u2', f.now()), false);
  f.advance(30000);
  assert.match(f.say('!도배해제 하늘', 'u3', '구름'), /DJ 전용/);
});

test('귀염 최강: 이모티콘 3개·말끝 ~~·애교 접두·접미가 더 붙고 길이 제한을 지킨다', () => {
  const strong = cuteText('신청곡 접수했습니다. 기다려 주세요.', { level: '강하게' });
  const max = cuteText('신청곡 접수했습니다. 기다려 주세요.', { level: '최강' });
  assert.match(max, /접수했어요~~ 기다려 주세요~~/);
  assert.equal([...max.matchAll(/\p{Extended_Pictographic}/gu)].length, 3);
  assert.equal([...strong.matchAll(/\p{Extended_Pictographic}/gu)].length, 2);
  const cheer = aegyoText('오늘 어땠어요?', { level: '최강' });
  assert.ok(cheer.startsWith('꺄~ ') && cheer.endsWith('💕💕💕'));
  // 길이 제한: 아무리 길어도 200자 이내, 원문이 넘치지 않게 강하게로 물러남
  const long = '안녕하세요 '.repeat(30);
  assert.ok([...cuteText(long, { level: '최강' })].length <= 200);
  assert.ok([...aegyoText('안녕하세요 '.repeat(25), { level: '최강' })].length <= 200);
  const f = setup();
  assert.match(f.say('!귀염 최강', 'dj'), /\(최강\)/);
  assert.equal(f.store.load('a').cuteLevel, '최강');
  const outbox = new Outbox(f.store);
  outbox.enqueue('a', 'k-max', '저장했습니다.');
  assert.match(f.store.db.prepare("select text from outbox where event_key='k-max'").get().text, /~~/);
  assert.match(f.say('!귀염 뭐', 'dj'), /강하게 · 최강/);
});
