# Public HTTPS deployment

## PC를 계속 켜두지 않는 Render 호스팅

이 앱은 웹 화면만 정적으로 올리는 사이트가 아닙니다. DJ가 동의한 방송마다 공식 Spoon 이벤트 스트림을 계속 연결하고 SQLite에 설정·상태를 저장하는 Node 서버가 필요합니다. Render Blueprint를 쓰면 Render가 서버를 실행하므로 운영 PC 전원이 꺼져도 사이트와 봇 연결이 유지됩니다.

1. Render 계정의 [Blueprint 생성 화면](https://dashboard.render.com/blueprints/new)에서 `mycom0216/radio-mate-bot` 저장소의 `main` 브랜치를 연결하고 `render.yaml`을 적용합니다. Blueprint는 싱가포르 리전, HTTPS 웹 서비스, `/app/data` 영구 디스크, `/health` 상태 확인을 설정합니다.
2. 비밀값 입력 화면에서 `TOKEN_KEY`, `SPOON_CLIENT_ID`, `SPOON_CLIENT_SECRET`을 입력합니다. `TOKEN_KEY`는 PowerShell에서 `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`로 새로 만들 수 있습니다. 64자리 값을 Render 화면에만 붙여 넣으세요. 이 키는 DB의 DJ 토큰 암호화와 전체 백업에 필요하며 GitHub나 채팅에 올리지 않습니다.
3. 첫 배포가 끝나 Render가 알려 준 HTTPS 사이트 주소를 확인합니다. Spoon Developers 앱의 Redirect URI에 정확히 `https://<Render가-발급한-주소>/oauth/callback`을 등록하고 앱 승인을 마칩니다. 주소의 끝 `/`는 붙이지 않습니다. Blueprint가 같은 주소를 `PUBLIC_URL`로 자동 설정합니다.
4. DJ마다 사이트에서 자신의 Spoon 계정으로 로그인해 앱 연결을 승인합니다. DJ별 동의 토큰이 해당 방송에 연결되는 구조라서 URL 접속만으로 동의 절차를 건너뛸 수는 없습니다. 운영 주소를 공유하면 여러 DJ가 각자 연결할 수 있습니다.

Render 무료 웹 서비스는 유휴 시 잠들고 영구 디스크를 지원하지 않으므로 이 봇의 상시 방송 연결에 적합하지 않습니다. Blueprint는 상시 실행되는 유료 `0.5c-512mb` 서비스와 2GB 디스크를 시작값으로 씁니다. 현재 가격은 [Render 가격표](https://render.com/pricing)에서 확인하세요. 디스크가 붙은 SQLite 서비스는 단일 인스턴스로 운영되며, 이 설정만으로 동시 방송 수나 이용자 수를 보장하지 않습니다. 메모리·CPU 사용량을 확인해 필요한 경우 서비스 등급을 올리세요.

클라우드로 처음 옮기면 PC의 `data/` 폴더와 기존 Spoon 동의 상태를 자동으로 복사하지 않습니다. 새 클라우드 DB가 만들어지므로 DJ가 새 주소에서 다시 동의해야 합니다. Spoon 토큰은 DB 안에서 AES-256-GCM으로 암호화하지만, Render 운영 계정과 `TOKEN_KEY`를 관리하는 사람은 운영 데이터를 관리할 수 있습니다. 배포 후에는 Render 계정 보호와 키 보관을 직접 관리하세요.

한 번 배포해 주소를 만들면 이후 DJ는 그 웹 주소만 브라우저에서 열면 됩니다. Render 계정 연결, Spoon 개발자 앱 승인, 최초 비밀값 설정은 서비스 운영자가 한 번 진행해야 합니다.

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
