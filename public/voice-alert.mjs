// 이 파일은 voice-alert.html 에서 직접 불러오는 진입점 스크립트입니다(대시보드와 별개 창). 브라우저 전용(document/addEventListener 사용).
// 흐름: 페이지 로드 -> ensureStarted(세션 확인 -> player.start) -> 20초마다 재시도. 사용자가 [끄기]를 눌렀으면(manualOff) 자동 재시도하지 않습니다.
// API: GET /api/session (로그인/방 정보), GET /api/donation-voice?room=..&after=.. (새 후원·채팅 이벤트, 호출은 DonationVoicePlayer 가 2초마다).
// 후원 낭독 전용 창: 대시보드와 따로 열어 두면, 대시보드를 닫아도 10스푼 이상 후원 알림음과 채팅 낭독이 나옵니다.
import {DonationVoicePlayer} from './donation-voice.mjs';
import {requestJSON} from './request-json.mjs';

// id 로 요소를 찾는 짧은 도우미.
const $ = id => document.getElementById(id);
// 낭독이 꺼져 있을 때 다시 켜 보는 간격(20초).
const RETRY_MS = 20000;
// session: 로그인 정보, manualOff: 사용자가 직접 끈 상태(자동 재시도를 막음).
let session = null, manualOff = false;

// 상태 문구와 버튼 글자를 갱신합니다.
const show = (text, on) => {
  $('voice-alert-state').textContent = text;
  // classList.toggle(이름, true/false): 두 번째 값이 true 면 'good' 클래스를 붙이고 false 면 뗍니다(켜져 있을 때 초록 표시 등 CSS 용).
  $('voice-alert-state').classList.toggle('good', !!on);
  // 버튼 글자: 켜진 상태면 '끄기', 아니면 '켜기'. (player 는 아래에서 만들어지지만, show 는 그 이후에만 호출되므로 문제없습니다.)
  $('voice-alert-toggle').textContent = on || player.enabled ? '끄기' : '켜기';
};

// 후원 낭독 재생기. 서버의 /api/donation-voice 를 조회합니다.
const player = new DonationVoicePlayer({
  // 서버 조회 콜백. URLSearchParams 는 ?room=..&after=.. 형태의 쿼리 문자열을 만들어 주며 특수문자를 알아서 인코딩합니다.
  // after(이전 위치)가 있을 때만 붙이므로, 처음 호출(after 없음)은 "현재 위치만 알려 달라"는 요청이 됩니다. requestJSON 은 fetch 후 JSON 을 돌려주는 공용 함수입니다.
  read(after, room) {
    const query = new URLSearchParams({room});
    if (after) query.set('after', after);
    return requestJSON('/api/donation-voice?' + query);
  },
  // 재생기가 멈췄을 때: 사용자가 직접 껐는지(manualOff)에 따라 안내 문구를 다르게 보여 줍니다(직접 껐으면 자동 재시도 없음, 아니면 20초 뒤 자동 재시작).
  onStop: () => show(manualOff ? '꺼져 있어요. [켜기]를 누르면 다시 켜져요.' : '연결이 끊겼어요. 잠시 뒤 자동으로 다시 켜요.', false),
  onError: message => show(message, false),
  onUnlock: () => show('켜져 있어요 · 후원 알림음과 채팅 낭독을 기다리는 중', true),
});

// 로그인돼 있고 DJ 가 끄지 않았다면 낭독을 켭니다. 실패하면 20초 뒤 다시 시도합니다.
async function ensureStarted() {
  if (manualOff || player.enabled) return;
  try {
    // 현재 로그인 세션(로그인 여부, 방)을 서버에 확인합니다. 로그인 전이면 안내만 하고 끝내며, 20초 뒤 재시도에서 다시 확인합니다.
    session = await requestJSON('/api/session');
    if (!session.loggedIn || !session.room) { show('로그인이 필요해요. 대시보드에서 로그인한 뒤 이 창을 새로고침해 주세요.', false); return; }
    // auto: true -> 사용자가 클릭하기 전이어도 일단 켜 두고, 브라우저가 소리를 막으면 잠금(locked) 상태로 첫 클릭을 기다립니다.
    await player.start(session.room, {auto: true});
    // start 도중 다른 곳에서 stop() 됐다면 문구를 덮어쓰지 않습니다.
    if (!player.enabled) return;
    show(player.locked ? '화면을 한 번 누르면 소리가 켜져요.' : '켜져 있어요 · 후원 알림음과 채팅 낭독을 기다리는 중', !player.locked);
  } catch (error) {
    show(error.message || '시작하지 못했어요. 잠시 뒤 다시 시도해요.', false);
  }
}

// 켜기/끄기 버튼. 켜져 있고 잠금이 풀린 상태면 '끄기'(manualOff=true 로 자동 재시도 중지).
// 그 외에는 '켜기': 소리 잠금 대기 중이면 먼저 멈췄다가 다시 시작합니다. 이 클릭 자체가 사용자 동작이라 브라우저 소리 잠금을 통과합니다(auto 옵션 없이 start).
$('voice-alert-toggle').onclick = async () => {
  if (player.enabled && !player.locked) { manualOff = true; player.stop(); return; }
  manualOff = false;
  if (player.locked) player.stop();
  try {
    // `??=` : session 이 null/undefined 일 때만 오른쪽 값을 대입합니다(이미 로그인 정보를 받았다면 다시 요청하지 않음).
    session ??= await requestJSON('/api/session');
    await player.start(session.room);
    show('켜져 있어요 · 후원 알림음과 채팅 낭독을 기다리는 중', true);
  } catch (error) { show(error.message || '켜지 못했어요.', false); }
};

// 창을 닫거나 이동할 때 오디오/타이머를 정리합니다.
addEventListener('pagehide', () => player.stop());
// 로드 직후 한 번 시도하고, 이후 RETRY_MS 마다 재시도합니다(로그인 전에 열어 두었거나 연결이 끊긴 경우 자동 복구).
void ensureStarted();
// setInterval 은 RETRY_MS(20000ms)마다 반복 실행합니다. ensureStarted 는 이미 켜져 있거나 사용자가 껐으면 곧바로 return 하므로 반복 호출해도 안전합니다.
setInterval(() => void ensureStarted(), RETRY_MS);
