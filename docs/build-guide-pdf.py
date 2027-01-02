"""docs/BOT-GUIDE.md 를 PDF로 만듭니다. (python -m pip install markdown 필요, Edge 또는 Chrome 사용)

사용법:  python docs/build-guide-pdf.py
명령어 부록: docs/COMMANDS.md 를 뒤에 붙입니다. (먼저 node docs/build-commands.mjs 로 최신화)
결과:    docs/RadioMate-bot-guide.pdf 와 public/guide.pdf (봇 사이트의 /guide.pdf)
"""
# [용어] 이 스크립트의 PDF 렌더링 방식: 마크다운(.md) 문서를 파이썬 markdown 라이브러리로 HTML 로 바꾼 뒤,
# 헤드리스 브라우저(화면 없이 실행하는 Edge/Chrome)의 --print-to-pdf 기능으로 그 HTML 을 인쇄하듯 PDF 로 저장합니다.
# (PDF 전용 라이브러리를 쓰지 않고 브라우저의 인쇄 엔진을 재사용하는 방법이며, 한글 글꼴·CSS 인쇄 규칙이 브라우저 기준으로 적용됩니다.)
import os, shutil, subprocess, tempfile, pathlib, time
import markdown

# 경로 상수. __file__ 은 이 파이썬 파일 위치이므로 .parent.parent 는 프로젝트 루트(docs/ 의 상위)입니다.
# SRC=본문 마크다운, COMMANDS=부록(명령어 목록), OUT=만들 PDF, PUBLIC=봇 사이트가 /guide.pdf 로 내려주는 복사본 위치.
ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / 'docs' / 'BOT-GUIDE.md'
COMMANDS = ROOT / 'docs' / 'COMMANDS.md'
OUT = ROOT / 'docs' / 'RadioMate-bot-guide.pdf'
PUBLIC = ROOT / 'public' / 'guide.pdf'

# 아래 CSS 문자열은 PDF 모양을 정하는 스타일 규칙입니다(문자열 안이라 줄마다 주석을 달 수 없어 여기에 요약).
# @page = 용지 A4, 여백 위아래 16mm·좌우 14mm / h2·h3 의 break-after:avoid = 제목만 쪽 끝에 홀로 남지 않게 / tr 의 break-inside:avoid = 표의 한 행이 쪽 사이에서 잘리지 않게 /
# 부록은 새 쪽에서 시작하며 긴 명령은 표 내부에서 줄바꿈합니다.
CSS = """
@page {
  size: A4; margin: 16mm 14mm;
  @bottom-left { content: "RADIO MATE"; color: #8a3f6b; font: 8pt Arial; letter-spacing: 0.1em; }
  @bottom-right { content: counter(page) " / " counter(pages); color: #654758; font: 9pt Arial; }
}
html { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
p, li { orphans: 2; widows: 2; overflow-wrap: anywhere; }
pre { white-space: pre-wrap; overflow-wrap: anywhere; }
a { color: #863667; text-decoration-color: #db9cbc; }

body { font-family: 'Malgun Gothic', 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif; color: #2d2433; font-size: 10.5pt; line-height: 1.6; }
h1 { color: #8a3f6b; font-size: 22pt; margin: 0 0 6px; border-bottom: 3px solid #f2c4d8; padding-bottom: 8px; }
h2 { color: #8a3f6b; font-size: 15pt; margin: 22px 0 8px; break-after: avoid; }
h3 { color: #6b4a7d; font-size: 12pt; margin: 16px 0 6px; break-after: avoid; }
table { border-collapse: collapse; width: 100%; margin: 8px 0 12px; font-size: 9.5pt; }
body > table:first-of-type :is(th, td):first-child { width: 24%; white-space: nowrap; }
body > table:first-of-type { word-break: keep-all; }
tr { break-inside: avoid; }
th { background: #fbe7f0; color: #6b2f52; text-align: left; }
th, td { border: 1px solid #ecd3df; padding: 5px 8px; vertical-align: top; }
code { background: #f6eef3; color: #7a2e5c; padding: 1px 5px; border-radius: 4px; font-family: Consolas, monospace; font-size: 9.5pt; }
blockquote { margin: 10px 0; padding: 8px 12px; background: #fff6fa; border-left: 4px solid #e89bbd; color: #5b4a63; }
hr { border: none; border-top: 1px dashed #e6c7d6; margin: 18px 0; }
h2 + p, h2 + table { break-before: avoid; }
.appendix { break-before: page; }
td code { white-space: normal; overflow-wrap: anywhere; word-break: keep-all; }
td:first-child code { display: inline-block; box-sizing: border-box; max-width: 100%; }
body > table:first-of-type td:first-child { white-space: normal; }
.appendix table { table-layout: fixed; }
.appendix :is(th, td):first-child { width: 31%; }
th, td { overflow-wrap: anywhere; }
"""

