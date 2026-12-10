// 봇 말 줄이기: 조용한 기본값, 예전 기본값 방의 한 번 전환, !봇수다 단계, 대화 끼어들기 끄기를 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Store, defaults, validateSettings } from '../core.mjs';
import { Conversation } from '../converse.mjs';
import { calmMigration, openerJoinMigration, currentLevel, parseLevel, applyLevel, chattyMigration } from '../chat-level.mjs';
// 기본 단계는 활발입니다. 조용 단계 동작을 시험할 때는 이 설정을 씁니다.
const quietLevel = () => applyLevel(structuredClone(defaults()), '조용');

test('새 방 기본값은 활발: 모든 채팅에 대답 · 활발 · 아무도 말 안 걸어도 1분마다 먼저 말 걸기', () => {
  const s = defaults();
  assert.deepEqual([s.chatMode, s.chatTalk, s.chatOpenerEnabled, s.chatOpenerMinutes, s.chatOpenerJoin], ['all', 'lively', true, 1, true]);
  assert.equal(currentLevel(s), '활발');
  assert.equal(validateSettings({ ...defaults(), chatOpenerMinutes: 1 }).chatOpenerMinutes, 1, '1분 간격 허용');
  assert.throws(() => validateSettings({ ...defaults(), chatOpenerMinutes: 0 }), /1~30/);
  assert.throws(() => validateSettings({ ...defaults(), chatOpenerJoin: 'yes' }), /끼어들기/);
});

test('예전 기본값 그대로인 방만 한 번 조용으로 바꾸고, DJ가 바꾼 방은 그대로 둡니다', () => {
  const old = calmMigration({ chatMode: 'all', chatTalk: 'normal', chatOpenerEnabled: true, chatOpenerMinutes: 3 });
  assert.deepEqual([old.chatMode, old.chatTalk, old.chatOpenerMinutes, old.chatOpenerJoin, old.chatCalmApplied], ['auto', 'quiet', 10, true, true]);
  const custom = calmMigration({ chatMode: 'all', chatTalk: 'lively', chatOpenerEnabled: true, chatOpenerMinutes: 3 });
  assert.deepEqual([custom.chatMode, custom.chatTalk, custom.chatOpenerMinutes, custom.chatOpenerJoin], ['all', 'lively', 3, true], '직접 고른 설정과 끼어들기 유지');
  const again = calmMigration({ chatMode: 'all', chatTalk: 'normal', chatOpenerMinutes: 3, chatCalmApplied: true });
  assert.equal(again.chatMode, 'all', '한 번 적용한 뒤 DJ가 다시 바꾼 값은 건드리지 않음');
  // 저장된 옛 방을 불러올 때도 적용됩니다.
  const store = new Store(); store.create('old', '옛 방송');
  store.db.prepare('UPDATE rooms SET data=? WHERE id=?').run(JSON.stringify((() => { const r = store.load('old'); Object.assign(r.settings, { chatMode: 'all', chatTalk: 'normal', chatOpenerMinutes: 3 }); delete r.settings.chatCalmApplied; delete r.settings.chatJoinApplied; delete r.settings.chatOpenerJoin; return r; })()), 'old');
  const loaded = store.load('old').settings;
  assert.deepEqual([loaded.chatMode, loaded.chatTalk, loaded.chatOpenerMinutes, loaded.chatOpenerJoin], ['auto', 'quiet', 10, true]);
});

test('!봇수다: 누구나 단계 보기, DJ만 끄기·조용·보통·활발로 한 번에 바꾸기', () => {
  const store = new Store(); let time = Date.parse('2026-12-08T12:00:00Z'), seq = 0;
  const engine = new Engine(store, { now: () => time, int: a => a });
  store.create('a', 'A');
  const say = (message, user = 'fan') => { time += 21000; return engine.handle('a', { id: 'm' + (++seq), user: { id: user, nickname: user === 'a' ? 'DJ' : '하늘' }, message, isDj: user === 'a' }).text; };
  assert.match(say('!봇수다'), /봇 수다: 활발 \(평범한 말에도 자주 대답하고, 1분마다 DJ와 청취자들에게 먼저 말 걸어요\)/);
  assert.match(say('!봇수다 활발'), /DJ만/);
  assert.match(say('!봇수다 시끄럽게', 'a'), /사용법: !봇수다 끄기/);
  assert.match(say('!봇수다 끄기', 'a'), /'끄기'\(으\)로 바꿨어요\. 명령어에만 대답하고 먼저 말 걸지 않아요/);
  let s = store.load('a').settings;
  assert.deepEqual([s.chatMode, s.chatOpenerEnabled], ['off', false]);
  validateSettings(structuredClone(s));
  assert.match(say('!봇수다 활발', 'a'), /'활발'/);
  s = store.load('a').settings;
  assert.deepEqual([s.chatMode, s.chatTalk, s.chatOpenerMinutes, s.chatOpenerJoin], ['all', 'lively', 1, true]);
  assert.match(say('!봇수다'), /봇 수다: 활발/);
  assert.equal(parseLevel('적게'), '조용'); assert.equal(parseLevel('OFF'), '끄기');
});

