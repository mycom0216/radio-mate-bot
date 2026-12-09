// 이번 묶음(명령어 사용 현황 · 단계별 시작 마법사 · 신규 청취자 안내 · 백업 이름표/복원 미리보기)을 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Store } from '../core.mjs';
import { recordUsage, usageTotals, unusedFeatures, usageText, USAGE_KEEP_DAYS } from '../command-usage.mjs';
import { applySetupStep, applySchedule, applyTalk, SETUP_STEPS } from '../quick-setup.mjs';
import { shouldGuide, markGuided, GUIDED_MAX } from '../newcomer-guide.mjs';
import { backupLabel, describeDiff, diffMessage, DEFAULT_BACKUP_LABEL, historyText } from '../backup-diff.mjs';
import { Outbox } from '../outbox.mjs';
import { recommendCap, recommendText } from '../bot-volume.mjs';

const NOW = Date.parse('2026-12-09T03:00:00Z'); // 한국 시간 12월 9일 12:00
function setup() {
  const store = new Store(); let time = NOW, seq = 0;
  const engine = new Engine(store, { now: () => time, int: (a) => a });
  store.create('a', 'A');
  const say = (message, user = 'dj', extra = {}) => { time += 21000; return engine.handle('a', { id: 'v' + (++seq), user: { id: user, nickname: user === 'dj' ? 'DJ' : '하늘' }, message, isDj: user === 'dj', ...extra }).text; };
  const keys = () => store.db.prepare('SELECT event_key FROM outbox WHERE room=?').all('a').map(x => x.event_key);
  return { store, engine, say, keys, now: () => time };
}

test('사용 현황: 날짜별로 세고 오래된 날짜는 지운다', () => {
  const r = {};
  recordUsage(r, '출석', NOW); recordUsage(r, '출석', NOW); recordUsage(r, '신청곡', NOW);
  recordUsage(r, '복권', NOW - 3 * 86400000);
  const t = usageTotals(r, NOW);
  assert.deepEqual(t.list.map(x => [x.cmd, x.count]), [['출석', 2], ['복권', 1], ['신청곡', 1]]);
  assert.equal(t.total, 4);
  recordUsage(r, '운세', NOW + USAGE_KEEP_DAYS * 86400000);          // 14일 뒤 기록 → 처음 날짜는 정리됨
  assert.equal(Object.keys(r.cmdUsage).includes('2026-12-09'), false);
  assert.match(usageText({}, NOW), /아직 없어요/);
  assert.ok(unusedFeatures({ cmdUsage: { '2026-12-09': { 출석: 1 } } }, NOW).includes('낚시'));
  assert.ok([...usageText(r, NOW + USAGE_KEEP_DAYS * 86400000)].length <= 200);
});

test('!사용현황: 알려진 명령어만 세고 DJ만 볼 수 있다', () => {
  const f = setup();
  f.say('!출석', 'u1'); f.say('!출석', 'u2'); f.say('!없는명령어xyz', 'u1');
  assert.match(f.say('!사용현황', 'u1'), /DJ 전용/);
  const text = f.say('!사용현황');
  assert.match(text, /!출석 2/);
  assert.doesNotMatch(text, /없는명령어/);
  f.store.db.close();
});

test('마법사: 단계별 적용은 비어 있는 것만 채우고 두 번째는 변화 없음', () => {
  const s = { donationReactions: {}, quizQuestions: [] };
  assert.match(applySetupStep(s, 'menu').text, /메뉴판 7개/);
  assert.match(applySetupStep(s, 'menu').text, /이미 이 단계는/);
  applySetupStep(s, 'quiz');
  assert.equal(s.quizQuestions.length, 12);
  assert.match(applySetupStep(s, 'games').text, /게임 6개/);
  assert.equal(s.quiz, true);
  assert.deepEqual(applySetupStep(s, 'schedule', '매주 금 밤 10시').changed, ['정규시간 "매주 금 밤 10시"']);
  assert.equal(s.regularSchedule, '매주 금 밤 10시');
  assert.throws(() => applySchedule(s, 'a'.repeat(101)), /100자/);
  assert.throws(() => applySchedule(s, '두 줄\n입니다'), /한 줄/);
  assert.match(applyTalk(s, '조용'), /봇 말수 조용/);
  assert.equal(applyTalk(s, '조용'), '');
  assert.throws(() => applyTalk(s, '시끄러움'), /조용·보통·활발/);
  assert.throws(() => applySetupStep(s, 'nope'), /알 수 없는/);
  assert.deepEqual(SETUP_STEPS, ['menu', 'quiz', 'games', 'schedule', 'talk']);
});

test('신규 안내: 조건 판단과 기억 인원 제한', () => {
  const base = { newcomerGuide: true, settings: {} };
  const ok = { userId: 'u1', message: '안녕하세요', isDj: false, hadProfile: false };
  assert.equal(shouldGuide(base, ok), true);
  assert.equal(shouldGuide({ ...base, newcomerGuide: false }, ok), false, '기본은 꺼짐');
  assert.equal(shouldGuide(base, { ...ok, isDj: true }), false);
  assert.equal(shouldGuide(base, { ...ok, hadProfile: true }), false);
  assert.equal(shouldGuide(base, { ...ok, message: '!출석' }), false);
  assert.equal(shouldGuide({ ...base, settings: { quiet: true } }, ok), false);
  assert.equal(shouldGuide({ ...base, guided: { u1: '2026-12-09' } }, ok), false);
  const r = {};
  for (let i = 0; i < GUIDED_MAX + 5; i++) markGuided(r, 'u' + i, i < 5 ? '2026-01-01' : '2026-12-09');
  assert.equal(Object.keys(r.guided).length, GUIDED_MAX);
  assert.equal(Object.hasOwn(r.guided, 'u0'), false, '가장 오래된 기록부터 지움');
});

