# Public HTTPS deployment

현재 PC에서 운영 중인 인스턴스를 이전하려면 [Railway 볼륨 이전 및 주소 유지](railway.md)를 참고하세요. 이 절차는 기존 DB와 인증 키가 없는 상태에서 새 운영 서버를 시작하지 않습니다.

## Oracle Always Free 배포

이 앱은 정적 홈페이지가 아닙니다. DJ가 동의한 Spoon 방송의 이벤트 스트림을 계속 연결하고 SQLite에 설정·상태를 보관하는 서버가 필요합니다. Oracle Cloud의 Always Free VM 한도에 앱과 영구 볼륨을 함께 두면 운영 PC를 켜두지 않고 사용할 수 있고, 유료 서비스로 전환하지 않는 한 월 이용료가 발생하지 않는 구성을 목표로 합니다.

### 먼저 알아둘 점

- Oracle 무료 계정 등록 때 전화번호와 신용카드 확인을 요구할 수 있습니다. Oracle은 유료 계정으로 업그레이드하지 않는 한 등록 카드에 청구하지 않는다고 안내합니다. 결제수단을 전혀 등록하지 않으려면 이 배포안은 사용할 수 없습니다.
- 무료 Ampere A1 할당량은 현재 Always Free 계정 기준 월 1,500 OCPU 시간과 9,000 GB 시간(최대 2 OCPU, 12 GB RAM)이며, 부팅 디스크는 Always Free 총 200 GB 한도 안에서 사용합니다. 콘솔에서 반드시 **Always Free Eligible** 표시가 있는 인스턴스와 이미지인지 확인하세요. 체험 크레딧 전용 리소스, 유료 백업·로드밸런서·서비스는 추가하지 말고 계정을 Pay As You Go로 업그레이드하지 마세요.
- Oracle은 7일 동안 CPU 95백분위·네트워크·A1 메모리 사용량이 각각 20% 미만인 무료 VM을 유휴로 판단해 회수할 수 있습니다. 무료 리전의 호스트 용량이 없으면 인스턴스 생성도 거절될 수 있습니다. 따라서 비용은 0원으로 유지할 수 있지만 가동시간·용량은 보장되지 않습니다.
- 공식 안내에 따르면 Always Free VM은 가입 때 선택한 홈 리전에서만 만들 수 있습니다. 한국 리전을 고를 수 있다면 서울을 우선 검토하세요. 대한민국 북부(춘천) 리전은 A1 인스턴스 생성 제외 조건이 있습니다.
- 수치와 계정 조건은 변할 수 있으니 가입 전에 [Oracle Always Free 리소스](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm)와 [Free Tier 계정 안내](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier.htm)를 다시 확인하세요.
- 기존 PC의 `data/`와 Spoon 동의 정보는 새 서버에 자동으로 옮겨지지 않습니다. 새 주소에서 DJ들이 다시 로그인하고 앱 연결을 승인해야 합니다.

### 1. 무료 VM과 네트워크 만들기

