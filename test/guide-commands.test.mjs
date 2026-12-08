// 가이드 PDF의 '전체 명령어' 부록(docs/COMMANDS.md)이 관리 화면 명령어 안내와 같은지 검사합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readCommandGroups,commandsMarkdown} from '../docs/build-commands.mjs';

test('docs/COMMANDS.md 는 public/app.js 명령어 안내와 같아야 합니다 (node docs/build-commands.mjs 로 다시 만드세요)',()=>{
  const groups=readCommandGroups();
  assert.ok(groups.length>=5&&groups.every(([title,items])=>typeof title==='string'&&items.length>0));
  assert.equal(readFileSync(new URL('../docs/COMMANDS.md',import.meta.url),'utf8'),commandsMarkdown(groups));
});

test('표 칸 안의 | 와 < > 는 깨지지 않게 바꿉니다',()=>{
  const md=commandsMarkdown([['예시',[['!투표 시작 짜장면 | 짬뽕','<b>굵게</b> & 보기']]]]);
  assert.match(md,/<code>!투표 시작 짜장면 &#124; 짬뽕<\/code> \| &lt;b&gt;굵게&lt;\/b&gt; &amp; 보기 \|/);
});
