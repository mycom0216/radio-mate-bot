"""커밋된 기기 단독 실행 코드와 설명서만 ZIP으로 전달한다. Python 3.10+ 및 Git 필요."""

from io import BytesIO
from pathlib import Path
import posixpath
import re
import subprocess
import sys
import tarfile
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
ENTRIES = ("tools/device.mjs",)
EXTRAS = {
    "device/README.md": "README-KO.txt",
    "device/PC-Export.cmd": "PC-Export.cmd",
    "device/run.sh": "run.sh",
}
CATALOGS = {"weather-districts.json", "weather-dongs.json", "travel-airports.json"}
# 이 프로젝트의 상대 경로 ES 모듈 import, export-from과 문자열을 사용한 import()만 따라간다.
# 외부 설정·DB나 PC 관리 스크립트 이름을 전체 디렉터리에서 수집하지 않는다.
RELATIVE = re.compile(rb"""(?:\bfrom|\bimport\s*\(?)[ \t]*['"](\.{1,2}/[^'"]+)['"]""")


def git(*args: str) -> bytes:
    return subprocess.check_output(["git", *args], cwd=ROOT)


def collect(revision: str, *, entries: tuple[str, ...] = ENTRIES,
            extras: dict[str, str] | None = None) -> dict[str, bytes]:
    extras = EXTRAS if extras is None else extras
    source = git("archive", revision, "--", "*.mjs", *sorted(CATALOGS), *extras)
    files = {}
    with tarfile.open(fileobj=BytesIO(source), mode="r:") as archive:
        for item in archive:
            if item.isfile():
                files[item.name] = archive.extractfile(item).read()
    selected = {"VERSION.txt": (revision + "\n").encode()}
    pending = list(entries)
    while pending:
        name = pending.pop()
        if name in selected:
            continue
        if name not in CATALOGS and not re.fullmatch(r"(?:(?:tools|public)/)?[\w-]+\.mjs", name):
            raise ValueError(f"허용하지 않은 참조 {name}")
        if name.startswith(("push-", "live-", "server.mjs", "tools/managed-runtime")):
            raise ValueError(f"기기 단독 실행에서 제외하는 파일 {name}")
        selected[name] = files[name]
        if name.endswith(".mjs"):
            for ref in RELATIVE.findall(files[name]):
                pending.append(posixpath.normpath(posixpath.join(posixpath.dirname(name), ref.decode())))
    for original, name in extras.items():
        content = files[original].replace(b"\r\n", b"\n")
        selected[name] = content if name.endswith(".sh") else content.replace(b"\n", b"\r\n")
    return selected


def build(target: Path, *, entries: tuple[str, ...] = ENTRIES,
          extras: dict[str, str] | None = None) -> None:
    revision = git("rev-parse", "HEAD").decode().strip()
    selected = collect(revision, entries=entries, extras=extras)
    target.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(target, "x") as output:
        for name, content in sorted(selected.items()):
            item = ZipInfo(name)
            item.create_system = 3
            item.external_attr = (0o100700 if name == "run.sh" else 0o100600) << 16
            output.writestr(item, content, compress_type=ZIP_DEFLATED)
    print(f"{revision} / {len(selected)} files / {target}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("python tools/build-device-kit.py RadioMate-Device.zip")
    build(Path(sys.argv[1]))