# 사용할 브라우저 실행 파일을 찾습니다. 후보 순서: Edge(32비트 위치, 64비트 위치) → Chrome → PATH 에서 찾은 chrome/chromium/google-chrome.
# which() 는 못 찾으면 None 이라 `if path and ...` 로 걸러냅니다. 하나도 없으면 안내 문구와 함께 종료합니다.
def browser():
    for path in [r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe', r'C:\Program Files\Microsoft\Edge\Application\msedge.exe',
                 r'C:\Program Files\Google\Chrome\Application\chrome.exe', shutil.which('chrome'), shutil.which('chromium'), shutil.which('google-chrome')]:
        if path and os.path.exists(path):
            return path
    raise SystemExit('Edge 또는 Chrome을 찾지 못했습니다.')

# 변환 본체: ① 마크다운을 HTML 로 변환('tables' 확장 = 표 문법 지원) ② 명령어 부록 파일이 있으면 <div class="appendix"> 로 감싸 뒤에 붙임
# ③ CSS 와 합쳐 완전한 HTML 문서 문자열 생성 ④ 임시 폴더에 guide.html 로 저장하고 헤드리스 브라우저로 PDF 인쇄(120초 제한, 실패하면 check=True 로 예외)
# ⑤ 결과 PDF 를 public/guide.pdf 로 복사하고 크기를 출력. 임시 폴더는 with 블록이 끝나면 자동 삭제됩니다.
def main():
    body = markdown.markdown(SRC.read_text(encoding='utf-8'), extensions=['tables'])
    if COMMANDS.exists():
        body += '<div class="appendix">' + markdown.markdown(COMMANDS.read_text(encoding='utf-8'), extensions=['tables']) + '</div>'
    html = f'<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>라디오메이트 봇 사용 가이드</title><style>{CSS}</style></head><body>{body}</body></html>'
    print_pdf(html, OUT, PUBLIC)

def print_pdf(html, output, public):
    # Windows에서 인쇄 직후 Edge가 임시 프로필을 잠깐 잡고 있어도 PDF 복사까지 진행합니다.
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        page = pathlib.Path(tmp) / 'guide.html'
        page.write_text(html, encoding='utf-8')
        # 브라우저 옵션: --headless=new(화면 없음), --disable-gpu(GPU 미사용), --no-pdf-header-footer(쪽 위아래의 날짜·주소 머리글/바닥글 제거),
        # --user-data-dir(임시 프로필 폴더: 사용자의 실제 브라우저 프로필을 건드리지 않음), --print-to-pdf=출력 경로, 마지막 인자는 HTML 파일의 file:// 주소.
        # 일부 Edge 버전은 별도 인쇄 프로세스가 끝나기 전에 반환합니다.
        # 이번 실행에서 새로 쓴 PDF가 완성된 경우에만 기존 안내서를 교체합니다.
        generated = pathlib.Path(tmp) / 'guide.pdf'
        subprocess.run([browser(), '--headless=new', '--disable-gpu', '--no-pdf-header-footer', f'--user-data-dir={tmp}/profile',
                        f'--print-to-pdf={generated}', page.as_uri()], check=True, capture_output=True, timeout=120)
        for _ in range(100):
            try:
                raw = generated.read_bytes()
                if raw.startswith(b'%PDF-') and raw.rstrip().endswith(b'%%EOF'):
                    output.write_bytes(raw)
                    break
            except (FileNotFoundError, PermissionError):
                pass
            time.sleep(0.2)
        else:
            raise RuntimeError('브라우저에서 새 안내서 PDF를 완성하지 못했습니다.')
    shutil.copyfile(output, public)
    print(f'{output} ({output.stat().st_size:,} bytes) -> {public}')

# 이 파일을 직접 실행했을 때만 main() 을 호출합니다(다른 파이썬 파일이 import 할 때는 실행되지 않음).
if __name__ == '__main__':
    main()
