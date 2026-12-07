// Pack entries into one <=200-code-point reply; the user explicitly requests each page.
export function chatPage(label, entries, arg, command, empty, {showTitle=false}={}) {
  if (!entries.length) return empty;
  if (arg && !/^[1-9]\d{0,5}$/.test(arg)) return `사용법: !${command} 페이지번호`;
  // 문자열 길이를 UTF-16 코드 단위 대신 Unicode 코드 포인트로 계산해 일부 이모지가 반쪽 단위로 잘리는 것을 피한다. 본문 길이는 제목과 다음 안내의 여유를 남긴다.
  const cut = (s, n) => [...String(s)].slice(0, n).join('');
  const pages = []; let lines = [];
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
