"""Git HEAD에서 Android 운영자 APK용 PC 이전 도구만 묶는다. Python 3.10+ 및 Git 필요."""

from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import sys

# 기존 빌더의 Git 아카이브, 상대 import 추적과 ZIP 쓰기 방식을 공유한다.
# device.mjs는 import 대신 별도 프로세스로 실행되므로 진입점에 직접 추가한다.
ENTRIES = ("tools/phone-export.mjs", "tools/device.mjs", "zip-store.mjs")
EXTRAS = {
    "device/PC-Phone-Export.cmd": "PC-Phone-Export.cmd",
    "device/PHONE-README.md": "README-KO.txt",
}


def build(target: Path) -> None:
    source = Path(__file__).resolve().with_name("build-device-kit.py")
    spec = spec_from_file_location("device_kit", source)
    if spec is None or spec.loader is None:
        raise ImportError("기기 실행 도구 빌더를 읽을 수 없습니다.")
    kit = module_from_spec(spec)
    spec.loader.exec_module(kit)
    kit.build(target, entries=ENTRIES, extras=EXTRAS)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("python tools/build-phone-pc-kit.py RadioMate-Phone-PC.zip")
    build(Path(sys.argv[1]))