test('이미 조용 단계로 바뀐 방(끼어들기 꺼짐)도 한 번만 다시 먼저 말 걸기를 켜고, 먼저 말 걸기를 끈 방은 그대로', () => {
  const calm = openerJoinMigration({ chatOpenerEnabled: true, chatOpenerJoin: false, chatCalmApplied: true });
  assert.deepEqual([calm.chatOpenerJoin, calm.chatJoinApplied], [true, true]);
  const off = openerJoinMigration({ chatOpenerEnabled: false, chatOpenerJoin: false });
  assert.equal(off.chatOpenerJoin, false);
  const later = openerJoinMigration({ chatOpenerEnabled: true, chatOpenerJoin: false, chatJoinApplied: true });
  assert.equal(later.chatOpenerJoin, false, '적용 뒤 DJ가 끈 값은 유지');
});

test('끼어들기가 꺼져 있으면 채팅이 오가는 중에는 먼저 말 걸지 않고, 조용해지면 말 겁니다', () => {
  const conv = new Conversation({ int: a => a }); let now = Date.parse('2026-12-08T12:00:00Z');
  const room = { id: 'r', live: true, lastResponse: 0, settings: { ...quietLevel(), chatOpenerMinutes: 2, chatOpenerJoin: false } };
  conv.openerState('r', now);
  now += 3 * 60000; conv.noteActivity('r', now - 1000); conv.noteSpeaker('r', 'fan', '하늘', now - 1000);
  assert.equal(conv.takeOpener(room, now), null, '채팅 중 · 끼어들기 꺼짐');
  room.settings.chatOpenerJoin = true;
  assert.match(conv.takeOpener(room, now), /하늘님/, '끼어들기를 켜면 이름을 불러 끼어듦');
  room.settings.chatOpenerJoin = false; now += 3 * 60000;
  assert.ok(conv.takeOpener(room, now), '채팅이 간격 동안 조용하면 말 걸기');
});

test('조용 단계여도 "봇아"·"챗봇"·"bot"처럼 봇에게 직접 말하면 이름을 부른 것처럼 바로 대답합니다 (로봇 얘기는 제외)', () => {
  const conversation = new Conversation({ int: a => a }); const now = Date.parse('2026-12-08T12:00:00Z');
  const plan = (message, user) => conversation.plan({ roomId: 'r', event: { user: { id: user, nickname: '민수' }, message }, settings: quietLevel(), now, isRegion: () => false });
  for (const [i, text] of ['봇아 오늘 뭐 들을까', '챗봇님 심심해요', 'bot 너 이름 뭐야', '메이트야 노래 추천해줘'].entries()) assert.equal(plan(text, 'u' + i)?.trigger, 'call', text);
  assert.equal(plan('로봇 청소기 샀어요', 'x1'), null, '로봇 얘기에는 끼어들지 않음');
  assert.equal(plan('오늘 저는 공원에서 산책했어요', 'x2'), null, '평범한 말에는 끼어들지 않음');
});

