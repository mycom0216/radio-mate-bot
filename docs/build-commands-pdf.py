"""명령어 안내 PDF를 만듭니다: docs/NEW-FEATURES.md(새 기능·새 명령어) + docs/COMMANDS.md(전체 명령어).

사용법:  node docs/build-commands.mjs  (COMMANDS.md 최신화)
         python docs/build-commands-pdf.py
결과:    docs/RadioMate-commands.pdf 와 public/commands.pdf (봇 사이트의 /commands.pdf)
"""
import pathlib, importlib.util
import markdown

ROOT = pathlib.Path(__file__).resolve().parent.parent
NEW = ROOT / 'docs' / 'NEW-FEATURES.md'
COMMANDS = ROOT / 'docs' / 'COMMANDS.md'
OUT = ROOT / 'docs' / 'RadioMate-commands.pdf'
PUBLIC = ROOT / 'public' / 'commands.pdf'

# 가이드 PDF와 같은 디자인·브라우저 찾기를 씁니다.
spec = importlib.util.spec_from_file_location('guide_pdf', ROOT / 'docs' / 'build-guide-pdf.py')
guide = importlib.util.module_from_spec(spec); spec.loader.exec_module(guide)

def main():
    body = markdown.markdown(NEW.read_text(encoding='utf-8'), extensions=['tables', 'fenced_code'])
    body += '<div class="appendix">' + markdown.markdown(COMMANDS.read_text(encoding='utf-8'), extensions=['tables']) + '</div>'
    html = f'<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>라디오메이트 봇 명령어 안내</title><style>{guide.CSS}</style></head><body>{body}</body></html>'
    guide.print_pdf(html, OUT, PUBLIC)

if __name__ == '__main__':
    main()