test('!신규안내: 켜면 처음 채팅한 청취자에게 한 번만 안내를 쌓는다', () => {
  const f = setup();
  const chat = (user, message) => f.say(message, user, { delivery: true });
  chat('n1', '안녕하세요');
  assert.equal(f.keys().some(k => k.startsWith('guide:')), false, '꺼져 있으면 안내 없음');
  assert.match(f.say('!신규안내'), /꺼져 있어요/);
  assert.match(f.say('!신규안내 아무거나'), /사용법/);
  assert.match(f.say('!신규안내 켜기'), /켜져 있어요/);
  assert.match(f.say('!신규안내', 'n9'), /DJ 전용/);
  chat('n2', '안녕하세요'); chat('n2', '또 왔어요');
  assert.deepEqual(f.keys().filter(k => k.startsWith('guide:')), ['guide:n2']);
  chat('n3', '!출석');                                              // 이미 명령어로 시작한 사람은 제외
  assert.equal(f.keys().includes('guide:n3'), false);
  f.say('!신규안내 끄기');
  chat('n4', '안녕하세요');
  assert.equal(f.keys().includes('guide:n4'), false);
  f.store.db.close();
});

test('신규 안내도 봇 상한에 걸린다(선택적 발언)', async () => {
  const { isOptionalKey } = await import('../bot-volume.mjs');
  assert.equal(isOptionalKey('guide:u1'), true);
});

test('백업 이름표: 이유를 저장하고 예전 백업은 기본 이름', () => {
  assert.equal(backupLabel(''), DEFAULT_BACKUP_LABEL);
  assert.equal([...backupLabel('가'.repeat(80))].length, 40);
  const f = setup();
  f.say('!빠른설정');
  const rows = f.store.db.prepare('SELECT reason FROM backups WHERE room=?').all('a');
  assert.ok(rows.some(x => x.reason === '빠른 설정 직전'));
  f.store.backup('a');
  assert.ok(f.store.db.prepare('SELECT reason FROM backups WHERE room=?').all('a').some(x => x.reason === DEFAULT_BACKUP_LABEL));
  f.store.db.close();
});

test('복원 미리보기: 바뀌는 항목을 문장으로 알려 준다', () => {
  const cur = { donationReactions: { 1: '가' }, quizQuestions: [], fishing: true, requests: true, notice: 'A', price: 1 };
  const old = { donationReactions: {}, quizQuestions: [1, 2], fishing: false, requests: false, notice: 'B', price: 2 };
  const lines = describeDiff(cur, old);
  assert.deepEqual(lines, ['메뉴판 1개 → 0개', '퀴즈 0문제 → 2문제', '켜진 게임 1개 → 0개', '신청곡 받기 켬 → 끔', '공지 문구 바뀜', '그 밖의 세부 설정 1곳']);
  assert.match(diffMessage(cur, old), /^복원하면 이렇게 바뀌어요: 메뉴판/);
  assert.match(diffMessage(cur, cur), /바뀌는 것이 없어요/);
});

test('!봇상한 추천: 기록이 적으면 20, 많으면 가장 바쁜 시간의 약 70%', () => {
  const f = setup();
  assert.match(f.say('!봇상한 추천'), /기본값을 권해요: 시간당 20개/);
  const out = new Outbox(f.store);
  for (let i = 0; i < 40; i++) out.enqueue('a', 'chat-opener:' + i, '말' + i, f.now() - 600000);   // 10분 전 1시간 칸에 40개
  const rec = recommendCap(f.store.db, 'a', f.now());
  assert.equal(rec.peak >= 40, true);
  assert.equal(rec.cap % 5, 0);
  assert.ok(rec.cap >= 5 && rec.cap <= 500);
  assert.match(recommendText(rec), /추천 상한: 시간당/);
  assert.match(f.say('!봇상한 추천', 'u1'), /DJ 전용/);
  f.store.db.close();
});

test('!설정이력 · !설정되돌리기: 미리보기 → 확인 → 복원, 한 번 더 하면 원복', () => {
  const f = setup();
  assert.match(f.say('!설정되돌리기'), /되돌릴 백업이 아직 없어요/);
  assert.match(f.say('!설정이력'), /기록이 없어요/);
  f.say('!빠른설정');
  assert.equal(Object.keys(f.store.load('a').settings.donationReactions).length, 7);
  assert.match(f.say('!설정이력'), /빠른 설정 직전/);
  assert.match(f.say('!설정되돌리기', 'u1'), /DJ 전용/);
  const preview = f.say('!설정되돌리기');
  assert.match(preview, /빠른 설정 직전.*메뉴판 7개 → 0개.*!설정되돌리기 확인/);
  assert.equal(Object.keys(f.store.load('a').settings.donationReactions).length, 7, '미리보기만으로는 바뀌지 않음');
  assert.match(f.say('!설정되돌리기 확인'), /되돌렸어요/);
  assert.equal(Object.keys(f.store.load('a').settings.donationReactions).length, 0);
  assert.match(f.say('!설정이력'), /되돌리기 직전/);
  f.say('!설정되돌리기 확인');                                        // 다시 앞으로
  assert.equal(Object.keys(f.store.load('a').settings.donationReactions).length, 7);
  assert.match(historyText([{ time: NOW, reason: '' }]), /12\/9 12:00 자동 백업/);
  f.store.db.close();
});