test('관리 화면 봇 수다 버튼: 지금 단계를 강조하고, 누르면 그 단계 값으로 바로 저장됩니다', async () => {
  const { chatLevelButtons, applyLevel: apply } = await import('../public/chat-levels.mjs');
  const html = chatLevelButtons(quietLevel());
  for (const level of ['끄기', '조용', '보통', '활발']) assert.match(html, new RegExp(`data-chat-level="${level}"`));
  assert.match(html, /data-chat-level="조용" aria-pressed="true" class="primary"[^>]*>조용히</);
  assert.match(html, /봇 수다 · 지금 조용히/);
  assert.match(chatLevelButtons({ ...defaults(), chatMode: 'call' }), /지금 직접 설정/);
  const off = validateSettings(apply(structuredClone(defaults()), '끄기'));
  assert.equal(currentLevel(off), '끄기');
  assert.equal(currentLevel(validateSettings(apply(off, '조용'))), '조용', '끈 뒤 다시 조용히로 켜기');
  const { readFileSync } = await import('node:fs');
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8'), extra = readFileSync(new URL('../public/extra-ui.mjs', import.meta.url), 'utf8'), server = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.match(app, /\$\{chatLevelButtons\(s\)\}<div class="line"><strong>낚시 게임/, '대시보드 빠른 설정에 버튼');
  assert.match(app, /b\.dataset\.chatLevel/);
  assert.match(extra, /\$\{chatLevelButtons\(s\)\}/, '대화 설정 화면에도 버튼');
  assert.match(server, /'\/chat-levels\.mjs':'chat-levels\.mjs'/);
});

test('봇 이름이 "라봇이"면 "라봇아"·"라봇!"으로 불러도 바로 대답합니다', () => {
  const conversation = new Conversation({ int: a => a }); const now = Date.parse('2026-12-08T12:00:00Z');
  const settings = { ...quietLevel(), chatName: '라봇이' };
  const plan = (message, user) => conversation.plan({ roomId: 'r', event: { user: { id: user, nickname: '민수' }, message }, settings, now, isRegion: () => false });
  for (const [i, text] of ['라봇아 뭐해', '라봇이 안녕', '라봇! 노래 추천', '라봇님 심심해'].entries()) assert.equal(plan(text, 'u' + i)?.trigger, 'call', text);
  assert.equal(plan('고라봇 얘기', 'x1'), null, '다른 낱말 속 글자는 부른 것이 아님');
});

test('먼저 말 걸기 간격을 한 번만 줄입니다 (예전 단계 값 그대로인 방만)', async () => {
  const { openerFasterMigration } = await import('../chat-level.mjs');
  const quiet = openerFasterMigration({ chatMode: 'auto', chatTalk: 'quiet', chatOpenerEnabled: true, chatOpenerMinutes: 10 });
  assert.deepEqual([quiet.chatOpenerMinutes, quiet.chatFastApplied], [5, true]);
  assert.equal(openerFasterMigration({ chatMode: 'all', chatTalk: 'lively', chatOpenerEnabled: true, chatOpenerMinutes: 3 }).chatOpenerMinutes, 1);
  assert.equal(openerFasterMigration({ chatMode: 'auto', chatTalk: 'quiet', chatOpenerEnabled: true, chatOpenerMinutes: 7 }).chatOpenerMinutes, 7, 'DJ가 정한 간격 유지');
  assert.equal(openerFasterMigration({ chatTalk: 'quiet', chatOpenerMinutes: 10, chatFastApplied: true }).chatOpenerMinutes, 10, '한 번만');
  const store = new Store(); store.create('old', '옛 방송');
  store.db.prepare('UPDATE rooms SET data=? WHERE id=?').run(JSON.stringify((() => { const r = store.load('old'); Object.assign(r.settings, { chatMode: 'auto', chatTalk: 'quiet', chatOpenerMinutes: 10 }); delete r.settings.chatFastApplied; return r; })()), 'old');
  assert.equal(store.load('old').settings.chatOpenerMinutes, 5);
});

test('방송 연결 직후 아무도 채팅하지 않았으면 1분 뒤 먼저 말 걸고, DJ 이름을 압니다', () => {
  const conv = new Conversation({ int: a => a }); let now = Date.parse('2026-12-08T12:00:00Z');
  const room = { id: 'r', live: true, lastResponse: 0, djProfile: { nickname: '달빛' }, settings: { ...quietLevel() } };
  assert.equal(conv.takeOpener(room, now), null, '연결하자마자는 말 안 함');
  now += 59_000; assert.equal(conv.takeOpener(room, now), null);
  now += 1_000; assert.ok(conv.takeOpener(room, now), '1분 조용하면 첫 말');
  now += 60_000; assert.equal(conv.takeOpener(room, now), null, '그다음은 설정 간격(5분)');
  now += 4 * 60_000; assert.match(conv.takeOpener(room, now), /달빛님, /, '그다음 차례는 DJ를 이름으로 (청취자가 없으면 건너뜀)');
});

