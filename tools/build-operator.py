"""Build-time Android runtime preparation. Python 3.14+, Git and Node 24+.

Only pinned Android binaries and tracked bot modules reach the APK. No on-device code
download, shell, package manager, or externally installed terminal is needed.
"""
import argparse
import hashlib
import importlib
import io
import json
from pathlib import Path, PurePosixPath
import shutil
import subprocess
import tarfile
import tempfile
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[1]
MODULE = ROOT / "android" / "operator"
GENERATED = MODULE / "generated"
REPOSITORY = "https://packages.termux.dev/apt/termux-main/"
ABI = {"aarch64": "arm64-v8a", "x86_64": "x86_64"}
# 원문을 담은 세 패키지는 검증된 .deb에서 추출한다. 다른 패키지의 특수 항목은
# 외부 심볼릭 링크 또는 HTTP 오류이므로 버전이 일치하는 원문을 APK 소스에 보관한다.
PACKAGE_NOTICES = {"nodejs-lts": "24.24.0-1", "c-ares": "1.34.9", "zlib": "1.4"}
UPSTREAM_NOTICES = {"libc++": "30", "libicu": "79.1", "libsqlite": "3.55.0", "openssl": "1:4.1.1"}
NOTICE_FILES = {
    "libcxx": "LLVM Exceptions", "libcxxabi": "LLVM Exceptions",
    "libunwind": "LLVM Exceptions", "compiler-rt": "LLVM Exceptions",
    "libicu": "UNICODE LICENSE V3", "libsqlite": "SQLite Is Public Domain",
    "openssl": "Apache License", "SOURCES": "packages.json",
}
# Android 패키지 관리자는 lib*.so만 설치한다. 라이브러리 본문과 SONAME은 변경하지 않는다.
NATIVE = {
    "bin/node": "libnode_runner.so",
    "lib/libc++_shared.so": "libc++_shared.so",
    "lib/libcares.so": "libcares.so",
    "lib/libsqlite3.so.3.55.0": "libsqlite3.so",
    "lib/libcrypto.so.4": "librm_crypto.so",
    "lib/libssl.so.4": "librm_ssl.so",
    "lib/libicudata.so.79.1": "librm_icudata.so",
    "lib/libicui18n.so.79.1": "librm_icui18n.so",
    "lib/libicuuc.so.79.1": "librm_icuuc.so",
    "lib/libz.so.1.4": "librm_z.so",
}


def payload(data: bytes) -> bytes:
    """Debian ar 컨테이너에서 data.tar.* 한 항목만 열고 디스크로 전체 압축을 풀지 않는다."""
    if not data.startswith(b"!<arch>\n"):
        raise ValueError("잘못된 패키지")
    pos = 8
    while pos + 60 <= len(data):
        block = data[pos:pos + 60]
        size = int(block[48:58])
        if size < 0 or pos + 60 + size > len(data):
            raise ValueError("잘못된 항목 크기")
        if block.startswith(b"data.tar."):
            return data[pos + 60:pos + 60 + size]
        pos += 60 + size + (size % 2)
    raise ValueError("실행 파일 묶음 없음")


