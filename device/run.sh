#!/usr/bin/env bash
# Termux와 Linux 양쪽에서 동일한 명령을 사용한다. 패키지를 자동 설치하거나 방화벽을 열지 않는다.
set -euo pipefail
umask 077
here="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
if [[ ! -f "$here/tools/device.mjs" ]]; then here="$(dirname -- "$here")"; fi
entry="$here/tools/device.mjs"
if ! command -v node >/dev/null; then
  printf '%s\n' 'Node.js 24 이상이 필요합니다. Termux에서는 pkg install nodejs-lts 로 준비하세요.' >&2
  exit 1
fi
if [[ $# -gt 0 ]]; then
  exec node "$entry" "$@"
fi
# 최초 실행은 복원까지만 진행한다. 동일 계정이 PC와 기기에 동시에 연결되지 않도록 시작은 분리한다.
if [[ ! -d "$here/device-state" ]]; then
  node "$entry" --check
  source_dir="$HOME/storage/downloads/RadioMate.rmdevice"
  if [[ ! -d "$source_dir" ]]; then
    printf '%s\n' '이전 폴더를 찾지 못했습니다. bash run.sh import <본인 전송 폴더 경로> 로 복원하세요.' >&2
    exit 1
  fi
  node "$entry" import "$source_dir"
  node "$entry" check
  printf '%s\n' '이전 PC의 봇을 끈 상태에서 bash run.sh 를 다시 실행하세요.'
  exit 0
fi
exec node "$entry" start