test('봇 이름 설정이 "메이트"여도 스푼 계정 이름처럼 "라봇아"·"라봇이"·"이은봇님"으로 부르면 바로 대답합니다 (로봇 얘기는 제외)', () => {
  const conversation = new Conversation({ int: a => a }); const now = Date.parse('2026-12-08T12:00:00Z');
  const settings = { ...quietLevel(), chatName: '메이트' };
  const plan = (message, user) => conversation.plan({ roomId: 'r', event: { user: { id: user, nickname: '민수' }, message }, settings, now, isRegion: () => false });
  for (const [i, text] of ['라봇아 뭐해', '라봇이 안녕', '라봇이야 심심해', '이은봇님 노래 추천해 줘', '라봇아'].entries()) assert.equal(plan(text, 'u' + i)?.trigger, 'call', text);
  for (const [i, text] of ['로봇이 청소해 줬어요', '청소로봇이 고장났어', '오늘 산책했어요'].entries()) assert.equal(plan(text, 'x' + i), null, text);
});

test('조용 모드여도 봇을 직접 부르면 대답하고, 평범한 말·인사에는 끼어들지 않습니다', () => {
  const conversation = new Conversation({ int: a => a }); const now = Date.parse('2026-12-08T12:00:00Z');
  const settings = { ...quietLevel(), quiet: true };
  const plan = (message, user) => conversation.plan({ roomId: 'r', event: { user: { id: user, nickname: '민수' }, message }, settings, now, isRegion: () => false });
  assert.equal(plan('라봇아 뭐해', 'u1')?.trigger, 'call');
  assert.equal(plan('메이트야 안녕', 'u2')?.trigger, 'call');
  assert.equal(plan('안녕하세요', 'u3'), null, '인사에는 끼어들지 않음');
  assert.equal(plan('서울 날씨 어때?', 'u4'), null, '부르지 않은 질문에도 끼어들지 않음');
});

test('!봇상태: 대화 중인지, 아니면 왜 조용한지와 켜는 방법을 알려 줍니다', async () => {
  const { botStatusText } = await import('../chat-level.mjs');
  const ok = botStatusText({ ...quietLevel(), chatName: '메이트' });
  assert.match(ok, /봇 상태: 수다 조용히 · 대화 자유 대화 · 먼저 말 걸기 5분마다 · 조용 모드 OFF · 부르는 말: 메이트아 · 봇아$/);
  assert.match(botStatusText({ ...quietLevel(), quiet: true }, { dj: true }), /먼저 말 걸기 꺼짐 .*⚠ 조용 모드라 부를 때만 대답해요 \(끄기: !조용 off\)/);
  assert.match(botStatusText({ ...quietLevel(), chatMode: 'off' }), /⚠ 명령어에만 대답해요$/, '청취자에게는 켜는 법을 숨김');
  assert.match(botStatusText({ ...quietLevel(), chatMode: 'off' }, { dj: true }), /켜기: !봇수다 조용/);
  assert.match(botStatusText({ ...quietLevel(), botOff: true }), /봇이 꺼져 있어요/);
  for (const s of [{ ...quietLevel(), quiet: true, chatName: '가'.repeat(12) }]) assert.ok(botStatusText(s, { dj: true }).length <= 200);
  const store = new Store(); let time = Date.parse('2026-12-08T12:00:00Z'), seq = 0;
  const engine = new Engine(store, { now: () => time, int: a => a }); store.create('a', 'A');
  store.transaction('a', r => { r.settings.quiet = true; });
  const say = (message, user = 'fan') => { time += 21000; return engine.handle('a', { id: 'm' + (++seq), user: { id: user, nickname: user === 'a' ? 'DJ' : '하늘' }, message, isDj: user === 'a' }).text; };
  assert.match(say('!봇상태'), /조용 모드 ON/, '조용 모드에서도 상태는 알려 줌');
  assert.match(say('!봇상태', 'a'), /끄기: !조용 off/);
});

