"""Git HEAD에서 설치에 필요한 파일만 골라 Windows 설치 ZIP을 만든다 (Python 3.10+)."""

import hashlib
import io
import os
import tempfile
from pathlib import Path, PurePosixPath
import subprocess
import sys
import tarfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
REQUIRED = {
    ".dockerignore", "Dockerfile", "package.json", "weather-districts.json",
    "weather-dongs.json", "travel-airports.json", "deploy/Caddyfile",
    "deploy/compose.https.yaml", "deploy/oracle-free-setup.sh",
    "deploy/verify-cloud.mjs", "server.mjs", "server-lock.mjs",
    "public/dj-guide.mjs", "public/dj-guide.css", "public/midnight-signal.mp3",
    "public/evening-glow.mp3", "public/sunlit-walk.mp3", "public/bach-prelude.mp3", "public/auld-lang-syne.mp3",
    "public/rm-morning-coffee.mp3", "public/rm-breeze-guitar.mp3", "public/rm-dream-frequency.mp3",
    "public/rm-cafe-bossa.mp3", "public/rm-piano-moon.mp3", "public/rm-slow-evening.mp3",
    "public/rm-cloud-hop.mp3", "public/rm-city-light.mp3", "public/rm-late-jazz.mp3", "public/rm-quiet-horizon.mp3",
    *(f"public/rm-library-{number:03d}.mp3" for number in range(16, 201)),
    "registered-members.mjs", "security.mjs",
    "public/portal.mjs", "public/music-library.mjs",
    "public/invite.html", "public/guide.pdf", "public/commands.pdf",
    "extensions/listener-voice/manifest.json", "extensions/profile-bridge/manifest.json",
    "extensions/donation-capture/manifest.json",
}
WEB_SUFFIXES = {".js", ".mjs", ".css", ".html", ".png", ".svg", ".webp", ".webmanifest"}


def git(*args: str) -> bytes:
    """Git의 바이너리 출력을 사용해 Windows 체크아웃의 줄바꿈 및 로컬 비밀값을 배제한다."""
    return subprocess.check_output(["git", *args], cwd=ROOT)


def runtime_file(name: str) -> bool:
    path = PurePosixPath(name)
    if name in REQUIRED:
        return True
    if len(path.parts) == 1:
        return path.suffix == ".mjs" and not name.startswith(("live-", "push-"))
    if path.parts[0] == "public":
        return path.suffix in WEB_SUFFIXES
    if len(path.parts) == 3 and path.parts[0] == "extensions":
        return path.parts[1] in {"listener-voice", "profile-bridge", "donation-capture"} and (
            path.name in {"manifest.json", "README.md"} or path.suffix in WEB_SUFFIXES
        )
    return False


def windows_launcher(revision: str) -> bytes:
    """별도 패키지 다운로드 없이 Windows 기본 .NET Framework 컴파일러를 사용한다."""
    compiler = Path(os.environ["SystemRoot"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    with tempfile.TemporaryDirectory() as folder:
        source = Path(folder, "Install-RadioMate.cs")
        exe = source.with_suffix(".exe")
        source.write_bytes(git("show", f"{revision}:deploy/windows/{source.name}"))
        subprocess.run([str(compiler), "/nologo", "/codepage:65001", "/platform:x64",
                        "/optimize+", f"/out:{exe}", str(source)], check=True)
        return exe.read_bytes()


def build(target: Path) -> None:
    revision = git("rev-parse", "HEAD").decode().strip()
    tracked = git("ls-tree", "-r", "--name-only", "-z", revision).decode().split("\0")
    paths = sorted(name for name in tracked if name and runtime_file(name))
    if missing := REQUIRED.difference(paths):
        raise ValueError(f"필수 파일 누락 {sorted(missing)}")
    payload = git("archive", "--format=tar.gz", revision, "--", *paths)
    # 실제 보관 파일도 다시 검사한다. 심볼릭 링크나 .gitattributes로 제외된 항목을 허용하지 않는다.
    with tarfile.open(fileobj=io.BytesIO(payload), mode="r:gz") as archive:
        if any(not (p.isfile() or p.isdir()) for p in archive):
            raise ValueError("일반 파일과 폴더만 설치할 수 있습니다.")
        if sorted(p.name for p in archive if p.isfile()) != paths:
            raise ValueError("설치 대상과 실제 파일이 다릅니다.")
    if target.name.endswith(".tar.gz"):
        # Linux CI는 같은 소스 묶음으로 컨테이너를 검증한다.
        with target.open("xb") as dest:
            dest.write(payload)
        return
    if target.suffix != ".zip":
        raise ValueError("ZIP 또는 tar.gz 파일명을 지정하세요.")
    digest = hashlib.sha256(payload).hexdigest()
    files = {
        "radiomate.tar.gz": payload,
        "Install-RadioMate.exe": windows_launcher(revision),
        "SHA256.txt": (digest + "\r\n").encode(),
        "VERSION.txt": (revision + "\r\n").encode(),
    }
    guide = git("show", f"{revision}:deploy/windows/README-KO.txt").decode("utf-8-sig")
    files["README-KO.txt"] = guide.replace("\r\n", "\n").replace("\n", "\r\n").encode("utf-8-sig")
    target.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(target, "x") as output:
        for name, body in files.items():
            output.writestr(zipfile.ZipInfo(name), body)
    print(f"{revision} / {len(paths)} runtime files / {target}")
    print("ZIP SHA256", hashlib.sha256(target.read_bytes()).hexdigest())


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("python tools/build-cloud-kit.py path/to/RadioMate.zip")
    build(Path(sys.argv[1]))
