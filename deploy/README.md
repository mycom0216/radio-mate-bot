# Public HTTPS deployment

## Oracle Always Free 배포

이 앱은 정적 홈페이지가 아닙니다. DJ가 동의한 Spoon 방송의 이벤트 스트림을 계속 연결하고 SQLite에 설정·상태를 보관하는 서버가 필요합니다. Oracle Cloud의 Always Free VM 한도에 앱과 영구 볼륨을 함께 두면 운영 PC를 켜두지 않고 사용할 수 있고, 유료 서비스로 전환하지 않는 한 월 이용료가 발생하지 않는 구성을 목표로 합니다.

### 먼저 알아둘 점

- Oracle 무료 계정 등록 때 전화번호와 신용카드 확인을 요구할 수 있습니다. Oracle은 유료 계정으로 업그레이드하지 않는 한 등록 카드에 청구하지 않는다고 안내합니다. 결제수단을 전혀 등록하지 않으려면 이 배포안은 사용할 수 없습니다.
- 무료 Ampere A1 할당량은 현재 Always Free 계정 기준 월 1,500 OCPU 시간과 9,000 GB 시간(최대 2 OCPU, 12 GB RAM)이며, 부팅 디스크는 Always Free 총 200 GB 한도 안에서 사용합니다. 콘솔에서 반드시 **Always Free Eligible** 표시가 있는 인스턴스와 이미지인지 확인하세요. 체험 크레딧 전용 리소스, 유료 백업·로드밸런서·서비스는 추가하지 말고 계정을 Pay As You Go로 업그레이드하지 마세요.
- Oracle은 7일 동안 CPU 95백분위·네트워크·A1 메모리 사용량이 각각 20% 미만인 무료 VM을 유휴로 판단해 회수할 수 있습니다. 무료 리전의 호스트 용량이 없으면 인스턴스 생성도 거절될 수 있습니다. 따라서 비용은 0원으로 유지할 수 있지만 가동시간·용량은 보장되지 않습니다.
- 공식 안내에 따르면 Always Free VM은 가입 때 선택한 홈 리전에서만 만들 수 있습니다. 한국 리전을 고를 수 있다면 서울을 우선 검토하세요. 대한민국 북부(춘천) 리전은 A1 인스턴스 생성 제외 조건이 있습니다.
- 수치와 계정 조건은 변할 수 있으니 가입 전에 [Oracle Always Free 리소스](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm)와 [Free Tier 계정 안내](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier.htm)를 다시 확인하세요.
- 기존 PC 데이터는 자동 이전되지 않습니다. 기존 DJ 설정과 포인트를 유지하려면 아래 백업 단계를 먼저 진행하세요. 신규 설치 또는 동의 만료 시 DJ가 새 주소에서 다시 연결해야 합니다.

### 1. 무료 VM과 네트워크 만들기