def native(cache: Path, assets: Path) -> None:
    lock = json.loads((MODULE / "runtime-lock.json").read_text(encoding="utf-8"))
    # 라이브러리 버전을 바꿀 때 고지와 출처도 함께 갱신한다. 오래된 고지로는 빌드하지 않는다.
    for arch in ABI:
        if {pkg: meta["Version"] for pkg, meta in lock[arch].items()} != (PACKAGE_NOTICES | UPSTREAM_NOTICES):
            raise ValueError(f"런타임 버전과 라이선스 출처를 함께 확인하세요: {arch}")
    originals = MODULE / "src/main/assets/notices"
    for name, marker in NOTICE_FILES.items():
        notice = originals / (name + ".txt")
        if marker not in notice.read_text(encoding="utf-8"):
            raise ValueError(f"공식 라이선스 원문 확인 필요: {notice}")
    notices = assets / "notices"
    notices.mkdir(parents=True, exist_ok=True)
    # 이전 빌드가 보관한 ICU 오류 본문이 공식 라이선스를 가리지 않도록 한다.
    stale = notices / "libicu.txt"
    if stale.is_file() and stale.read_bytes().strip() == b"404: Not Found":
        stale.unlink()
    shutil.copyfile(MODULE / "runtime-lock.json", notices / "packages.json")
    documents = {}
    for arch, abi in ABI.items():
        jni = GENERATED / "jniLibs" / abi
        jni.mkdir(parents=True, exist_ok=True)
        found = set()
        copyrights = set()
        for pkg, info in lock[arch].items():
            package = cache / arch / (pkg + ".deb")
            if not package.exists():
                package.parent.mkdir(parents=True, exist_ok=True)
                with urllib.request.urlopen(REPOSITORY + info["Filename"], timeout=120) as response:
                    data = response.read()
            else:
                data = package.read_bytes()
            if hashlib.sha256(data).hexdigest() != info["SHA256"]:
                raise ValueError(f"패키지 해시 불일치 {package}")
            if not package.exists():
                package.write_bytes(data)
            with tarfile.open(fileobj=io.BytesIO(payload(data))) as archive:
                for entry in archive:
                    if not entry.isfile():
                        continue
                    name = str(PurePosixPath(entry.name)).removeprefix("data/data/com.termux/files/usr/")
                    if name in NATIVE:
                        body = archive.extractfile(entry).read()
                        if body[:4] != b"\x7fELF" or int.from_bytes(body[18:20], "little") != (
                                183 if arch == "aarch64" else 62):
                            raise ValueError(f"ABI 불일치 {entry.name}")
                        (jni / NATIVE[name]).write_bytes(body)
                        found.add(name)
                    elif pkg in PACKAGE_NOTICES and name == f"share/doc/{pkg}/copyright":
                        body = archive.extractfile(entry).read()
                        if (len(body) < 100 or b"copyright" not in body.lower() or
                                documents.setdefault(pkg, body) != body):
                            raise ValueError(f"라이선스 누락 또는 ABI별 고지 불일치: {pkg}")
                        copyrights.add(pkg)
        if copyrights != set(PACKAGE_NOTICES):
            raise ValueError(f"{arch} 고지 누락: {set(PACKAGE_NOTICES)-copyrights}")
        if found != set(NATIVE) or set(p.name for p in jni.iterdir()) != set(NATIVE.values()):
            raise ValueError(f"런타임 파일 불일치 {abi} {set(NATIVE)-found}")
    for name, body in documents.items():
        (notices / (name + ".txt")).write_bytes(body)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--cache", type=Path, default=MODULE / "build/runtime-cache")
    parser.add_argument("--staged", action="store_true", help="커밋 전 Git 스테이징 영역 검증")
    args = parser.parse_args()
    assets = GENERATED / "assets"
    assets.mkdir(parents=True, exist_ok=True)
    kit = importlib.import_module("build-device-kit")
    revision = (kit.git("write-tree") if args.staged else kit.git("rev-parse", "HEAD")).decode().strip()
    code = kit.collect(revision, entries=("tools/android-runner.mjs",), extras={})
    code.pop("VERSION.txt")
    with zipfile.ZipFile(assets / "engine.zip", "w") as output:
        for name, content in sorted(code.items()):
            output.writestr(zipfile.ZipInfo(name), content, compress_type=zipfile.ZIP_DEFLATED)
    native(args.cache, assets)
    # 테스트 전용 APK의 assets에만 가짜 자료를 넣는다. 실제 이전 자료는 입력받지 않는다.
    test = GENERATED / "testAssets"
    test.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as folder:
        fake = Path(folder, "fake.rmphone")
        subprocess.run(["node", "tools/android-fixture.mjs", str(fake)], cwd=ROOT, check=True)
        shutil.copyfile(fake, test / fake.name)
    print(f"{revision} / {len(code)} JS and data files / {', '.join(ABI.values())}")


if __name__ == "__main__":
    main()
