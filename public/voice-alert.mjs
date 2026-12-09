// 후원 낭독 전용 창: 대시보드와 따로 열어 두면, 대시보드를 닫아도 10스푼 이상 후원 알림음과 채팅 낭독이 나옵니다.
import {DonationVoicePlayer} from './donation-voice.mjs';
import {requestJSON} from './request-json.mjs';

const $ = id => document.getElementById(id);
// 낭독이 꺼져 있을 때 다시 켜 보는 간격(20초).
const RETRY_MS = 20000;
// session: 로그인 정보, manualOff: 사용자가 직접 끈 상태(자동 재시도를 막음).
let session = null, manualOff = false;

// 상태 문구와 버튼 글자를 갱신합니다.
const show = (text, on) => {
  $('voice-alert-state').textContent = text;
  $('voice-alert-state').classList.toggle('good', !!on);
  $('voice-alert-toggle').textContent = on || player.enabled ? '끄기' : '켜기';
};

// 후원 낭독 재생기. 서버의 /api/donation-voice 를 조회합니다.
const player = new DonationVoicePlayer({
  read(after, room) {
    const query = new URLSearchParams({room});
    if (after) query.set('after', after);
    return requestJSON('/api/donation-voice?' + query);
  },
  onStop: () => show(manualOff ? '꺼져 있어요. [켜기]를 누르면 다시 켜져요.' : '연결이 끊겼어요. 잠시 뒤 자동으로 다시 켜요.', false),
  onError: message => show(message, false),
  onUnlock: () => show('켜져 있어요 · 후원 알림음과 채팅 낭독을 기다리는 중', true),
});

// 로그인돼 있고 DJ 가 끄지 않았다면 낭독을 켭니다. 실패하면 20초 뒤 다시 시도합니다.
async function ensureStarted() {
  if (manualOff || player.enabled) return;
  try {
    session = await requestJSON('/api/session');
    if (!session.loggedIn || !session.room) { show('로그인이 필요해요. 대시보드에서 로그인한 뒤 이 창을 새로고침해 주세요.', false); return; }
    await player.start(session.room, {auto: true});
    if (!player.enabled) return;
    show(player.locked ? '화면을 한 번 누르면 소리가 켜져요.' : '켜져 있어요 · 후원 알림음과 채팅 낭독을 기다리는 중', !player.locked);
  } catch (error) {
    show(error.message || '시작하지 못했어요. 잠시 뒤 다시 시도해요.', false);
  }
}

$('voice-alert-toggle').onclick = async () => {
  if (player.enabled && !player.locked) { manualOff = true; player.stop(); return; }
  manualOff = false;
  if (player.locked) player.stop();
  try {
    session ??= await requestJSON('/api/session');
    await player.start(session.room);
    show('켜져 있어요 · 후원 알림음과 채팅 낭독을 기다리는 중', true);
  } catch (error) { show(error.message || '켜지 못했어요.', false); }
};

addEventListener('pagehide', () => player.stop());
void ensureStarted();
setInterval(() => void ensureStarted(), RETRY_MS);
