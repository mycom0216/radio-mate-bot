#!/usr/bin/env bash
# 최초 설치 중 실패한 복원을 같은 설정으로 다시 실행할 수 있습니다.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
[[ $# == 1 && "$1" == /*.rmbak && -f "$1" && -r "$1" ]] || {
  echo '백업 파일의 절대 경로가 필요합니다.' >&2; exit 1;
}
grep -qx 'DATA_DIR=/app/data/restored' https.env && grep -qx 'REQUIRE_EXISTING_DB=1' https.env || {
  echo '복원 모드로 설치한 서버에서만 실행하세요.' >&2; exit 1;
}
compose=(sudo docker compose --env-file https.env -f compose.https.yaml)
active="$("${compose[@]}" ps -q studio)"
[[ -z "$active" ]] || { echo '실행 중인 서버가 있어 복원을 중단합니다.' >&2; exit 1; }
"${compose[@]}" build studio
# 표준 입력으로 보내므로 SSH 사용자와 컨테이너 계정의 UID가 달라도 읽을 수 있습니다.
# 임시 백업은 일회용 컨테이너 안에만 저장하고 종료하면 삭제합니다.
"${compose[@]}" run --rm -T --no-deps studio sh -ec '
  umask 077
  test ! -e /app/data/studio.sqlite || { echo "기존 운영 DB가 있어 중단합니다." >&2; exit 1; }
  cat > /tmp/import.rmbak
  # backup.mjs는 키, DB 무결성과 음성 파일을 검증하고 대상이 이미 있으면 거부합니다.
  node backup.mjs restore /tmp/import.rmbak /app/data/restored
' < "$1"
