// public/diagnostics-ui.mjs — 설정 화면 '방송 운영 준비 점검' 카드 HTML
// data 가 없으면 '운영 상태 확인' 버튼만, 있으면 점검 항목 목록을 그립니다. 버튼(data-action=diagnostics-refresh)은 app.js 가 /api/diagnostics 로 호출해 결과를 넘깁니다.
// 점검은 읽기 전용이며 설정을 바꾸지 않습니다. 연결: app.js, 서버 diagnostics.mjs
export function diagnosticsHTML(data,esc){
 const button='<button type="button" class="secondary" data-action="diagnostics-refresh">운영 상태 확인</button>';
 if(!data)return `<p class="small">계정 연결·방송 상태·조용 모드·보상 정책·백업을 한 번에 점검하세요. 설정은 변경하지 않습니다.</p>${button}`;
 return `<p class="small">마지막 확인: ${esc(new Date(data.checkedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}))} · 아래는 확인 시점의 상태입니다.</p><div class="diagnostic-list">${data.checks.map(check=>`<div class="diagnostic-item ${esc(check.status)}"><span class="pill ${check.status==='warn'?'diagnostic-warning':''}">${check.status==='pass'?'확인':check.status==='warn'?'확인 필요':'안내'}</span><div><strong>${esc(check.title)}</strong><p class="small">${esc(check.detail)}</p></div></div>`).join('')}</div>${button}`;
}
