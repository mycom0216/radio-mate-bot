#!/usr/bin/env bash
# 실제 EXE가 생성한 원격 명령을 별개 홈에서 실행한다. sudo 등은 호출하지 않는다.
set -eu
cd "$(dirname "$0")/.."
dir="$(mktemp -d)"
dir="$(cd "$dir" && pwd)"
trap 'rm -rf -- "$dir"' EXIT
export HOME="$dir"
[[ "$(cd ~ && pwd)" == "$dir" ]]
kit="$1"
archive="$dir/.radio-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.tar.gz"

# 원격 명령에서 호출하는 Ubuntu 설치 부분만 대체한다.
# 실제 스크립트의 환경 파일 재시도 로직은 test-cloud-setup.sh에서 따로 검사한다.
bash() {
  [[ "$1" == deploy/oracle-free-setup.sh && "$PWD" == "$HOME/radiomate-cloud" ]] || return 1
  if [[ -n "${2:-}" ]]; then
    [[ "$2" == --resume && "$(cat deploy/https.env)" == placeholder ]] || return 1
    echo resume > ../mode
  else
    [[ ! -e deploy/https.env ]] || return 1
    echo placeholder > deploy/https.env
    echo install > ../mode
  fi
}
export -f bash
for mode in install resume; do
  cp "$kit/radiomate.tar.gz" "$archive"
  /usr/bin/bash "$kit/remote-command.sh"
  [[ "$(cat "$dir/mode")" == "$mode" && ! -e "$archive" ]]
done
echo 'bad checksum' > "$archive"
if /usr/bin/bash "$kit/remote-command.sh" 2>/dev/null; then exit 1; fi
[[ "$(cat "$dir/radiomate-cloud/deploy/https.env")" == placeholder && ! -e "$archive" ]]
echo 'Remote staging, repeat, invalid checksum and cleanup OK'
