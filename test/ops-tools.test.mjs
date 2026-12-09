// 도배 방지·봇 점검·초성 퀴즈·끝말잇기 점수판·자리비움 안내·신청곡 중복 안내·방송 마무리를 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Store } from '../core.mjs';
import { SpamGuard, SPAM_MUTE_MS } from '../spam-guard.mjs';
import { initials, CHOSUNG_WORDS, CHOSUNG_MS } from '../chosung.mjs';
import { parseAway } from '../dj-status.mjs';
import { recentPlayNote, closingText, CLOSING_RE } from '../broadcast-tools.mjs';

const NOW = Date.parse('2026-12-09T03:00:00Z');
// step=0 이면 시간이 흐르지 않아(같은 순간에 연달아 보냄) 도배 검사를 시험할 수 있어요.
function setup({ int = (a, b) => a, step = 21000 } = {}) {
  const store = new Store(); let time = NOW, seq = 0;
  const engine = new Engine(store, { now: () => time, int });
  store.create('a', 'A');
  const say = (message, user = 'u1', nickname = '하늘') => { time += step; return engine.handle('a', { id: 'm' + (++seq), user: { id: user, nickname }, message, isDj: user === 'dj' }).text || ''; };
  return { store, engine, say, advance: ms => { time += ms; }, now: () => time };
}

test('도배 방지 모듈: 같은 말 5번이면 경고 후 1분 제한, 시간이 지나면 풀림', () => {
  const g = new SpamGuard(); let t = NOW;
  for (let i = 0; i < 4; i++) assert.equal(g.check('a', 'u1', '안녕', t += 1000).block, false);
  const hit = g.check('a', 'u1', '안녕', t += 1000);
  assert.equal(hit.block, true); assert.match(hit.warn, /너무 빠르게 반복/);
  const again = g.check('a', 'u1', '다른 말', t += 1000);
  assert.deepEqual([again.block, again.warn], [true, null], '경고는 한 번만');
  assert.equal(g.check('a', 'u2', '안녕', t).block, false, '다른 사람은 영향 없음');
  assert.equal(g.check('a', 'u1', '안녕', t + SPAM_MUTE_MS + 1).block, false, '1분 뒤 풀림');
});

test('도배 방지 모듈: 서로 다른 말도 5초 안에 8번이면 제한, 천천히 보내면 괜찮음', () => {
  const g = new SpamGuard(); let t = NOW;
  for (let i = 0; i < 7; i++) assert.equal(g.check('a', 'u1', 'm' + i, t += 500).block, false);
  assert.equal(g.check('a', 'u1', 'm7', t += 500).block, true);
  const slow = new SpamGuard(); let s = NOW;
  for (let i = 0; i < 30; i++) assert.equal(slow.check('a', 'u1', 'x' + i, s += 1500).block, false);
  assert.equal(g.check('a', 'u1', '', t).block, false, '빈 글은 검사하지 않음');
});

test('도배 방지: 청취자 도배는 막고 DJ는 제외, !도배방지 끄기·켜기·상태는 DJ 전용', () => {
  const f = setup({ step: 0 });
  const outs = Array.from({ length: 5 }, () => f.say('!출석현황'));
  assert.match(outs[4], /너무 빠르게 반복돼요/);
  assert.equal(f.say('!출석현황'), '', '제한 중에는 조용히 무시');
  for (let i = 0; i < 12; i++) assert.doesNotMatch(f.say('!시간', 'dj'), /너무 빠르게/, 'DJ는 제외');
  f.advance(25000);
  assert.match(f.say('!도배방지', 'u2'), /DJ 전용/);
  assert.match(f.say('!도배방지 상태', 'dj'), /도배 방지 켜짐 .* 지금 제한 중 1명/);
  assert.match(f.say('!도배방지 끄기', 'dj'), /도배 방지 꺼짐/);
  for (let i = 0; i < 12; i++) assert.doesNotMatch(f.say('!출석현황', 'u3', '바다'), /너무 빠르게/, '꺼 두면 제한 없음');
  assert.match(f.say('!도배방지 켜기', 'dj'), /도배 방지 켜짐/);
  assert.match(f.say('!도배방지 모름', 'dj'), /사용법/);
});

