#!/usr/bin/env bash
# Oracle Always Free Ubuntu ARM VM에서 라디오메이트봇을 초기 설정합니다.
# 비밀값은 이 스크립트를 실행하는 SSH 터미널에서만 입력하고,
# Git에 올리지 않는 deploy/https.env 파일에만 저장합니다.
set -Eeuo pipefail
# 설정 파일이 만들어지는 첫 순간부터 다른 사용자의 읽기를 막습니다.
umask 077

if [[ "$(uname -m)" != "aarch64" ]]; then
  echo "Ubuntu ARM64 VM에서 실행해 주세요. 현재 CPU: $(uname -m)" >&2
  exit 1
fi

if [[ "${EUID}" -eq 0 ]]; then
  echo "root로 직접 실행하지 말고 기본 Ubuntu 사용자로 실행해 주세요." >&2
  exit 1
fi

if [[ ! -f /etc/os-release ]]; then
  echo "/etc/os-release를 확인할 수 없습니다. Ubuntu 24.04 VM에서 실행해 주세요." >&2
  exit 1
fi
source /etc/os-release
if [[ "${ID:-}" != "ubuntu" || "${VERSION_ID:-}" != "24.04" ]]; then
  echo "Ubuntu 24.04 ARM64 VM에서 실행해 주세요. 현재 운영체제: ${PRETTY_NAME:-unknown}" >&2
  exit 1
fi

if ! command -v sudo >/dev/null 2>&1; then
  echo "sudo가 필요합니다. Oracle VM 기본 Ubuntu 사용자로 접속했는지 확인해 주세요." >&2
  exit 1
fi

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
repo_root="$(cd -- "${script_dir}/.." && pwd)"
env_file="${script_dir}/https.env"

if [[ -e "${env_file}" || -L "${env_file}" ]]; then
  echo "${env_file}이 이미 있습니다. 기존 비밀값을 덮어쓰지 않도록 중단합니다." >&2
  exit 1
fi

echo "Docker와 Compose를 설치합니다. Ubuntu의 무료 저장소 패키지만 사용합니다."
sudo apt-get update
sudo apt-get install -y docker.io docker-compose-v2 curl openssl
sudo systemctl enable --now docker

read -r -p "DuckDNS 호스트 이름 (예: my-radio-mate.duckdns.org): " studio_domain
if [[ ! "${studio_domain}" =~ ^[A-Za-z0-9.-]+$ || "${studio_domain}" != *.* ]]; then
  echo "호스트 이름 형식이 올바르지 않습니다." >&2
  exit 1
fi

printf '\nSpoon 개발자 앱에 아래 Redirect URI를 등록하고 승인해야 합니다.\n'
printf 'https://%s/oauth/callback\n\n' "${studio_domain}"
read -r -p "DuckDNS A 레코드와 Spoon Redirect URI를 설정했으면 yes를 입력하세요: " ready
if [[ "${ready}" != "yes" ]]; then
  echo "DuckDNS와 Spoon 앱 설정을 마친 뒤 스크립트를 다시 실행해 주세요." >&2
  exit 1
fi

# 이전 PC를 먼저 정지한 뒤 만든 암호화 백업만 선택합니다. 빈 입력은 신규 설치입니다.
read -r -p "기존 .rmbak 절대 경로 (신규 설치는 Enter): " archive
if [[ -n "$archive" ]]; then
  [[ "$archive" == /*.rmbak && -f "$archive" && -r "$archive" ]] || {
    echo '읽을 수 있는 .rmbak 절대 경로가 필요합니다.' >&2; exit 1;
  }
  read -r -s -p "기존 TOKEN_KEY (화면에 표시되지 않음): " token_key
  printf '\n'
  [[ "$token_key" =~ ^[0-9a-fA-F]{64}$ ]] || { echo '기존 키 형식을 확인하세요.' >&2; exit 1; }
else
  token_key="$(openssl rand -hex 32)"
fi

read -r -p "Spoon 앱 Client ID: " spoon_client_id
read -r -s -p "Spoon 앱 Client Secret (입력은 화면에 표시되지 않습니다): " spoon_client_secret
printf '\n'
if [[ -z "${spoon_client_id}" || -z "${spoon_client_secret}" ]]; then
  echo "Spoon Client ID와 Client Secret은 모두 필요합니다." >&2
  exit 1
fi

# Compose의 .env 파서가 특수문자와 달러 기호를 값으로 그대로 읽도록
# 작은따옴표 안의 역슬래시와 작은따옴표만 이스케이프합니다.
quote_env_value() {
  local value="$1"
  value="${value//\\/\\\\}"
  value="${value//\'/\\\'}"
  printf "'%s'" "${value}"
}

# noclobber는 두 설치가 동시에 실행되어도 기존 키를 덮어쓰지 않게 합니다.
set -C
{
  if [[ -n "$archive" ]]; then
    # 새 디렉터리에만 복원합니다. 이후에도 이 경로를 유지해야 합니다.
    printf 'DATA_DIR=/app/data/restored\nREQUIRE_EXISTING_DB=1\n'
  fi
  printf 'STUDIO_DOMAIN=%s\n' "$(quote_env_value "${studio_domain}")"
  printf 'PUBLIC_URL=%s\n' "$(quote_env_value "https://${studio_domain}")"
  printf 'TOKEN_KEY=%s\n' "$(quote_env_value "${token_key}")"
  printf 'SPOON_REGION=kr\n'
  printf 'SPOON_CLIENT_ID=%s\n' "$(quote_env_value "${spoon_client_id}")"
  printf 'SPOON_CLIENT_SECRET=%s\n' "$(quote_env_value "${spoon_client_secret}")"
} > "${env_file}"
chmod 600 "${env_file}"
unset spoon_client_secret token_key

cd "${repo_root}"
compose=(sudo docker compose --env-file "${env_file}" -f "${script_dir}/compose.https.yaml")
if [[ -n "$archive" ]]; then
  # 초기 복구가 실패하면 환경 파일은 보존하고 빈 DB로 시작하지 않습니다.
  bash deploy/oracle-restore.sh "$archive"
fi
"${compose[@]}" up -d --build
printf '환경 파일 %s와 TOKEN_KEY를 별도 안전한 장소에 백업하세요.\n' "$env_file"
bash deploy/oracle-check.sh
