"""docs/BOT-GUIDE.md 를 PDF로 만듭니다. (python -m pip install markdown 필요, Edge 또는 Chrome 사용)

사용법:  python docs/build-guide-pdf.py
명령어 부록: docs/COMMANDS.md 를 뒤에 붙입니다. (먼저 node docs/build-commands.mjs 로 최신화)
결과:    docs/RadioMate-bot-guide.pdf 와 public/guide.pdf (봇 사이트의 /guide.pdf)
"""
import os, shutil, subprocess, tempfile, pathlib
import markdown

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / 'docs' / 'BOT-GUIDE.md'
COMMANDS = ROOT / 'docs' / 'COMMANDS.md'
OUT = ROOT / 'docs' / 'RadioMate-bot-guide.pdf'
PUBLIC = ROOT / 'public' / 'guide.pdf'

CSS = """
@page { size: A4; margin: 16mm 14mm; }
body { font-family: 'Malgun Gothic', 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif; color: #2d2433; font-size: 10.5pt; line-height: 1.6; }
h1 { color: #8a3f6b; font-size: 22pt; margin: 0 0 6px; border-bottom: 3px solid #f2c4d8; padding-bottom: 8px; }
h2 { color: #8a3f6b; font-size: 15pt; margin: 22px 0 8px; break-after: avoid; }
h3 { color: #6b4a7d; font-size: 12pt; margin: 16px 0 6px; break-after: avoid; }
table { border-collapse: collapse; width: 100%; margin: 8px 0 12px; font-size: 9.5pt; }
tr { break-inside: avoid; }
th { background: #fbe7f0; color: #6b2f52; text-align: left; }
th, td { border: 1px solid #ecd3df; padding: 5px 8px; vertical-align: top; }
code { background: #f6eef3; color: #7a2e5c; padding: 1px 5px; border-radius: 4px; font-family: Consolas, monospace; font-size: 9.5pt; }
blockquote { margin: 10px 0; padding: 8px 12px; background: #fff6fa; border-left: 4px solid #e89bbd; color: #5b4a63; }
hr { border: none; border-top: 1px dashed #e6c7d6; margin: 18px 0; }
h2 + p, h2 + table { break-before: avoid; }
.appendix { break-before: page; }
td code { white-space: nowrap; }
"""

def browser():
    for path in [r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe', r'C:\Program Files\Microsoft\Edge\Application\msedge.exe',
                 r'C:\Program Files\Google\Chrome\Application\chrome.exe', shutil.which('chrome'), shutil.which('chromium'), shutil.which('google-chrome')]:
        if path and os.path.exists(path):
            return path
    raise SystemExit('Edge 또는 Chrome을 찾지 못했습니다.')

def main():
    body = markdown.markdown(SRC.read_text(encoding='utf-8'), extensions=['tables'])
    if COMMANDS.exists():
        body += '<div class="appendix">' + markdown.markdown(COMMANDS.read_text(encoding='utf-8'), extensions=['tables']) + '</div>'
    html = f'<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>라디오메이트 봇 사용 가이드</title><style>{CSS}</style></head><body>{body}</body></html>'
    with tempfile.TemporaryDirectory() as tmp:
        page = pathlib.Path(tmp) / 'guide.html'
        page.write_text(html, encoding='utf-8')
        subprocess.run([browser(), '--headless=new', '--disable-gpu', '--no-pdf-header-footer', f'--user-data-dir={tmp}/profile',
                        f'--print-to-pdf={OUT}', page.as_uri()], check=True, capture_output=True, timeout=120)
    shutil.copyfile(OUT, PUBLIC)
    print(f'{OUT} ({OUT.stat().st_size:,} bytes) -> {PUBLIC}')

if __name__ == '__main__':
    main()
