// public/broadcast-overlay-ui.mjs — 운영·백업 화면의 OBS 방송 오버레이 링크 카드
//
// 발급 시 서버가 한 번만 보여주는 비밀 링크를 입력칸에 둡니다. 페이지를 다시 열면 링크 원문은
// 서버에서도 복구할 수 없으므로 새 링크를 발급해야 합니다. 새 링크 발급은 이전 링크를 바꿉니다.
// 버튼 동작은 public/app.js 가 위임받아 로그인·CSRF 보호가 적용된 /api/broadcast-overlay 로 보냅니다.

// 테스트 공간에는 실제로 쓸 수 있는 공개 링크가 없다는 점을 화면에서도 안내합니다.
export function broadcastOverlayPanel(room){
  const disabled=room.id==='demo'?'disabled':'';
  const note=room.id==='demo'
    ?'실제 DJ 계정으로 스푼 연결을 마치면 발급할 수 있습니다.'
    :'OBS에서 브라우저 소스를 추가하고 발급된 주소를 넣으면 명령어·봇 활동·실제 처리 코드가 방송 화면에 표시됩니다.';
  return `<section class="card" style="margin-top:24px"><h2>방송 화면에 명령어와 코드 표시</h2><p class="small">${note} 청취자 이름·채팅 내용·후원 금액은 표시하지 않습니다. 최근 활동은 서버 메모리에 최대 24건만 두며 재시작하면 사라집니다.</p><div class="actions"><button class="primary" data-action="broadcast-overlay-issue" ${disabled}>OBS 링크 발급 · 재발급</button><button data-action="broadcast-overlay-revoke" ${disabled}>기존 링크 끊기</button><button id="broadcast-overlay-copy" data-action="broadcast-overlay-copy" hidden>링크 복사</button></div><input id="broadcast-overlay-url" type="url" readonly aria-label="OBS 방송 오버레이 주소" placeholder="발급한 링크가 여기에 표시됩니다" style="width:100%;margin-top:12px" hidden><p id="broadcast-overlay-status" class="small" role="status">새 링크를 발급하면 이전 링크는 즉시 사용할 수 없습니다. 링크를 잃어버린 경우 다시 발급하세요.</p><details><summary>OBS에 연결하는 방법</summary><ol class="list"><li>「OBS 링크 발급 · 재발급」을 누르고 주소를 복사합니다.</li><li>OBS에서 「소스」의 ＋ → 「브라우저」를 고릅니다.</li><li>주소를 붙여 넣고 너비 1120, 높이 600 정도로 설정한 뒤 확인합니다.</li><li>오버레이가 서버에 연결되면 방송 중 상태와 최근 봇 활동을 2초마다 갱신합니다.</li></ol><p class="small">브라우저 소스의 배경은 투명합니다. 방송을 중단하려면 링크를 끊으세요. 화면에 나온 링크를 다시 발급하면 기존 OBS 소스는 더 이상 정보를 받지 않습니다.</p></details></section>`;
}