1. [Oracle Cloud Free Tier](https://www.oracle.com/cloud/free/) 계정을 만들고 홈 리전을 정합니다. 등록 중 카드 정보를 입력하더라도 유료 계정으로 업그레이드하지 않습니다.
2. 콘솔에서 VM.Standard.A1.Flex, Ubuntu 24.04 ARM64, **Always Free Eligible** 표시를 확인하고 1 OCPU / 6 GB RAM 정도로 시작합니다. 최소 47~50 GB 부팅 볼륨은 무료 용량 안에서 선택합니다. 공인 IPv4 주소를 연결하고 인스턴스를 종료·삭제하지 않는 동안 주소를 유지합니다.
3. 가상 클라우드 네트워크의 보안 규칙과 VM의 운영체제 방화벽에서 인바운드 TCP `80`, `443`을 공개합니다. SSH `22`는 본인 IP에서만 허용합니다. UDP `443`은 HTTP/3용 선택 항목입니다.
4. [DuckDNS](https://www.duckdns.org/)에서 무료 호스트 이름을 하나 만들고, 그 A 레코드를 VM의 공인 IPv4 주소로 지정합니다. 별도 도메인 구매는 필요하지 않습니다. DNS가 반영된 뒤 다음 단계를 진행합니다.

### 기존 PC를 이전하는 경우

1. 기존 서버의 실제 데이터 폴더와 TOKEN_KEY를 확인하세요. PC 자동 실행을 설치했다면 프로젝트에서 `node tools/install-automation.mjs remove`로 해제하고 서버가 멈췄는지 확인합니다. 중복 접속하면 스푼이 한 연결을 종료할 수 있습니다.
2. Node 24에서 실제 운영 폴더가 data이고 키가 .env에 있다면 `node --env-file=.env backup.mjs backup data before-cloud.rmbak`을 실행합니다. 다른 설정이면 실제 경로로 바꾸세요. 기존 자동 백업 중 최신 .rmbak을 이용할 수도 있습니다. 백업 시점 이후 변경 사항은 포함되지 않습니다.
3. SSH 키와 VM 주소를 실제 값으로 바꿔 `scp -i KEY_PATH before-cloud.rmbak ubuntu@VM_IP:/home/ubuntu/before-cloud.rmbak`로 옮깁니다. 원본과 키는 따로 안전하게 보관하고 채팅이나 Git에 올리지 마세요.
4. 설치 중 백업 경로에 `/home/ubuntu/before-cloud.rmbak`을 입력하고 **기존 TOKEN_KEY**와 같은 앱의 자격증명을 사용합니다. 신규 설치는 경로 입력에서 Enter를 누릅니다. 복원 대상은 볼륨 안의 /app/data/restored이며 서버가 이미 쓰던 DB는 덮어쓰지 않습니다.

### 2. 서버에서 앱 설정

PR #99가 main에 합쳐지기 전에는 아래 git clone 명령에서 clone 바로 뒤에 `--branch feat/cloud-spoon-recovery`를 추가하세요. 비공개 저장소는 GitHub 읽기 권한이 필요합니다. Ubuntu VM에 SSH로 접속한 후 저장소를 받아 설치 스크립트를 실행합니다. 스크립트는 Docker를 설치하고 Spoon 비밀값을 대화형으로 직접 입력받아 권한이 제한된 `deploy/https.env` 파일에 저장한 다음 앱과 Caddy HTTPS 프록시를 실행합니다.

```sh
git clone https://github.com/mycom0216/radio-mate-bot.git
cd radio-mate-bot
bash deploy/oracle-free-setup.sh
```

스크립트가 도메인을 물으면 예를 들어 `my-radio-mate.duckdns.org`처럼 DuckDNS 호스트 이름만 입력합니다. 출력되는 `https://<호스트 이름>/oauth/callback` 주소를 Spoon Developers 앱의 Redirect URI에 먼저 등록하고 승인한 후, Spoon 앱의 Client ID와 Secret을 SSH 터미널에 입력합니다. 비밀값은 채팅이나 GitHub에 붙이지 않습니다. 신규 설치의 `TOKEN_KEY`는 스크립트가 생성합니다. 값은 ChatGPT로 전송되지 않고 Oracle VM의 권한 제한 환경 파일에 저장되지만, 그 VM의 관리자와 클라우드 사업자는 서버 안의 파일에 접근할 수 있습니다.

DNS·방화벽이 맞으면 Caddy가 무료 HTTPS 인증서를 자동으로 발급합니다. 상태 확인은 `https://<호스트 이름>/health`에서 합니다. 오류가 나면 `sudo docker compose --env-file deploy/https.env -f deploy/compose.https.yaml logs --tail=100 studio caddy`로 서버 안에서 로그를 확인합니다.

### 설치 결과와 장애 확인

- `bash deploy/oracle-check.sh`로 HTTPS, 앱 필수 설정 존재 여부와 DB 조회를 다시 확인합니다. /ready 성공은 스푼 계정 인증 성공을 보장하지 않습니다. PC를 끈 채 휴대폰에서 새 주소의 /start로 접속해 방송 연결과 채팅 응답을 확인합니다. 기존 PC 터널 링크는 새 주소로 교체하세요.
- 복원 실패 시 deploy/https.env를 서버 안에서 수정한 다음 `bash deploy/oracle-restore.sh /home/ubuntu/before-cloud.rmbak`을 실행합니다. 복원이 성공하면 아래 업데이트 명령 중 docker compose 명령을 실행하세요. 기존 복원 폴더가 있다면 삭제하지 말고 원인을 먼저 확인합니다.
- 앱이 30초 간격의 내부 HTTP 점검에 연속 3회 실패하면 감시 프로세스가 앱을 종료하고 Docker가 재시작합니다. 일시적인 스푼 장애는 앱 안에서 재시도합니다. VM 자체가 회수되면 별도 VM과 외부 백업이 필요합니다.
- 방송 중 브라우저 오디오·OBS·화면 캡처를 쓰는 기기는 별도로 켜야 합니다. 채팅 명령과 자동 공지는 VM이 처리합니다.

### 3. 여러 DJ가 접속

사이트 주소를 공유합니다. 각 DJ는 자신의 Spoon 계정으로 로그인하고 앱 연결을 승인해야 합니다. 주소 접속만으로 동의 절차를 건너뛸 수는 없습니다. Spoon 토큰은 DB 안에서 AES-256-GCM으로 암호화하지만, 서버와 `TOKEN_KEY`를 관리하는 사람은 운영 데이터를 관리할 수 있으므로 VM의 SSH 키와 환경 파일 권한을 지키세요.

### 업데이트와 백업

새 버전을 가져와 재빌드하려면 VM에서 저장소 폴더로 이동해 다음을 실행합니다.

```sh
git pull --ff-only
sudo docker compose --env-file deploy/https.env -f deploy/compose.https.yaml up -d --build
```

SQLite와 음성 파일은 `studio-data` Docker 볼륨에 저장됩니다. 전체 백업은 서버에서 주기적으로 생성되며 별도 사본은 운영자가 내려받아 안전한 곳에 보관해야 합니다. `TOKEN_KEY`를 잃으면 암호화된 DB를 복구할 수 없습니다. 볼륨·백업은 OCI 무료 저장공간 한도를 넘지 않도록 관리하세요.

## 다른 Linux 서버에서 HTTPS로 운영

Requires a Linux server with Docker Compose and a domain you control.
Set the domain A record to the server public IPv4. If you publish an AAAA record,
it must reach this server over IPv6 too. Allow inbound TCP 80/443 and UDP 443.

1. Copy `deploy/https.env.example` to `deploy/https.env`.
2. Set STUDIO_DOMAIN and PUBLIC_URL to matching real values.
3. Generate TOKEN_KEY using the command in the example and keep it with backups.
4. Set Spoon developer credentials and region. Register exactly
   `https://YOUR_DOMAIN/oauth/callback` in the Spoon developer app.
5. From the repository root run:

```sh
docker compose --env-file deploy/https.env -f deploy/compose.https.yaml config --quiet
docker compose --env-file deploy/https.env -f deploy/compose.https.yaml up -d --build
docker compose --env-file deploy/https.env -f deploy/compose.https.yaml ps
curl --fail https://YOUR_DOMAIN/health
```

Caddy obtains and renews the public certificate automatically. Only the proxy
publishes ports; the application is reachable inside the Compose network.
Production mode disables demo login. Actual dashboard login requires Spoon OAuth.
This creates fresh named volumes; it does not migrate the Windows local database.
Back up the studio-data volume (including voice files) and TOKEN_KEY together.
Do not use `down -v` unless you intend to delete persistent data.

To inspect startup failures:

```sh
docker compose --env-file deploy/https.env -f deploy/compose.https.yaml logs --tail=100 studio caddy
```

Configuration provided; public certificate issuance and external connectivity
must be verified after real DNS and server access are available.

## 고정 Cloudflare Tunnel

Cloudflare 계정과 관리 중인 도메인이 있을 때 사용할 수 있습니다.
대시보드에서 원격 관리 터널을 만들고 공개 호스트 이름의 서비스를
`http://studio:4310`으로 설정하세요. 터널 토큰만 `deploy/tunnel-token.txt`에
저장하고 파일 권한을 제한하세요. `deploy/https.env`의 PUBLIC_URL도 해당
고정 HTTPS 주소로 설정하고 스푼 redirect URI를 갱신하세요.

```sh
docker compose -f deploy/compose.tunnel.yaml up -d --build
```

이 구성은 인바운드 포트를 공개하지 않습니다. 서버/PC는 계속 켜져 있어야 합니다.
일반 Caddy 구성과 동시에 실행하지 마세요. 두 방식은 각각 별도 프로젝트로
실행할 경우 같은 데이터에 접근하지 않도록 구성해야 합니다. 고정 주소의 실제
생성에는 Cloudflare 계정과 도메인 설정이 필요합니다.

## 전체 백업 · 복원

서버는 30초 후 및 6시간마다 `data/backups/full-YYYY-MM-DD.rmbak`에 DB와
등록된 음성 파일 전체를 AES-256-GCM 암호화 백업합니다(최근 7개 날짜).
TOKEN_KEY는 별도로 안전하게 보관하세요. 키를 잃으면 복원할 수 없습니다.
다운로드하거나 별도 복사한 백업은 운영자가 수명과 접근 권한을 관리해야 합니다.
현재 형식은 압축 전 JSON 512MB 한도이며, 이를 초과하면 기존 사본을 보존하고
오류를 기록합니다. 더 큰 운영 규모는 별도 스트리밍 백업이 필요합니다.

수동 백업은 서버를 종료하고 실행합니다. 기존 파일을 덮어쓰지 않습니다.

```sh
node --env-file=.env backup.mjs backup data full.rmbak
node --env-file=.env backup.mjs restore full.rmbak data-restored
```

복원 대상은 존재하지 않는 새 폴더여야 합니다. 무결성·음성 파일 일치·키를
확인한 뒤 복원 폴더를 생성합니다. `DATA_DIR=data-restored`로 설정해 시작하세요.
서버 잠금이 있으면 수동 백업을 거부합니다. 백업 당시 토큰이 이후 갱신·폐기됐다면
복원 후 스푼을 다시 연결해야 합니다. 삭제 요청 이후의 과거 백업을 복원할 때는
삭제 요청을 다시 적용하세요. Compose 볼륨은 호스트의 `data/`와 다른 위치이므로
컨테이너를 멈춘 뒤 볼륨 사본을 별도 폴더로 복사하여 사용하세요.