test('!봇점검: DJ만, 연결·전송 상태를 한 줄로 보여 줍니다', () => {
  const f = setup();
  assert.match(f.say('!봇점검'), /DJ 전용/);
  const out = f.say('!봇점검', 'dj');
  assert.match(out, /^🩺 봇 점검: 방송 연결 안 됨 · 봇 켜짐 · 전송 대기 0건 · 최근 30분 실패 0건 · 마지막 응답 .+ · 도배 방지 켜짐/);
  assert.ok([...out].length <= 200);
  f.store.db.prepare("INSERT INTO outbox(id,room,event_key,text,created,due,attempts,status) VALUES('o1','a','k1','x',?,?,0,'failed')").run(f.now() - 1000, f.now());
  assert.match(f.say('!봇점검', 'dj'), /최근 30분 실패 1건 .*전송 기록을 확인하세요/);
  assert.match(f.say('!봇점검 뭐', 'dj'), /사용법/);
});

test('초성 퀴즈: 출제·오답·힌트·정답 점수·순위·시간 종료·DJ 포기', () => {
  assert.equal(initials('바나나'), 'ㅂㄴㄴ');
  assert.equal(initials('A1 가'), 'A1 ㄱ');
  assert.ok(CHOSUNG_WORDS.every(([w]) => /^[가-힣]+$/u.test(w)));
  const f = setup();
  assert.match(f.say('!초성'), /^🔡 초성 퀴즈! ㅂㄴㄴ \(과일, 3글자\)/);
  assert.match(f.say('!초성'), /이미 초성 퀴즈 중이에요! ㅂㄴㄴ/);
  assert.match(f.say('!초성 사과'), /^❌ '사과'은\(는\) 아니에요\. ㅂㄴㄴ/);
  assert.match(f.say('!초성 힌트'), /첫 글자는 '바'/);
  assert.match(f.say('!초성 바 나나', 'u2', '바다'), /^🎉 바다님 정답! '바나나' · 누적 1승/);
  assert.match(f.say('!초성 바나나'), /진행 중인 초성 퀴즈가 없어요/);
  f.say('!초성'); assert.match(f.say('!초성 바나나', 'u2', '바다'), /누적 2승/);
  f.say('!초성'); f.say('!초성 바나나');
  assert.match(f.say('!초성순위'), /^🏆 초성 퀴즈 순위: 1\. 바다 2승 · 2\. 하늘 1승/);
  f.say('!초성'); assert.match(f.say('!초성 포기'), /DJ만 할 수 있어요/);
  assert.match(f.say('!초성 포기', 'dj'), /정답은 '바나나'였어요/);
  f.say('!초성'); f.advance(CHOSUNG_MS + 1000);
  assert.match(f.say('!초성 바나나'), /시간 종료! 정답은 '바나나'였어요/);
  assert.match(setup().say('!초성순위'), /아직 초성 퀴즈 기록이 없어요/);
});

test('끝말잇기 점수판: 이긴 판 수와 이은 단어 수를 쌓아 !끝말순위로 보여 줍니다', () => {
  const f = setup();
  assert.match(f.say('!끝말순위'), /아직 끝말잇기 기록이 없어요/);
  f.say('!끝말잇기'); // 첫 단어: 기차
  assert.match(f.say('!잇기 차표', 'u1', '하늘'), /^⭕/);
  assert.match(f.say('!잇기 표범', 'u2', '바다'), /^⭕/);
  assert.match(f.say('!끝말잇기 종료', 'dj'), /마지막 승자: 바다님/);
  f.say('!끝말잇기'); f.say('!잇기 차표', 'u1', '하늘'); f.advance(4 * 60000); // 시간 초과로 끝남: 하늘 승
  assert.match(f.say('!끝말잇기'), /마지막 승자: 하늘님/);
  assert.match(f.say('!끝말순위'), /^🏆 끝말잇기 순위: 1\. 하늘 1승\(2단어\) · 2\. 바다 1승\(1단어\)$/);
});

