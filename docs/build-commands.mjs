// 관리 화면 '명령어 안내'(public/app.js 의 commandGroups)를 docs/COMMANDS.md 로 만듭니다.
// 사용법: node docs/build-commands.mjs   (그다음 python docs/build-guide-pdf.py 로 PDF에 함께 넣습니다)
import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const ROOT=new URL('..',import.meta.url);

// app.js 안의 const commandGroups=[ ... ]; 부분만 잘라 데이터로 읽습니다.
export function readCommandGroups(source=readFileSync(new URL('public/app.js',ROOT),'utf8')){
  const start=source.indexOf('const commandGroups=[');
  if(start<0)throw Error('public/app.js 에서 commandGroups 를 찾지 못했습니다.');
  const end=source.indexOf('\n];',start);
  return Function(`"use strict";return ${source.slice(start+'const commandGroups='.length,end+2)};`)();
}

// 표 칸 안에서 | 와 HTML이 깨지지 않게 바꿉니다.
const cell=text=>String(text).replace(/&/gu,'&amp;').replace(/</gu,'&lt;').replace(/>/gu,'&gt;').replace(/\|/gu,'&#124;').replace(/\s*\n\s*/gu,' ');

export function commandsMarkdown(groups=readCommandGroups()){
  const total=groups.reduce((sum,[,items])=>sum+items.length,0);
  const parts=['# 부록. 전체 명령어',
    '',
    `관리 화면 **명령어 안내** 메뉴와 같은 목록입니다. (모두 ${total}개)`,
    '',
    '- 명령어는 방송 채팅에 `!`를 붙여 입력합니다. **DJ 전용** 표시가 있는 명령은 DJ만 쓸 수 있어요.',
    '- 게임 명령은 DJ가 해당 게임을 켜 두었을 때만 동작합니다.',
    ''];
  for(const [title,items] of groups){
    parts.push(`## ${title} (${items.length})`,'','| 명령어 | 설명 |','|---|---|');
    for(const [command,description] of items)parts.push(`| <code>${cell(command)}</code> | ${cell(description)} |`);
    parts.push('');
  }
  return parts.join('\n');
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const out=new URL('docs/COMMANDS.md',ROOT),text=commandsMarkdown();
  writeFileSync(out,text);
  console.log(`${fileURLToPath(out)} (${text.split('\n').filter(line=>line.startsWith('| <code>')).length}개 명령)`);
}
