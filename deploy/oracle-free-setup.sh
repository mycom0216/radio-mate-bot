#!/usr/bin/env bash
# Ubuntu 24.04 ARM64 전용. 계정·VM·방화벽·유료 리소스를 만들지 않는다.
set -Eeuo pipefail
umask 077
fail() { printf '%s\n' "$*" >&2; exit 1; }
mode="${1:-}"
[[ $# -le 1 && ( -z "$mode" || "$mode" == --resume ) ]] || fail '사용법: bash deploy/oracle-free-setup.sh [--resume]'

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd -- "$script_dir/.."
env_file="$script_dir/https.env"
[[ -r /etc/os-release ]] || fail 'Ubuntu 24.04 VM에서 실행하세요.'
source /etc/os-release
[[ "$EUID" != 0 && "$(uname -m)" == aarch64 && "$ID" == ubuntu && "$VERSION_ID" == 24.04 ]] ||
  fail 'Ubuntu 24.04 ARM64 VM의 기본 ubuntu 사용자로 실행하세요.'
command -v sudo >/dev/null || fail 'sudo가 필요합니다.'

# 호스트 이름을 URL·Caddy 설정 양쪽에 쓴다. 포트, 경로, 빈 라벨, IP를 받지 않는다.
check_domain() {
  local label='[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?'
  [[ ${#studio_domain} -le 253 && "$studio_domain" =~ ^($label\.)+[a-z]{2,63}$ ]] ||
    fail '소문자 호스트 이름만 입력하세요. 예: my-radio.duckdns.org'
  getent ahostsv4 "$studio_domain" >/dev/null || fail '먼저 DNS A 레코드가 VM 공인 IP를 가리키는지 확인하세요.'
}

if [[ "$mode" == --resume ]]; then
  # 운영 파일을 셸 코드로 실행하지 않는다. 이전 설치기의 작은따옴표 형식도 읽는다.
  [[ -f "$env_file" && -O "$env_file" && ! -L "$env_file" ]] || fail '본인 소유의 deploy/https.env 원본이 필요합니다.'
  studio_domain="$(sed -nE "s/^STUDIO_DOMAIN='?([a-zA-Z0-9.-]+)'?$/\1/p" "$env_file")"
  studio_domain="${studio_domain,,}"
  check_domain
  chmod 600 "$env_file"
else
  [[ ! -e "$env_file" && ! -L "$env_file" ]] || fail '기존 파일을 보존합니다. 재시도하려면 --resume을 사용하세요.'
  read -r -p 'DNS 호스트 이름 (예: my-radio.duckdns.org): ' studio_domain
  studio_domain="${studio_domain,,}"
  check_domain
  printf 'Spoon 앱에 등록할 Redirect URI\nhttps://%s/oauth/callback\n' "$studio_domain"
  read -r -p '무료 할당량, DNS, TCP 80·443, Spoon Redirect URI 승인을 확인했다면 yes: ' ready
  [[ "$ready" == yes ]] || fail '준비가 끝나면 다시 실행하세요.'
fi

# 첫 설치 중 패키지 다운로드가 중단되면 인증 정보를 저장하기 전에 종료된다.
if ! sudo docker compose version >/dev/null 2>&1 || ! command -v curl >/dev/null || ! command -v openssl >/dev/null; then
  sudo apt-get update
  sudo apt-get install -y docker.io docker-compose-v2 curl openssl ca-certificates
fi
sudo systemctl enable --now docker
compose=(sudo docker compose --env-file "$env_file" -f "$script_dir/compose.https.yaml")

if [[ -z "$mode" ]]; then
  # 이 Compose 파일의 기본 프로젝트 이름은 deploy다. 기존 데이터에 새 키를 붙이지 않는다.
  volumes="$(sudo docker volume ls --format '{{.Name}}')"
  if grep -Fxq 'deploy_studio-data' <<< "$volumes"; then
    fail '기존 볼륨이 있습니다. 원래 deploy/https.env를 복원하고 --resume으로 실행하세요.'
  fi
  read -r -p 'Spoon 앱 Client ID: ' client_id
  read -r -s -p 'Spoon 앱 Client Secret (화면에 표시되지 않음): ' client_secret
  printf '\n'
  # 단일 인용으로 Compose의 $ 변수 치환을 막는다. 모호한 따옴표·이스케이프는 저장 전에 거절한다.
  for value in "$client_id" "$client_secret"; do
    [[ -n "$value" && "$value" != *"'"* && "$value" != *'\'* && ! "$value" =~ [[:cntrl:]] ]] ||
      fail '필수값 누락 또는 지원하지 않는 문자입니다. 작은따옴표, 역슬래시, 제어 문자는 사용할 수 없습니다.'
  done
  token_key="$(openssl rand -hex 32)"
  tmp="$(mktemp "$script_dir/.https.XXXXXXXX")"
  trap 'rm -f -- "$tmp"' EXIT
  {
    printf "STUDIO_DOMAIN='%s'\nPUBLIC_URL='https://%s'\n" "$studio_domain" "$studio_domain"
    printf "TOKEN_KEY='%s'\nSPOON_REGION=kr\n" "$token_key"
    printf "SPOON_CLIENT_ID='%s'\nSPOON_CLIENT_SECRET='%s'\n" "$client_id" "$client_secret"
  } > "$tmp"
  unset value client_secret token_key
  # 같은 디렉터리에서 완성된 0600 파일만 연결한다. 동시 설치 시 기존 파일은 덮어쓰지 않는다.
  ln -T -- "$tmp" "$env_file"
  rm -f -- "$tmp"
  trap - EXIT
fi

printf '설정 파일을 안전하게 별도 백업하세요. TOKEN_KEY를 잃으면 암호화된 데이터를 복구할 수 없습니다.\n'
"${compose[@]}" config --quiet
"${compose[@]}" up -d --build --wait --wait-timeout 150
"${compose[@]}" exec -T studio node --input-type=module - < "$script_dir/verify-cloud.mjs"

# Caddy의 최초 인증서 발급 시간을 기다린다. 인증서 검증을 끄거나 리디렉션을 따라가지 않는다.
# VM에서 공인 IP로의 루프백을 지원하지 않는 환경에서도 로컬 Caddy와 해당 도메인 인증서를 검사한다.
for attempt in {1..30}; do
  if body="$(curl -fs --max-time 5 --resolve "$studio_domain:443:127.0.0.1" "https://$studio_domain/ready")" &&
     [[ "$body" == '{"ready":true}' ]]; then
    printf '\n서버 내부 HTTPS 검사 통과. 다른 네트워크에서 아래 주소를 열어 실제 DJ 로그인을 확인하세요.\n'
    printf 'https://%s/start\n' "$studio_domain"
    exit 0
  fi
  sleep 3
done
fail 'HTTPS 확인 실패. DNS, 방화벽, Caddy 로그를 점검하고 bash deploy/oracle-free-setup.sh --resume 으로 다시 시도하세요.'
