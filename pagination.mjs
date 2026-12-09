// ==============================================================================
// pagination.mjs : 채팅 응답 페이지 나누기 (!명령 페이지번호)
// ==============================================================================
// 목록형 응답(곡 목록 등)이 Spoon 채팅 한 줄 제한(200자)을 넘지 않도록 항목들을 여러 "쪽"으로 나눕니다.
// 사용자가 "!명령 2" 처럼 쪽을 직접 요청하고, 마지막 쪽이 아니면 "다음: !명령 N+1" 안내를 붙입니다.
// 호출 위치: core.mjs 의 목록 출력 명령들(chatPage).
// (영문 원문) 항목들을 200 코드포인트 이하 응답 하나로 담고, 각 쪽은 사용자가 직접 요청합니다.
// Pack entries into one <=200-code-point reply; the user explicitly requests each page.
// label: 제목, entries: 문자열 배열, arg: 사용자가 입력한 쪽 번호(문자열), command: 안내에 쓸 명령 이름, empty: 항목이 없을 때 문구,
// 옵션 showTitle: 한 쪽뿐일 때도 제목을 붙일지.
// 반환: 응답 문자열.
//   - 항목 없음 -> empty / 쪽 번호가 1~999999 형식이 아니면 사용법 안내 / 쪽이 1개뿐이고 번호 안 줬으면 본문만(showTitle 이면 제목+본문)
//   - 쪽 번호가 총 쪽 수를 넘으면 "1~N페이지를 입력하세요."
//   - 그 외 "제목 2/5\n본문\n다음: !명령 3"
export function chatPage(label, entries, arg, command, empty, {showTitle=false}={}) {
  if (!entries.length) return empty;
  if (arg && !/^[1-9]\d{0,5}$/.test(arg)) return `사용법: !${command} 페이지번호`;
  // (원문) 길이는 UTF-16 단위가 아니라 코드 포인트로 세어 이모지가 반쪽으로 잘리지 않게 합니다. 본문 한도는 제목/안내 문구 몫을 뺀 값.
  // 문자열 길이를 UTF-16 코드 단위 대신 Unicode 코드 포인트로 계산해 일부 이모지가 반쪽 단위로 잘리는 것을 피한다. 본문 길이는 제목과 다음 안내의 여유를 남긴다.
  const cut = (s, n) => [...String(s)].slice(0, n).join('');
  const pages = []; let lines = [];
  // 본문 한도: 최대 145자, 그리고 "제목 N/N + 빈 줄 + 다음 안내" 의 최악 길이를 200자에서 뺀 값 중 작은 쪽.
  // 항목 한 줄은 최대 130자(또는 한도)까지 자르고, 줄을 더했을 때 한도를 넘으면 새 쪽으로 넘어갑니다(한 쪽에 최소 1줄은 담음).
  const bodyLimit=Math.min(145,200-[...`${label} ${entries.length}/${entries.length}\n\n다음: !${command} ${entries.length}`].length);
  for (const entry of entries) {
    const line = cut(entry, Math.min(130,bodyLimit));
    if ([...lines.concat(line).join('\n')].length > bodyLimit && lines.length) { pages.push(lines.join('\n')); lines = []; }
    lines.push(line);
  }
  if (lines.length) pages.push(lines.join('\n'));
  if(pages.length===1&&!arg)return showTitle?`${label}\n${pages[0]}`:pages[0];
  const page = Number(arg || 1);
  if (page > pages.length) return `${label}: 1~${pages.length}페이지를 입력하세요.`;
  return `${label} ${page}/${pages.length}\n${pages[page-1]}${page < pages.length ? `\n다음: !${command} ${page+1}` : ''}`;
}
