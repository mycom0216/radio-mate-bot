// 명령어 "마구 입력" 버그 사냥: 알려진 모든 !명령어에 이상한 인자(빈 값·아주 긴 글·이모지·숫자 경계값·제어문자·따옴표 등)를
// DJ와 일반 청취자 둘 다로 보내 보고, 어떤 경우에도 ① 예외가 밖으로 새지 않고 ② 문자열 답(또는 무응답)이 돌아오는지 확인합니다.
// (예외가 새면 실제 방송에서 봇이 그 채팅 한 줄을 통째로 놓치기 때문에, 가장 값싼 안전망입니다.)
//
// 유지보수 팁:
//  - 새 명령을 추가해도 이 테스트는 core.mjs 의 KNOWN_COMMANDS 를 읽어 자동으로 포함합니다(따로 손볼 곳 없음).
//  - 실패하면 메시지에 "!명령 인자" 가 찍히므로 그 입력으로 core.mjs 의 해당 핸들러를 보세요.
//  - 일부러 결과를 검사하지 않는 이유: 명령마다 정상 답이 다르기 때문입니다. 여기서는 "죽지 않기"만 봅니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Engine, Store } from '../core.mjs';

/** core.mjs 소스에서 KNOWN_COMMANDS 선언과 .push(...) 로 더한 명령 이름을 모두 모읍니다. */
function knownCommands() {
  const src = readFileSync(new URL('../core.mjs', import.meta.url), 'utf8');
  const names = new Set();
  const decl = src.match(/const KNOWN_COMMANDS=\[([^\]]*)\]/u);
  const pushes = [...src.matchAll(/KNOWN_COMMANDS\.push\(([^)]*)\)/gu)].map(m => m[1]);
  for (const chunk of [decl?.[1] || '', ...pushes]) for (const m of chunk.matchAll(/'([^']+)'/gu)) names.add(m[1]);
  return [...names];
}

// 인자 후보: 비어 있음 / 매우 긴 글 / 이모지 / 숫자 경계 / 제어문자 / 따옴표·SQL 비슷한 글 / 흔한 하위 명령 / 여러 낱말
const ARGS = [
  '', '가'.repeat(400), '😀🎉'.repeat(30), '0', '9'.repeat(25), 'a\u0000b\nc', "'; DROP TABLE rooms; --",
  '@없는사람', '확인', '시작', '1 2 3 4 5',
];

test('모든 알려진 명령에 이상한 인자를 보내도 예외 없이 문자열(또는 무응답)을 돌려준다', () => {
  const commands = knownCommands();
  assert.ok(commands.length > 150, '명령 목록을 읽지 못했어요: ' + commands.length);
  const NOW = Date.parse('2026-12-09T03:00:00Z');
  const crashes = [];
  let store, engine, time = NOW, seq = 0;
  // 방(Store) 만들기는 비싸서 명령 8개마다 새로 만듭니다(앞 명령의 상태 영향은 8개 안으로 제한).
  const freshRoom = () => {
    store?.db?.close?.();
    store = new Store(); time = NOW;
    engine = new Engine(store, { now: () => time, int: (a, b) => a + ((seq * 7) % (b - a + 1)) });
    store.create('a', 'A');
    // 청취자 둘이 먼저 말해 두면 최근 채팅자·프로필이 있는 상태에서 시험할 수 있습니다.
    for (const [id, nick] of [['u1', '하늘'], ['u2', '바다']]) { time += 21000; try { engine.handle('a', { id: 'w' + id, user: { id, nickname: nick }, message: '안녕하세요', isDj: false }); } catch (e) { crashes.push(`선행 채팅 실패: ${e.message}`); } }
  };
  for (const [index, cmd] of commands.entries()) {
    if (index % 8 === 0) freshRoom();
    for (const arg of ARGS) {
      for (const [user, isDj] of [['u1', false], ['dj', true]]) {
        time += 21000; seq++;
        const message = `!${cmd}${arg ? ' ' + arg : ''}`;
        try {
          const result = engine.handle('a', { id: 'm' + seq, user: { id: user, nickname: isDj ? 'DJ' : '하늘' }, message, isDj });
          const ok = result == null || typeof result === 'object' && (result.text == null || typeof result.text === 'string');
          if (!ok) crashes.push(`${isDj ? '[DJ] ' : ''}${message.slice(0, 40)} → 이상한 반환값 ${JSON.stringify(result).slice(0, 80)}`);
        } catch (error) {
          crashes.push(`${isDj ? '[DJ] ' : ''}${message.slice(0, 40).replace(/\n|\u0000/gu, ' ')} → ${error?.message?.slice(0, 80)}`);
        }
      }
    }
  }
  store?.db?.close?.();
  assert.deepEqual(crashes.slice(0, 15), [], `예외가 샌 입력 ${crashes.length}건 (앞 15건)`);
});
