// 청취자 생일(!생일)과 다음 정규 방송(!다음방송)을 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Store } from '../core.mjs';
import { parseBirthday, todayBirthdays } from '../birthday.mjs';
import { nextRegularBroadcast, untilText } from '../regular-schedule.mjs';

const H = 3600000, D = 24 * H;
function setup(start = '2026-12-08T03:00:00Z') {
  const store = new Store(); let time = Date.parse(start), seq = 0;
  const engine = new Engine(store, { now: () => time, int: a => a });
  store.create('a', 'A');
  const say = (message, user = 'fan', nickname = '하늘') => { time += 21000; return engine.handle('a', { id: 'm' + (++seq), user: { id: user, nickname }, message }).text; };
  return { store, engine, say, at: () => time, set: t => { time = t; } };
}

test('생일 날짜는 여러 형식을 받고, 없는 날짜는 거절합니다', () => {
  for (const [input, md] of [['12-25', '12-25'], ['12/25', '12-25'], ['1.5', '01-05'], ['0229', '02-29'], ['12월 25일', '12-25'], ['3월1일', '03-01']]) assert.equal(parseBirthday(input), md, input);
  for (const input of ['13-01', '02-30', '04-31', '0-5', '오늘', '2026-12-25', '']) assert.equal(parseBirthday(input), null, input);
  assert.deepEqual(todayBirthdays(Date.parse('2027-02-28T03:00:00Z')), ['02-28', '02-29'], '윤년이 아니면 2월 29일생은 28일에 축하');
  assert.deepEqual(todayBirthdays(Date.parse('2028-02-28T03:00:00Z')), ['02-28']);
});

test('!생일로 등록·확인·지우기, !생일 오늘로 오늘 생일인 청취자를 봅니다', () => {
  const f = setup();
  assert.match(f.say('!생일'), /예: !생일 12-25/);
  assert.match(f.say('!생일 2월 30일'), /사용법/);
  assert.match(f.say('!생일 12-08'), /12월 8일로 등록/);
  assert.match(f.say('!생일'), /12월 8일로 등록돼 있어요/);
  assert.match(f.say('!생일 오늘', 'other', '바다'), /오늘 생일: 하늘님/);
  assert.match(f.say('!생일 지우기'), /지웠어요/);
  assert.match(f.say('!생일 오늘', 'other', '바다'), /등록된 청취자가 없어요/);
});

test('생일인 청취자가 방송 중 처음 보이면 하루 한 번만 축하하고, 조용 모드·다른 날엔 하지 않습니다', () => {
  const f = setup();
  f.say('!생일 12-08');
  const user = { id: 'fan', nickname: '하늘' };
  assert.equal(f.engine.birthdayGreeting('a', user, f.at()), null, '방송 중이 아니면 축하하지 않음');
  f.store.transaction('a', r => { r.live = true; r.settings.quiet = true; });
  assert.equal(f.engine.birthdayGreeting('a', user, f.at()), null, '조용 모드');
  f.store.transaction('a', r => { r.settings.quiet = false; });
  assert.match(f.engine.birthdayGreeting('a', user, f.at()), /하늘님 생일 축하해요/);
  assert.equal(f.engine.birthdayGreeting('a', user, f.at() + H), null, '같은 날 두 번 축하하지 않음');
  assert.equal(f.engine.birthdayGreeting('a', { id: 'other', nickname: '바다' }, f.at()), null);
  assert.equal(f.engine.birthdayGreeting('a', user, f.at() + D), null, '다음 날은 생일 아님');
  assert.match(f.engine.birthdayGreeting('a', user, f.at() + 365 * D), /생일 축하해요/, '다음 해 생일에 다시 축하');
});

test('!다음방송은 최근 4주 기록으로 다음 정규 방송 요일·시각과 남은 시간을 알려 줍니다', () => {
  // 2026-12-08은 화요일. 지난 4주 동안 월·목 밤 10시(KST)에 2시간씩 방송
  const now = Date.parse('2026-12-08T03:00:00Z'); // 화요일 낮 12시 KST
  const slots = [];
  for (const week of [0, 1, 2]) { const start = Date.parse('2026-12-07T13:00:00Z') - week * 7 * D; slots.push({ start, end: start + 2 * H }); }
  for (const week of [0, 1]) { const start = Date.parse('2026-12-03T13:00:00Z') - week * 7 * D; slots.push({ start, end: start + 2 * H }); }
  const next = nextRegularBroadcast(slots, now);
  assert.equal(next.day, '목'); assert.equal(next.clock, '밤 10시');
  assert.equal(next.at, Date.parse('2026-12-10T13:00:00Z'));
  assert.equal(untilText(next.at - now), '2일 10시간');
  assert.equal(untilText(90 * 60000), '1시간 30분');
  // 새벽 1시 시작은 그 요일 새벽 1시로 계산 (하루 밀리지 않음)
  const late = [Date.parse('2026-12-02T16:00:00Z'), Date.parse('2026-11-25T16:00:00Z')].map(start => ({ start, end: start + H })); // 목요일 새벽 1시 KST
  const lateNext = nextRegularBroadcast(late, now);
  assert.equal(lateNext.day, '목'); assert.equal(lateNext.at, Date.parse('2026-12-09T16:00:00Z'));
  assert.equal(nextRegularBroadcast([], now), null);

  const f = setup();
  assert.match(f.say('!다음방송'), /아직 다음 방송 시간을 알 수 없어요/);
  f.store.transaction('a', r => { r.liveSlots = slots; });
  assert.match(f.say('!다음방송'), /다음 정규 방송은 목요일 밤 10시쯤이에요 \(약 2일 \d+시간/);
  f.store.transaction('a', r => { r.live = true; });
  assert.match(f.say('!다음방송'), /지금 방송 중/);
});

test('방송 중 생일 청취자가 보이면 축하 메시지가 전송 대기열에 한 번만 들어갑니다', async () => {
  const { Spoon } = await import('../spoon.mjs');
  // queueBirthday는 실제 시각(Date.now())을 쓰므로 오늘(한국 시간) 날짜로 등록합니다.
  const today = new Date(Date.now() + 9 * H).toISOString().slice(5, 10);
  const f = setup(new Date().toISOString());
  f.say('!생일 ' + today);
  f.store.transaction('a', r => { r.live = true; });
  const spoon = new Spoon(f.store, f.engine, {});
  spoon.kickOutbox = () => {};
  spoon.queueBirthday('a', { id: 'fan', nickname: '하늘' });
  spoon.queueBirthday('a', { id: 'fan', nickname: '하늘' });
  const rows = f.store.db.prepare("SELECT text FROM outbox WHERE room=? AND event_key LIKE 'birthday:%'").all('a');
  assert.equal(rows.length, 1);
  assert.match(rows[0].text, /하늘님 생일 축하해요/);
  f.store.db.close();
});
