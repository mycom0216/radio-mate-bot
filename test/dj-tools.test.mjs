// DJ 타이머(!타이머)와 휴방일(!휴방)을 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Store } from '../core.mjs';
import { Spoon } from '../spoon.mjs';
import { parseTimer, durationText, parseOffDay, offDayNotice } from '../dj-tools.mjs';
import { nextRegularBroadcast } from '../regular-schedule.mjs';

const H = 3600000, D = 24 * H;
const start = Date.parse('2026-12-08T03:00:00Z'); // 화요일 낮 12시 KST

function setup() {
  const store = new Store(); let time = start, seq = 0;
  const engine = new Engine(store, { now: () => time, int: a => a });
  store.create('a', 'A');
  const say = (message, dj = false) => { time += 21000; return engine.handle('a', { id: 'm' + (++seq), user: { id: dj ? 'dj' : 'fan' + seq, nickname: dj ? 'DJ' : '하늘' }, message, isDj: dj }).text; };
  return { store, engine, say, at: () => time, set: t => { time = t; } };
}

test('타이머 시간 표현을 읽습니다', () => {
  assert.deepEqual(parseTimer('10분'), { ms: 600000, memo: '' });
  assert.deepEqual(parseTimer('1시간 30분 노래 끝'), { ms: 5400000, memo: '노래 끝' });
  assert.deepEqual(parseTimer('90초'), { ms: 90000, memo: '' });
  assert.equal(parseTimer('노래 끝'), null);
  assert.equal(durationText(5400000), '1시간 30분');
  assert.equal(durationText(90000), '1분 30초');
});

test('DJ만 타이머를 맞추고, 누구나 남은 시간을 보며, 범위·개수를 지킵니다', () => {
  const f = setup();
  try {
    assert.match(f.say('!타이머'), /진행 중인 타이머가 없어요/);
    assert.match(f.say('!타이머 10분'), /DJ만/);
    assert.match(f.say('!타이머 노래', true), /사용법/);
    assert.match(f.say('!타이머 10초', true), /30초부터 3시간/);
    assert.match(f.say('!타이머 4시간', true), /30초부터 3시간/);
    assert.match(f.say('!타이머 10분 노래 끝', true), /10분 타이머 시작! \(노래 끝\)/);
    assert.match(f.say('!타이머'), /1\. 9분 \d+초 남음 · 노래 끝/);
    for (let i = 0; i < 4; i++) f.say('!타이머 5분', true);
    assert.match(f.say('!타이머 5분', true), /5개까지/);
    assert.match(f.say('!타이머 취소 1', true), /1개를 취소/);
    assert.match(f.say('!타이머 취소', true), /4개를 취소/);
    assert.match(f.say('!타이머'), /없어요/);
  } finally { f.store.db.close(); }
});

test('시간이 된 타이머는 방송 중일 때 채팅으로 알리고, 방송이 아니면 조용히 지웁니다', async t => {
  const f = setup();
  try {
    t.mock.method(Date, 'now', () => f.at());
    const spoon = new Spoon(f.store, f.engine, {});
    spoon.kickOutbox = () => {};
    spoon.sendDetailed = async () => ({ kind: 'sent' });
    f.say('!타이머 1분 퀴즈 마감', true);
    f.store.transaction('a', r => { r.live = true; r.lastResponse = f.at(); });
    f.set(f.at() + 30000); await spoon.tick();
    const pending = () => f.store.db.prepare("SELECT text FROM outbox WHERE room='a' AND event_key LIKE 'timer:%'").all().map(x => x.text);
    assert.deepEqual(pending(), []);
    f.set(f.at() + 31000); await spoon.tick();
    assert.deepEqual(pending(), ['⏰ 타이머 끝! 퀴즈 마감']);
    assert.deepEqual(f.store.load('a').timers, []);
    f.say('!타이머 1분', true);
    f.store.transaction('a', r => { r.live = false; });
    f.set(f.at() + 61000); await spoon.tick();
    assert.equal(pending().length, 1, '방송이 아니면 알리지 않음');
    assert.deepEqual(f.store.load('a').timers, []);
  } finally { f.store.db.close(); }
});

test('휴방 날짜를 읽고, 지난 날짜는 내년으로 봅니다', () => {
  assert.equal(parseOffDay('내일', start), '2026-12-09');
  assert.equal(parseOffDay('12-10', start), '2026-12-10');
  assert.equal(parseOffDay('1월 3일', start), '2027-01-03');
  assert.equal(parseOffDay('12-01', start), '2027-12-01');
  assert.equal(parseOffDay('2-29', start), null, '내년(2027)은 평년');
  assert.equal(parseOffDay('아무때나', start), null);
});

test('DJ가 휴방일을 등록하면 !휴방·!다음방송·!정규시간에서 알리고 그날 방송을 건너뜁니다', () => {
  const f = setup();
  try {
    // 월·목 밤 10시 정규 방송 기록
    const slots = [];
    for (const week of [0, 1, 2]) { const s = Date.parse('2026-12-07T13:00:00Z') - week * 7 * D; slots.push({ start: s, end: s + 2 * H }); }
    for (const week of [0, 1]) { const s = Date.parse('2026-12-03T13:00:00Z') - week * 7 * D; slots.push({ start: s, end: s + 2 * H }); }
    f.store.transaction('a', r => { r.liveSlots = slots; });
    assert.match(f.say('!휴방'), /예정된 휴방일이 없어요/);
    assert.match(f.say('!휴방 12-10'), /DJ만/);
    assert.match(f.say('!휴방 언젠가', true), /사용법/);
    assert.match(f.say('!휴방 12-10', true), /12월 10일\(목\)을 휴방일로 등록/);
    assert.match(f.say('!휴방'), /휴방 예정: 12월 10일\(목\)/);
    const next = f.say('!다음방송');
    assert.match(next, /다음 정규 방송은 월요일 밤 10시쯤/, '목요일 휴방이면 다음 월요일');
    assert.match(next, /🌙 휴방: 12월 10일\(목\)/);
    assert.match(f.say('!정규시간'), /🌙 휴방: 12월 10일\(목\)/);
    assert.match(f.say('!휴방 취소 12-10', true), /취소했어요/);
    assert.match(f.say('!다음방송'), /목요일 밤 10시쯤/);
    assert.equal(offDayNotice(f.store.load('a'), f.at()), '');
  } finally { f.store.db.close(); }
});

test('nextRegularBroadcast는 휴방일을 건너뜁니다', () => {
  const slots = [0, 1].map(week => { const s = Date.parse('2026-12-03T13:00:00Z') - week * 7 * D; return { start: s, end: s + H }; });
  assert.equal(nextRegularBroadcast(slots, start).at, Date.parse('2026-12-10T13:00:00Z'));
  assert.equal(nextRegularBroadcast(slots, start, { offDays: ['2026-12-10'] }).at, Date.parse('2026-12-17T13:00:00Z'));
});