1. [Oracle Cloud Free Tier](https://www.oracle.com/cloud/free/) 계정을 만들고 홈 리전을 정합니다. 등록 중 카드 정보를 입력하더라도 유료 계정으로 업그레이드하지 않습니다.
2. 콘솔에서 VM.Standard.A1.Flex, Ubuntu 24.04 ARM64, **Always Free Eligible** 표시를 확인하고 1 OCPU / 6 GB RAM 정도로 시작합니다. 최소 47~50 GB 부팅 볼륨은 무료 용량 안에서 선택합니다. 공인 IPv4 주소를 연결하고 인스턴스를 종료·삭제하지 않는 동안 주소를 유지합니다.
3. 가상 클라우드 네트워크의 보안 규칙과 VM의 운영체제 방화벽에서 인바운드 TCP `80`, `443`을 공개합니다. SSH `22`는 본인 IP에서만 허용합니다. UDP `443`은 HTTP/3용 선택 항목입니다.
4. [DuckDNS](https://www.duckdns.org/)에서 무료 호스트 이름을 하나 만들고, 그 A 레코드를 VM의 공인 IPv4 주소로 지정합니다. 별도 도메인 구매는 필요하지 않습니다. DNS가 반영된 뒤 다음 단계를 진행합니다.

### 2. 공용 서버 설치

#### Windows 설치 ZIP 사용

[준비 및 설치 순서](windows/README-KO.txt)를 확인한 뒤 ZIP 전체를 풀고 `Install-RadioMate.exe`를 실행합니다. VM의 공인 IPv4와 SSH 개인 키 경로를 입력하고 SSH 호스트 키 지문을 확인하세요. 설치기는 개인 키로 접속하고 `radiomate.tar.gz` 한 개를 전송합니다. VM과 로컬에서 파일의 SHA-256을 비교합니다. 앱 비밀값은 SSH 안에서 입력합니다. 설치 위치는 `~/radiomate-cloud`입니다. 설치 실패 시 같은 ZIP으로 재실행하면 기존 설정을 보존합니다. 다른 버전의 설치를 자동 교체하지 않습니다.

개발자는 Windows x64에서 Git, Python 3.10 이상, .NET Framework 4.8 기본 컴파일러를 사용해 `python tools/build-cloud-kit.py RadioMate.zip`으로 현재 커밋의 ZIP을 만들 수 있습니다. 압축을 풀고 PowerShell에서 `.\Install-RadioMate.exe --check`를 실행하면 네트워크에 접속하지 않고 설치 파일과 OpenSSH를 검사합니다.

#### VM에 직접 접속하는 경우

Ubuntu VM에 SSH로 접속한 후 저장소를 받아 설치 스크립트를 실행합니다. 스크립트는 Docker를 설치하고 Spoon 비밀값을 대화형으로 직접 입력받아 권한이 제한된 `deploy/https.env` 파일에 저장한 다음 앱과 Caddy HTTPS 프록시를 실행합니다.

```sh
git clone https://github.com/mycom0216/radio-mate-bot.git
cd radio-mate-bot
./deploy/oracle-free-setup.sh
```

스크립트가 도메인을 물으면 예를 들어 `my-radio-mate.duckdns.org`처럼 DuckDNS 호스트 이름만 입력합니다. 출력되는 `https://<호스트 이름>/oauth/callback` 주소를 Spoon Developers 앱의 Redirect URI에 먼저 등록하고 승인한 후, Spoon 앱의 Client ID와 Secret을 SSH 터미널에 입력합니다. 비밀값은 채팅이나 GitHub에 붙이지 않습니다. `TOKEN_KEY`는 스크립트가 생성하므로 직접 전달할 필요가 없습니다. 값은 ChatGPT로 전송되지 않고 Oracle VM의 권한 제한 환경 파일에 저장되지만, 그 VM의 관리자와 클라우드 사업자는 서버 안의 파일에 접근할 수 있습니다.

스크립트는 컨테이너의 설정·DB·OAuth 복귀 주소·확장 프로그램과 Caddy의 HTTPS 인증서를 확인합니다. 다른 네트워크에서 `https://<호스트 이름>/ready`를 열어 외부 접속을 확인하세요. `/health`는 프로세스가 응답하는지 확인합니다. `/ready`는 운영 모드에서 공개 데모가 꺼져 있고 Spoon 필수 설정과 DB 조회가 정상이면 200을 반환합니다. 앱 승인 여부와 실제 방송 연결은 로그인 후 따로 확인해야 합니다.

`deploy/https.env`가 이미 있다면 `bash deploy/oracle-free-setup.sh --resume`으로 재실행합니다. 기존 키를 새로 생성하지 않습니다. 오류가 나면 `sudo docker compose --env-file deploy/https.env -f deploy/compose.https.yaml logs --tail=100 studio caddy`로 서버 안에서 로그를 확인합니다.

### 3. 여러 DJ가 접속

`https://<호스트 이름>/start`를 공유합니다. 같은 계정이 기존 PC와 새 VM 양쪽에서 동시에 방송 연결을 시도하지 않도록 주의하세요. 두 DJ가 각각 로그인한 후 관리 화면을 닫고 방송에서 `!내정보 생성` 등으로 답변을 확인하세요. 운영 PC 없이 기본 채팅 응답이 가능하지만 OBS, 화면 캡처, 실제 프로필을 적용하는 브라우저 연동에는 별도의 실행 기기가 필요합니다. 각 DJ는 자신의 Spoon 계정으로 로그인하고 앱 연결을 승인해야 합니다. 주소 접속만으로 동의 절차를 건너뛸 수는 없습니다. Spoon 토큰은 DB 안에서 AES-256-GCM으로 암호화하지만, 서버와 `TOKEN_KEY`를 관리하는 사람은 운영 데이터를 관리할 수 있으므로 VM의 SSH 키와 환경 파일 권한을 지키세요.

### 업데이트와 백업

Git으로 직접 설치한 경우 VM에서 저장소 폴더로 이동해 아래 명령을 실행합니다. Windows ZIP 설치 경로에는 Git 기록이 없으므로 `git pull`을 실행할 수 없습니다. ZIP 버전을 바꿀 때는 먼저 볼륨과 환경 파일을 백업하고, 새 버전을 별도 폴더에 풀어 기존 환경 파일을 권한 600으로 복원한 뒤 같은 Compose 프로젝트 이름(`deploy`)으로 `--resume`을 실행하세요. 두 버전을 동시에 실행하지 마세요.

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
curl --fail https://YOUR_DOMAIN/ready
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