test('기본 조용 단계 그대로인 방은 한 번만 활발로 올리고, 끄기·보통·직접 설정·조용 모드는 그대로 둡니다', () => {
  const calm = chattyMigration(quietLevel()); delete calm.chatChattyApplied;
  const up = chattyMigration(calm);
  assert.deepEqual([up.chatMode, up.chatTalk, up.chatOpenerMinutes, up.chatChattyApplied], ['all', 'lively', 1, true]);
  for (const level of ['끄기', '보통']) { const s = applyLevel(structuredClone(defaults()), level); delete s.chatChattyApplied; assert.equal(currentLevel(chattyMigration(s)), level, level); }
  const custom = { ...quietLevel(), chatOpenerMinutes: 7 }; delete custom.chatChattyApplied;
  assert.equal(chattyMigration(custom).chatOpenerMinutes, 7, 'DJ가 정한 간격');
  const quietMode = { ...quietLevel(), quiet: true }; delete quietMode.chatChattyApplied;
  assert.equal(chattyMigration(quietMode).quiet, true, '조용 모드 스위치는 그대로');
  const done = { ...quietLevel(), chatChattyApplied: true };
  assert.equal(currentLevel(chattyMigration(done)), '조용', '한 번만 — 그 뒤 DJ가 조용으로 바꾸면 유지');
  const store = new Store(); store.create('old', '옛 방송');
  store.db.prepare('UPDATE rooms SET data=? WHERE id=?').run(JSON.stringify((() => { const r = store.load('old'); applyLevel(r.settings, '조용'); delete r.settings.chatChattyApplied; return r; })()), 'old');
  assert.equal(currentLevel(store.load('old').settings), '활발', '저장된 방도 불러올 때 활발로');
});

test('봇수다 최고: 활발보다 더 자주·길게 — 단계표·별칭·한도·설정 검증', async () => {
  const { TALK } = await import('../converse.mjs');
  const { TALK_STYLE } = await import('../ai-chat.mjs');
  const s = applyLevel(structuredClone(defaults()), '최고');
  assert.deepEqual([s.chatMode, s.chatTalk, s.chatOpenerEnabled, s.chatOpenerMinutes], ['all', 'hyper', true, 1]);
  assert.equal(currentLevel(s), '최고');
  assert.equal(currentLevel(applyLevel(s, '활발')), '활발', '활발과 구분됨');
  for (const a of ['최고', 'max', '풀가동', '완전활발', '폭주']) assert.equal(parseLevel(a), '최고');
  assert.throws(() => parseLevel('외계어'), /활발 \/ 최고/);
  assert.equal(validateSettings({ ...defaults(), chatTalk: 'hyper' }).chatTalk, 'hyper');
  assert.throws(() => validateSettings({ ...defaults(), chatTalk: 'mega' }), /수다 정도/);
  // 활발보다 모든 한도가 같거나 더 큼
  assert.ok(TALK.hyper.gap < TALK.lively.gap && TALK.hyper.fastGap < TALK.lively.fastGap);
  assert.ok(TALK.hyper.perUser > TALK.lively.perUser && TALK.hyper.perRoom > TALK.lively.perRoom && TALK.hyper.sessionMs > TALK.lively.sessionMs);
  assert.ok(TALK_STYLE.hyper.chars > TALK_STYLE.lively.chars && TALK_STYLE.hyper.fit <= 200);
});

test('!봇수다 최고: DJ 채팅으로 바꾸고 상태에 보이며, 청취자는 못 바꾼다', () => {
  const store = new Store(); let time = Date.parse('2026-12-09T03:00:00Z'), seq = 0;
  const engine = new Engine(store, { now: () => time, int: (a) => a });
  store.create('a', 'A');
  const say = (m, user = 'dj') => { time += 21000; return engine.handle('a', { id: 'm' + (++seq), user: { id: user, nickname: 'x' }, message: m, isDj: user === 'dj' }).text || ''; };
  assert.match(say('!봇수다 최고'), /최고/);
  assert.equal(store.load('a').settings.chatTalk, 'hyper');
  assert.match(say('!봇수다'), /봇 수다: 최고/);
  assert.doesNotMatch(say('!봇수다 활발', 'u1'), /활발로/);
  assert.equal(store.load('a').settings.chatTalk, 'hyper');
});
