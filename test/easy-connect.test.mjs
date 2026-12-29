// 봇 연결을 쉽게: 5단계 표시, 매니저 지정 안내, 추가 권한, 봇 자동 팔로우 결과 처리를 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { stepStates, managerTip } from '../public/connect-ui.mjs';
import { oauthScope, BASE_SCOPES, hasScope, followResult, followDone } from '../bot-follow.mjs';
import { connectionView } from '../connection-state.mjs';

test('연결 후 첫 명령어 응답을 확인하면 매니저 지정이 선택 단계로 표시됩니다', () => {
  const live={signedIn:true,phase:'connected'};
  assert.deepEqual(stepStates(live), { consent: 'done', live: 'done', connected: 'done', command:'current', manager: '' });
  assert.deepEqual(stepStates({...live,commandChecked:true}),{consent:'done',live:'done',connected:'done',command:'done',manager:'current'});
  assert.equal(stepStates({ signedIn: true, phase: 'connected', managerReady: true }).manager, 'done');
  assert.equal(stepStates({ signedIn: false }).manager, '');
  assert.equal(managerTip({ phase: 'waiting' }), '');
  assert.match(managerTip({ phase: 'connected' }), /고정 매니저로 지정.*팔로우하고 있어야/);
  assert.match(managerTip({ phase: 'connected', botFollowed: true }), /이미 DJ님을 팔로우/);
  assert.match(managerTip({ phase: 'connected', managerReady: true }), /모든 준비가 끝났어요/);
});

test('연결 상태에 매니저·팔로우 여부가 함께 나옵니다', () => {
  const view = connectionView({ live: true, presenceSeenAt: 1, botFollow: { status: 'followed' } }, {});
  assert.equal(view.managerReady, true); assert.equal(view.botFollowed, true);
  const plain = connectionView({ live: false }, { phase: 'waiting' });
  assert.equal(plain.managerReady, false); assert.equal(plain.botFollowed, false);
});

test('추가 권한은 허용된 것만 붙이고, 기본 권한은 그대로입니다', () => {
  assert.equal(oauthScope({}), BASE_SCOPES.join(' '));
  assert.equal(oauthScope({ SPOON_EXTRA_SCOPES: 'dj.follow, admin.all events.follow dj.follow' }), [...BASE_SCOPES, 'dj.follow', 'events.follow'].join(' '));
  assert.equal(hasScope({ scope: 'me.read dj.follow' }, 'dj.follow'), true);
  assert.equal(hasScope({ scope: 'me.read' }, 'dj.follow'), false);
  assert.equal(hasScope({}, 'dj.follow'), false);
});

test('봇 팔로우 응답: 성공·차단·권한 없음은 다시 시도하지 않고, 방송 아님·오류는 다음 연결 때 다시 시도합니다', () => {
  assert.equal(followResult(204), 'followed');
  assert.equal(followResult(403, '{"detailCode":"OAPI_MNGR_0211"}'), 'blocked');
  assert.equal(followResult(403, ''), 'no-permission');
  assert.equal(followResult(404), 'not-live');
  assert.equal(followResult(500), 'retry');
  assert.equal(followDone({ status: 'followed' }), true);
  assert.equal(followDone({ status: 'not-live' }), false);
  assert.equal(followDone(undefined), false);
});

test('봇 자동 팔로우 재동의 안내: 예전에 동의한 DJ에게만 보이고, 완료되면 사라집니다', () => {
  const view = connectionView({ live: true, botFollow: { status: 'needs-consent' } }, {});
  assert.equal(view.followNeedsConsent, true); assert.equal(view.botFollowed, false);
  assert.match(managerTip({ phase: 'connected', followNeedsConsent: true }), /한 번만 다시 동의/);
  // 매니저 지정까지 끝났으면 재동의 안내보다 완료 문구가 우선입니다.
  assert.match(managerTip({ phase: 'connected', followNeedsConsent: true, managerReady: true }), /모든 준비가 끝났어요/);
  // 기본 연결/팔로우 완료 상태에는 안내가 없습니다.
  assert.equal(connectionView({ live: true, botFollow: { status: 'followed' } }, {}).followNeedsConsent, false);
  assert.equal(connectionView({ live: true }, {}).followNeedsConsent, false);
  assert.equal(followDone({ status: 'needs-consent' }), false); // 재동의 뒤 다시 시도해야 하므로 종료 상태가 아님
});
