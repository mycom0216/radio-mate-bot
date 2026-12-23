#!/bin/sh
# 오류가 나면 잘못된 설정으로 빈 서버를 공개하지 않고 즉시 중단합니다.
set -eu
umask 077
: "${SPOON_CLIENT_ID:?SPOON_CLIENT_ID 필요}"
: "${SPOON_CLIENT_SECRET:?SPOON_CLIENT_SECRET 필요}"
: "${TOKEN_KEY:?TOKEN_KEY 필요}"
# 사용자 도메인이 있으면 우선합니다. 실제 HTTPS 검사는 server.mjs가 맡습니다.
export PUBLIC_URL="${PUBLIC_URL:-${RENDER_EXTERNAL_URL:?공개 주소 필요}}"

# 디스크 누락 시 임시 파일 시스템에 새 DB를 만드는 사고를 막습니다.
mountpoint -q /var/data || { echo '영구 디스크 /var/data를 확인하세요.' >&2; exit 1; }
export DATA_DIR=/var/data/studio
# 복구를 요청했다면 준비된 DB만 엽니다. 잘못된 경로에 빈 DB를 만들지 않습니다.
if [ "${STUDIO_RESTORE:-0}" = 1 ]; then
  export DATA_DIR=/var/data/restored
  [ -f "$DATA_DIR/studio.sqlite" ] || { echo "복원 DB를 확인하세요." >&2; exit 1; }
fi
# 루트 권한으로 기존 자료를 재귀 변경하지 않습니다. 심볼릭 링크도 따라가지 않습니다.
[ ! -L "$DATA_DIR" ] || exit 1
mkdir -p "$DATA_DIR"
chown node:node "$DATA_DIR"
chmod 700 "$DATA_DIR"

# 커널 잠금은 강제 종료 시에도 자동 해제됩니다. -F는 별도 부모를 남기지 않아
# 플랫폼의 종료 신호가 Node에 도달하고, 파일 잠금은 Node가 끝날 때까지 유지됩니다.
exec setpriv --reuid=node --regid=node --init-groups \
  flock -n -F "$DATA_DIR/.instance" node server.mjs
