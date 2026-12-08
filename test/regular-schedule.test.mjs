// DJ 정규 방송 시간(!정규시간)을 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Store, validateSettings, defaults, asksRegularSchedule } from '../core.mjs';
import { autoRegularSchedule, recordLiveSlot, koreanClock } from '../regular-schedule.mjs';

function setup() {
  const store = new Store(); let time = Date.parse('2026-12-08T03:00:00Z'), seq = 0;
  const engine = new Engine(store, { now: () => time, int: a => a });
  store.create('a', 'A');
  const say = (message, dj = false) => { time += 21000; return engine.handle('a', { id: 'm' + (++seq), user: { id: dj ? 'dj' : 'u' + seq, nickname: '청취자' }, message, isDj: dj }).text; };
  return { store, say };
}

test('명령어 없이 물어보는 말을 알아듣고, 다른 말은 건드리지 않습니다', () => {
  for (const t of ['정규시간', '정규 시간', '정규시간?', '정규시간 언제야?', '정규시간 알려줘', '정규방송 시간 몇시예요', '정규시간이 언제에요?']) assert.ok(asksRegularSchedule(t), t);
  for (const t of ['정규시간에 꼭 올게요 다음에도 들을게요', '오늘 정규시간이야?', '시간', '!정규시간']) assert.ok(!asksRegularSchedule(t), t);
});

test('DJ가 정규시간을 등록하면 !정규시간이나 "정규시간"으로 알려 주고, 지우면 미등록 안내', () => {
  const f = setup();
  assert.match(f.say('!정규시간'), /아직 정규시간 정보가 없어요/);
  assert.match(f.say('!정규시간', true), /!정규시간 설정/);
  assert.match(f.say('!정규시간 설정 매주 월·수·금 밤 10시'), /DJ 전용/);
  assert.match(f.say('!정규시간 설정', true), /사용법/);
  assert.match(f.say('!정규시간 설정 매주 월·수·금 밤 10시~12시', true), /등록했어요/);
  assert.equal(f.say('!정규시간'), '📅 정규 방송 시간: 매주 월·수·금 밤 10시~12시');
  assert.equal(f.say('정규시간 언제야?'), '📅 정규 방송 시간: 매주 월·수·금 밤 10시~12시');
  assert.match(f.say('!정규시간 설정 ' + '가'.repeat(101), true), /100자/);
  assert.match(f.say('!정규시간 지우기', true), /지웠어요/);
  assert.equal(f.store.load('a').settings.regularSchedule, '');
});

test('정규시간 설정 검사: 100자·한 줄, 예전 방은 미등록', () => {
  assert.throws(() => validateSettings({ ...defaults(), regularSchedule: '가'.repeat(101) }), /100자/);
  assert.throws(() => validateSettings({ ...defaults(), regularSchedule: '월\n화' }), /100자/);
  const old = defaults(); delete old.regularSchedule;
  assert.equal(validateSettings(old).regularSchedule, '');
  assert.equal(validateSettings({ ...defaults(), regularSchedule: '  매일 밤 11시  ' }).regularSchedule, '매일 밤 11시');
});

// 한국 시간 2026-11-30(월)부터 날짜·시각으로 방송 기록을 만듭니다.
const KST = 9 * 3600000, MON = Date.UTC(2026, 10, 30) - KST, DAY = 86400000;
const slot = (dayOffset, hour, minute, minutes) => { const start = MON + dayOffset * DAY + (hour * 60 + minute) * 60000; return { start, end: start + minutes * 60000 }; };

test('같은 요일에 두 번 이상 방송한 시간으로 정규시간을 자동으로 정합니다', () => {
  const now = MON + 28 * DAY;
  // 4주 동안 월·수·금 밤 10시쯤 시작해 2시간, 토요일 오후 2시 1시간은 한 번뿐(정규 아님)
  const slots = [];
  for (let w = 0; w < 4; w++) for (const d of [0, 2, 4]) slots.push(slot(w * 7 + d, 22, w === 1 ? 10 : 0, 120));
  slots.push(slot(5, 14, 0, 60));
  assert.equal(autoRegularSchedule(slots, now), '매주 월·수·금 밤 10시~자정');
  // 요일마다 시간이 다르면 나눠서 보여 줌
  const mixed = [slot(0, 21, 0, 90), slot(7, 21, 0, 90), slot(3, 23, 30, 120), slot(10, 0, 30, 60), slot(17, 23, 30, 120)];
  assert.equal(autoRegularSchedule(mixed, MON + 20 * DAY), '매주 월 밤 9시~밤 10시 30분 / 매주 목 밤 11시 30분~새벽 1시 30분');
  // 자료 부족·짧은 방송·4주보다 오래된 기록은 쓰지 않음
  assert.equal(autoRegularSchedule([slot(0, 22, 0, 120)], now), null);
  assert.equal(autoRegularSchedule([slot(0, 22, 0, 10), slot(7, 22, 0, 10)], now), null);
  assert.equal(autoRegularSchedule([slot(0, 22, 0, 120), slot(7, 22, 0, 120)], MON + 60 * DAY), null);
  const daily = []; for (let d = 0; d < 14; d++) daily.push(slot(d, 20, 0, 60));
  assert.equal(autoRegularSchedule(daily, MON + 14 * DAY), '매일 저녁 8시~밤 9시');
});

test('한국어 시각 표기', () => {
  assert.equal(koreanClock(0), '새벽 12시');
  assert.equal(koreanClock(90), '새벽 1시 30분');
  assert.equal(koreanClock(12 * 60), '낮 12시');
  assert.equal(koreanClock(15 * 60), '오후 3시');
  assert.equal(koreanClock(1440), '자정');
  assert.equal(koreanClock(1440 + 60), '새벽 1시');
});

test('방송이 끝나면 기록이 쌓이고, DJ가 정하지 않았으면 !정규시간이 자동 시간을 알려 줍니다', () => {
  const store = new Store(); let time = MON + 28 * DAY, seq = 0;
  const engine = new Engine(store, { now: () => time, int: a => a });
  store.create('a', 'A');
  store.transaction('a', r => { for (let w = 0; w < 3; w++) for (const d of [1, 3]) engine.addLiveMinutes(r, slot(w * 7 + d, 21, 0, 60).start, slot(w * 7 + d, 21, 0, 60).end); });
  assert.equal(store.load('a').liveSlots.length, 6);
  const say = (message, dj = false) => { time += 21000; return engine.handle('a', { id: 'x' + (++seq), user: { id: dj ? 'dj' : 'u' + seq, nickname: '청취자' }, message, isDj: dj }).text; };
  assert.equal(say('정규시간'), '📅 정규 방송 시간: 매주 화·목 밤 9시~밤 10시 (최근 4주 방송 기준 자동)');
  say('!정규시간 설정 매주 화·목 밤 9시', true);
  assert.equal(say('!정규시간'), '📅 정규 방송 시간: 매주 화·목 밤 9시', 'DJ가 정한 값이 우선');
  const r = { liveSlots: [] }; recordLiveSlot(r, 0, 5 * 60000); assert.equal(r.liveSlots.length, 0, '30분 미만은 기록 안 함');
});
