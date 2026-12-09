import test from 'node:test';
import assert from 'node:assert/strict';
import {DonationVoice} from '../donation-voice.mjs';
import {DonationVoicePlayer} from '../public/donation-voice.mjs';

const donor = {id: 'donor', nickname: '청취자'};
const donation = (id, amount, message, time) => ({id, data: {amount, message, user: donor, time}});

test('voice alerts apply only to a single gift of at least 10 spoons in the connected DJ room', () => {
  const alerts = new DonationVoice();
  const {cursor} = alerts.read('dj');
  alerts.donation('dj', donation('d9', 9, '작은 선물'));
  alerts.donation('other-dj', donation('d10', 10, '다른 방송'));
  alerts.donation('dj', donation('d10', 10, '응원해요'));
  alerts.donation('dj', donation('d10', 10, '중복'));
  assert.deepEqual(alerts.read('dj', cursor).events, [{kind: 'donation', text: '청취자님, 응원해요'}]);
  assert.deepEqual(alerts.read('other-dj', cursor).events, [{kind: 'donation', text: '청취자님, 다른 방송'}]);
  assert.deepEqual(alerts.read('dj').events, []);
  assert.deepEqual(alerts.read('dj', 'old-server:0').events, []);
});

test('an empty or filtered donation message reads one eligible subsequent chat from its donor', () => {
  let now = 100_000;
  const alerts = new DonationVoice(() => now);
  const {cursor} = alerts.read('dj');
  const chat = {id: 'c1', user: donor, message: '반가워요', sentTime: now + 1};
  alerts.donation('dj', donation('d1', 10, '금칙어', new Date(now).toISOString()), ['금칙어']);
  alerts.chat('dj', {...chat, sentTime: now - 1});
  alerts.chat('other-dj', chat);
  alerts.chat('dj', {...chat, user: {id: 'other', nickname: donor.nickname}});
  alerts.chat('dj', {...chat, message: '!내정보'});
  assert.deepEqual(alerts.read('dj', cursor).events, [{kind: 'donation', text: ''}]);
  alerts.chat('dj', chat);
  alerts.donation('dj', donation('d2', 20));
  alerts.chat('dj', chat);
  alerts.chat('dj', {...chat, id: 'c2', message: '두 번째 후원'});
  alerts.chat('dj', {...chat, id: 'c3', message: '일반 채팅'});
  assert.deepEqual(alerts.read('dj', cursor).events, [
    {kind: 'donation', text: ''}, {kind: 'chat', text: '청취자님, 반가워요'},
    {kind: 'donation', text: ''}, {kind: 'chat', text: '청취자님, 두 번째 후원'}
  ]);
  alerts.donation('dj', donation('d3', 10));
  now += 60_000;
  alerts.chat('dj', {...chat, id: 'late', sentTime: now});
  assert.deepEqual(alerts.read('dj', cursor).events, []);
  alerts.prune();
  assert.equal(alerts.rooms.size, 0);
});

test('browser queues a donation tone before its text and stops queued speech when disabled', async () => {
  const output = [];
  const player = new DonationVoicePlayer({onStop: () => output.push('stop')});
  const audio = {close: async () => {}};
  player.audio = audio;
  player.tone = () => output.push('tone');
  player.speak = async text => { output.push(text); };
  player.queue.push({kind: 'donation', text: '응원해요'}, {kind: 'chat', text: '반가워요'});
  await player.play(audio);
  assert.deepEqual(output, ['tone', '응원해요', '반가워요']);
  player.queue.push({kind: 'donation', text: '취소'});
  const playing = player.play(audio);
  player.stop();
  await playing;
  assert.deepEqual(output.slice(3), ['tone', 'stop']);
});

test('auto start listens right away but stays silent until the first click unlocks sound', async () => {
  const listeners = new Map(), output = [];
  let state = 'suspended', allowResume = false;
  class FakeAudio {
    get state() { return state; }
    resume() { if (allowResume) state = 'running'; return allowResume ? Promise.resolve() : new Promise(() => {}); }
    close() { return Promise.resolve(); }
  }
  const saved = {AudioContext: globalThis.AudioContext, speechSynthesis: globalThis.speechSynthesis, SpeechSynthesisUtterance: globalThis.SpeechSynthesisUtterance, addEventListener: globalThis.addEventListener, removeEventListener: globalThis.removeEventListener};
  Object.assign(globalThis, {
    AudioContext: FakeAudio, speechSynthesis: {}, SpeechSynthesisUtterance: class {},
    addEventListener: (name, fn) => listeners.set(name, fn),
    removeEventListener: name => listeners.delete(name)
  });
  try {
    const player = new DonationVoicePlayer({read: async () => ({cursor: 'c0', events: [{kind: 'donation', text: '응원'}]}), onStop: () => {}, onUnlock: () => output.push('unlock')});
    player.tone = () => output.push('tone');
    player.schedule = () => {};
    await player.start('dj', {auto: true});
    assert.equal(player.enabled, true);
    assert.equal(player.locked, true);
    assert.ok(listeners.has('pointerdown'));
    await player.poll(player.audio);
    assert.deepEqual(player.queue, []);
    assert.deepEqual(output, []);
    allowResume = true;
    listeners.get('pointerdown')();
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(player.locked, false);
    assert.deepEqual(output, ['tone', 'unlock']);
    assert.equal(listeners.size, 0);
    player.stop();
  } finally {
    Object.assign(globalThis, saved);
  }
});

import {readFileSync} from 'node:fs';
test('대시보드는 DJ가 버튼을 누르지 않아도 후원 낭독을 자동으로 켜고, 끈 설정은 그 탭에서만 기억한다', () => {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /function voicePref\(value\)\{try\{if\(value===undefined\)return sessionStorage\.getItem\(VOICE_PREF\)!=='0'/);
  assert.doesNotMatch(app, /localStorage\.(get|set)Item\(VOICE_PREF/, '영구 저장소에 꺼 둔 설정을 남기지 않음');
  assert.match(app, /setInterval\(\(\)=>void autoStartDonationVoice\(\),20000\)/, '꺼져 있으면 20초마다 다시 켬');
});

test('낭독 전용 창: 같은 후원 소식을 읽고, 서버가 페이지와 스크립트를 내려 주며, 대시보드에 열기 버튼이 있다', () => {
  const html = readFileSync(new URL('../public/voice-alert.html', import.meta.url), 'utf8');
  const script = readFileSync(new URL('../public/voice-alert.mjs', import.meta.url), 'utf8');
  const index = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const server = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.match(html, /<script src="\/voice-alert\.mjs" type="module">/);
  assert.doesNotMatch(html, /<script>[^<]/, '인라인 스크립트 없음(CSP)');
  assert.match(script, /import \{DonationVoicePlayer\} from '\.\/donation-voice\.mjs'/);
  assert.match(script, /\/api\/donation-voice\?/);
  assert.match(script, /setInterval\(\(\) => void ensureStarted\(\), RETRY_MS\)/);
  assert.match(index, /href="\/voice-alert" target="_blank" rel="noopener"/);
  assert.match(server, /'\/voice-alert':'voice-alert\.html'/);
  assert.match(server, /'\/voice-alert\.mjs':'voice-alert\.mjs'/);
});
