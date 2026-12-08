// DJ가 !봇끄기 / !봇켜기로 봇을 잠시 끄고 다시 켤 수 있는지 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Store, botPowerCommand } from '../core.mjs';
import { Outbox } from '../outbox.mjs';

function setup() {
  const store = new Store();
  let time = Date.parse('2026-12-08T00:00:00Z'), counter = 0;
  const engine = new Engine(store, { now: () => time, int: (a) => a });
  store.create('a', 'A');
  const say = (message, { id, dj = false, delivery = false } = {}) => {
    time += 21000;
    return engine.handle('a', { id: `event-${++counter}`, user: { id: id ?? (dj ? 'dj' : 'u1'), nickname: dj ? 'DJ' : '청취자' }, message, isDj: dj, delivery });
  };
  say('!내정보 생성');
  return { store, engine, say, room: () => store.load('a') };
}

test('봇 켜기·끄기 명령 형태를 알아듣습니다', () => {
  for (const t of ['!봇끄기', '!봇 끄기', '!봇 off', '!봇꺼', '! 봇 OFF', '!강퇴', '!봇강퇴', '!봇 나가']) assert.equal(botPowerCommand(t), 'off', t);
  assert.equal(botPowerCommand('!강퇴 닉네임'), null, '뒤에 대상이 있으면 봇 끄기가 아님');
  for (const t of ['!봇켜기', '!봇 켜기', '!봇 on', '!봇켜']) assert.equal(botPowerCommand(t), 'on', t);
  for (const t of ['!봇호출', '!봇', '봇끄기', '!봇끄기 지금']) assert.equal(botPowerCommand(t), null, t);
});

test('DJ가 봇을 끄면 아무 명령에도 답하지 않고, !봇켜기로 다시 켭니다', () => {
  const f = setup();
  assert.match(f.say('!봇끄기').text, /DJ 전용/);
  assert.equal(f.room().settings.botOff, false);
  assert.match(f.say('!봇끄기', { dj: true }).text, /봇을 껐어요/);
  assert.equal(f.room().settings.botOff, true);
  assert.equal(f.say('!내정보').text, null);
  assert.equal(f.say('!도움말', { dj: true }).text, null);
  assert.equal(f.say('!봇켜기').text, null, '청취자는 켤 수 없고 답도 없음');
  assert.equal(f.say('!봇끄기', { dj: true }).text, null);
  assert.match(f.say('!봇 on', { dj: true }).text, /다시 켰어요/);
  assert.equal(f.room().settings.botOff, false);
  assert.ok(f.say('!내정보').text);
  assert.match(f.say('!봇켜기', { dj: true }).text, /이미 켜져/);
});

test('꺼짐·켜짐 확인 메시지는 봇이 꺼져 있어도 전송 대기열에 남습니다', async () => {
  const f = setup();
  f.say('!봇끄기', { dj: true, delivery: true });
  const outbox = new Outbox(f.store);
  const keys = f.store.db.prepare("SELECT event_key FROM outbox WHERE room='a'").all().map(row => row.event_key);
  assert.ok(keys.some(key => key.startsWith('bot-power:')));
  assert.ok(outbox.list('a').length >= 1);
});

test('예전에 저장된 방도 봇 켜짐으로 읽고, 설정 저장 검사를 통과합니다', () => {
  const f = setup();
  const r = f.room(); delete r.settings.botOff;
  f.store.db.prepare('UPDATE rooms SET data=? WHERE id=?').run(JSON.stringify(r), 'a');
  assert.equal(f.room().settings.botOff, false);
});

test('DJ가 !강퇴라고 하면 봇이 꺼지고, !봇켜기로 돌아옵니다', () => {
  const f = setup();
  assert.match(f.say('!강퇴').text, /DJ 전용/);
  assert.match(f.say('!강퇴', { dj: true }).text, /봇을 껐어요/);
  assert.equal(f.room().settings.botOff, true);
  assert.equal(f.say('!내정보').text, null);
  assert.match(f.say('!봇켜기', { dj: true }).text, /다시 켰어요/);
});