test('자리비움 안내: !자리비움 10분 → !언제 로 복귀 예정 시간을 알려 줍니다', () => {
  assert.deepEqual(parseAway('10분'), { text: '', minutes: 10 });
  assert.deepEqual(parseAway('커피 타러 5 분'), { text: '커피 타러', minutes: 5 });
  assert.deepEqual(parseAway('식사 999분'), { text: '식사', minutes: null });
  assert.deepEqual(parseAway('화장실'), { text: '화장실', minutes: null });
  const f = setup();
  assert.match(f.say('!언제'), /DJ는 지금 방송 중입니다/);
  assert.match(f.say('!자리비움 10분', 'dj'), /^DJ 상태: 자리비움 · 10분 뒤 복귀 예정/);
  assert.match(f.say('!언제'), /^DJ 상태: 자리비움 \(1분 전부터\) · 약 10분 뒤 복귀 예정$|^DJ 상태: 자리비움 .* 약 10분 뒤 복귀 예정$/);
  f.advance(11 * 60000);
  assert.match(f.say('!언제'), /곧 돌아올 거예요/);
  assert.match(f.say('!상태 커피 타는 중 5분', 'dj'), /^DJ 상태: 커피 타는 중 · 5분 뒤 복귀 예정/);
  assert.match(f.say('!잠시', 'dj'), /^DJ 상태: 잠시 자리비움 · 잠시만/);
  assert.match(f.say('!복귀', 'dj'), /DJ 복귀했습니다/);
  assert.match(f.say('!언제'), /지금 방송 중/);
});

test('신청곡 중복 안내: 최근 3시간 안에 나온 곡은 신청은 받되 알려 줍니다', () => {
  const song = { title: '봄날' };
  assert.equal(recentPlayNote([{ title: '봄날', completedAt: NOW - 600000 }], song, NOW), ' ⚠ 이 곡은 10분 전에 이미 나왔어요.');
  assert.match(recentPlayNote([{ title: ' 봄 날', completedAt: NOW - 90 * 60000 }], song, NOW), /1시간 30분 전/);
  assert.equal(recentPlayNote([{ title: '봄날', completedAt: NOW - 4 * 3600000 }], song, NOW), '', '3시간이 지나면 안내 없음');
  assert.equal(recentPlayNote([{ title: '다른곡', completedAt: NOW - 1000 }], song, NOW), '');
  assert.equal(recentPlayNote(undefined, song, NOW), '');
  const f = setup();
  f.store.transaction('a', r => { r.songHistory = [{ title: '봄날', completedAt: NOW - 600000 }]; });
  f.say('!내정보 생성'); f.say('!내정보 생성', 'u2', '바다');
  const first = f.say('!신청곡 봄날');
  assert.match(first, /^신청 완료: 봄날 · 대기 1번째\. ⚠ 이 곡은 \d+분 전에 이미 나왔어요\./);
  assert.doesNotMatch(f.say('!신청곡 새로운곡', 'u2', '바다'), /이미 나왔어요/);
});

test('방송 마무리: !마무리(DJ)와 DJ의 마무리 인사 채팅이 요약 인사를 보냅니다', () => {
  assert.match('오늘 방송은 여기까지 할게요 여러분 고마워요', CLOSING_RE);
  assert.match('이제 방송 마칠게요~', CLOSING_RE);
  assert.doesNotMatch('오늘 방송 재밌네요', CLOSING_RE);
  assert.doesNotMatch('방송 마칠 때까지 있을게요', CLOSING_RE);
  assert.equal(closingText(['가나다', '라마바', '사아자'], 9), '가나다 | 라마바');
  const f = setup();
  assert.match(f.say('!마무리'), /DJ 전용/);
  f.say('!출석', 'u1', '하늘');
  const out = f.say('!마무리', 'dj');
  assert.match(out, /^🌙 오늘도 함께해 주셔서 고마워요! 💜/);
  assert.ok([...out].length <= 200);
  assert.match(f.say('!마무리 지금', 'dj'), /사용법/);
  const g = setup();
  assert.match(g.say('오늘 방송은 여기까지 할게요', 'dj'), /오늘도 함께해 주셔서 고마워요/);
  assert.doesNotMatch(g.say('오늘 방송은 여기까지예요', 'dj'), /오늘도 함께해 주셔서/, '30분 안에는 한 번만');
  g.advance(31 * 60000);
  assert.match(g.say('이만 방송 마칠게요', 'dj'), /오늘도 함께해 주셔서/);
  assert.doesNotMatch(g.say('오늘 방송은 여기까지 할게요', 'u1'), /오늘도 함께해 주셔서/, '청취자 말에는 반응하지 않음');
});
