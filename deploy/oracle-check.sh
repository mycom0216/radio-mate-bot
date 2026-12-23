#!/usr/bin/env bash
# 공개 HTTPS와 내부 상태를 함께 확인합니다. 이 검사는 스푼 로그인 성공을 의미하지 않습니다.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
compose=(sudo docker compose --env-file https.env -f compose.https.yaml)
# 비밀값이 포함된 환경 파일을 source 하지 않고 실제 실행 중인 앱에서 공개 주소만 가져옵니다.
origin="$("${compose[@]}" exec -T studio node -p 'process.env.PUBLIC_URL')"
[[ "$origin" =~ ^https://[a-zA-Z0-9.-]+$ ]] || { echo 'PUBLIC_URL을 확인하세요.' >&2; exit 1; }
# 첫 인증서 발급 및 DNS 반영 시간을 기다립니다. 인증서 검증은 끄지 않습니다.
for attempt in {1..12}; do
  if [[ "$(curl -fs --max-time 5 "$origin/ready" || true)" == '{"ok":true}' ]]; then
    printf 'HTTPS와 DB 준비 확인. DJ 연결 주소 %s/start\n' "$origin"
    exit 0
  fi
  sleep 5
done
echo '준비 확인 실패. DNS, TCP 80/443, Caddy 로그와 앱 설정을 확인하세요.' >&2
"${compose[@]}" ps
exit 1
