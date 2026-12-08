// DJ 정규 방송 시간(!정규시간)을 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Store, validateSettings, defaults, asksRegularSchedule } from '../core.mjs';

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
  assert.equal(f.say('!정규시간'), 'DJ가 아직 정규시간을 등록하지 않았어요.');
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
