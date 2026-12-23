#!/usr/bin/env bash
# 테스트용 사본에서만 OS를 대체한다. sudo·DNS·HTTPS는 아래 함수 안에서만 처리된다.
# 운영 디렉터리와 별개인 빈 임시 폴더에서 실행하므로 실제 설정과 볼륨은 읽지 않는다.
set -Eeuo pipefail
cd -- "$(dirname -- "$0")/.."
scratch="$(mktemp -d)"
trap 'rm -rf -- "$scratch"' EXIT
mkdir "$scratch/deploy"
setup="$scratch/deploy/oracle-free-setup.sh"
config="$scratch/deploy/https.env"
cp deploy/verify-cloud.mjs "$scratch/deploy/"
sed '/^\[\[ -r \/etc\/os-release /,/^command -v sudo /d' deploy/oracle-free-setup.sh > "$setup"
grep -q 'check_domain()' "$setup"

sudo() {
  case "$*" in
    'docker compose version'|'systemctl enable --now docker') return 0 ;;
    'docker volume ls '*) printf '%s\n' "${existing:-}" ;;
    'docker compose --env-file '*config*'--quiet') return 0 ;;
    'docker compose --env-file '*up*) return "${crash:-0}" ;;
    'docker compose --env-file '*exec*) grep -q 'verifyCloud' ;;
    *) printf 'Unexpected command: %s\n' "$*" >&2; return 2 ;;
  esac
}
curl() { printf '{"ready":true}'; }
getent() { [[ "$1" == ahostsv4 && "$2" == radio.example.org ]]; }
export -f sudo curl getent
fields=$'Radio.Example.Org\nyes\napp-id\nsample$test!#'
# 잘못된 입력과 기존 데이터 볼륨이 있는 새 설치는 파일을 만들기 전에 중지해야 한다.
if bash "$setup" <<< 'bad/name' 2>/dev/null; then exit 1; fi
if existing=deploy_studio-data bash "$setup" <<< "$fields" 2>/dev/null; then exit 1; fi
[[ ! -e "$config" ]]
# 빌드 중단 뒤 처음 생성한 키로 재시작해야 한다. Secret의 $·# 문자가 그대로 남는지도 확인한다.
if crash=9 bash "$setup" <<< "$fields"; then exit 1; fi
grep -Eq "^TOKEN_KEY='[0-9a-f]{64}'$" "$config"
grep -Fxq "SPOON_CLIENT_SECRET='sample\$test!#'" "$config"
cp "$config" "$scratch/initial"
if bash "$setup" <<< "$fields" 2>/dev/null; then exit 1; fi
bash "$setup" --resume
cmp "$config" "$scratch/initial"
echo 'Setup simulation OK'
