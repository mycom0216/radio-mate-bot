# PC에서 Railway로 운영 서버 이전

현재 주소를 제공하는 Cloudflare Worker와 Spoon의 OAuth 콜백 주소를 유지하고, 그 뒤의 실행 서버만 교체한다. GitHub에서 코드를 가져오는 것만으로는 데이터가 이전되지 않는다.

## 1. 요금과 용량 확인

- [Free 요금제와 체험 기간](https://docs.railway.com/pricing/free-plan)을 확인하고, 무료 워크스페이스에서만 진행한다. 카드, 충전, 유료 전환 없이 월 사용량 범위 안에서 운영한다. 체험 만료시 Free 전환과 재배포가 필요한지 콘솔에서 확인한다.
- Free는 외부 통신이 없는 동안 절전 후 요청이 오면 깨어난다. 방송 대기 중인 봇의 실제 Spoon 통신과 무관하게 무중단이 보장되지는 않는다. 사용량 한도 소진 시 중단될 수 있다.
- [영구 볼륨](https://docs.railway.com/volumes) 하나를 `/app/data`에 연결한다. 이전할 DB, 파일, 신규 캡처, WAL, 백업을 감당할 여유를 확인한다. 앱 복제본은 하나만 사용한다.
- Railway 빌더는 Dockerfile의 VOLUME 명령을 거부한다. 일반 Docker로도 배포할 때는 `-v radiomate:/app/data`처럼 직접 영구 볼륨을 연결한다. 기존 Docker 사용자는 컨테이너 교체 전에 기존 볼륨 이름을 확인하고 같은 볼륨을 연결한다.
- 배포할 커밋을 고정한다. 운영 원본과 데이터를 모두 검증하기 전에는 자동 배포와 이전 PC의 자동 재실행을 동시에 켜지 않는다.

## 2. PC에서 사전 검사

Node 24 이상에서 아래 명령을 실행한다. 출력 경로는 저장소와 운영 데이터 폴더 밖에 있는 사용자 전용 폴더로 지정한다. 설정 파일의 DATA_DIR은 절대 경로여야 한다.

```sh
node tools/prepare-railway.mjs --preview /private/production.env /private/check.rmmove
```

온라인 점검은 SQLite의 백업 API로 DB를 읽고, 서버 잠금과 SQLite 임시 파일을 제외한 나머지 파일의 해시를 대조한다. 음성, 캡처, 프로필 연결 설정, 기존 백업을 포함한다. 사전 점검본은 운영으로 전환할 수 없다. 생성된 폴더는 민감한 데이터가 있으므로 Git, 빌드 컨텍스트, 공개 링크로 전달하지 않는다.

## 3. 최종 이전

1. 원본을 별도로 백업한다. 기존 관리자의 자동 재실행을 막고 PC 서버를 정상 종료한다. 이전 도구도 원본의 서버 잠금을 확인한다.
2. 같은 명령을 `--offline`과 새 경로 `/private/final.rmmove`로 실행한다. 성공 결과의 `manifestSha256`을 따로 보관한다. 실패한 이전본은 사용하지 않는다.
3. [Railway CLI](https://docs.railway.com/cli/volume)에서 대상 프로젝트·환경·서비스와 빈 볼륨을 대조한 뒤 아래처럼 전송한다. 기존 데이터를 덮어쓰지 않는다.

```sh
railway volume files list /
railway volume files upload /private/final.rmmove /incoming
railway volume files list /incoming
```

`/incoming` 바로 아래에 `manifest.json`과 `data/studio.sqlite`가 있어야 한다. 이 경로는 볼륨 루트 기준이다.

## 4. 점검 후 가동

- 저장소의 Dockerfile은 Railway 환경에서 자동으로 `node railway-start.mjs`를 실행한다. 서비스 설정에서 별도 시작 명령은 비우고 HTTP 점검 경로는 `/health`, 제한 시간은 180초, 재시작 조건은 실패 시 최대 10회로 설정한다. [Railway의 구성 방식 변경 안내](https://docs.railway.com/infrastructure-as-code)를 참고한다.
- root 소유 볼륨을 사용하는 경우 `RAILWAY_RUN_UID=0`을 설정한다. 시작 도구는 볼륨 안의 전용 폴더 소유권을 조정한 뒤 Node 사용자로 권한을 낮춘다.
- Railway 비밀 변수에 기존 `PUBLIC_URL`, `TOKEN_KEY`, `SPOON_CLIENT_ID`, `SPOON_CLIENT_SECRET`, `SPOON_REGION`과 사용 중인 외부 서비스 설정을 그대로 전달한다. PC용 경로, HOST, PORT는 복사하지 않는다. 토큰 키를 재발급하면 기존 데이터가 열리지 않는다.
- `NODE_ENV=production`, `PUBLIC_DEMO=false`, `RADIOMATE_MODE=check`, `RADIOMATE_MANIFEST_SHA256`을 설정한다. `RADIOMATE_PROXY_KEY`에는 다른 모든 키와 독립적인 32바이트 난수를 소문자 64자리 hex로 등록한다. 비밀값은 명령 인수, 로그, 이 문서에 기록하지 않는다.
- 점검 단계에서 `/health`는 확인된 상태만 반환하고 `/ready`는 503이어야 한다. 이 단계에서는 봇과 정리 작업이 실행되지 않는다. 주소, 계정 설정, 모든 파일의 해시, DB 무결성 및 인증 정보 복호화 실패 시 프로세스는 시작하지 않는다.
- 최종본 검증 후 `RADIOMATE_MODE=live`로 바꿔 배포한다. 첫 시작 시 같은 볼륨에서 `incoming`을 `live`로 변경한다. 이후 재시작은 최신 데이터를 사용한다. `incoming`과 `live`가 함께 있으면 덮어쓰지 않고 멈춘다. 원본 주소의 `/ready`가 200이고 직접 호출한 `/start`가 403인지 확인한다.

## 5. 기존 접속 주소 연결

기존 Worker 프로젝트에서 `deploy/gateway-worker.mjs`의 코드를 사용한다. 기존 D1과 ROUTER_KEY를 유지하고 같은 `RADIOMATE_PROXY_KEY`를 비밀 변수로 넣은 뒤 `RAILWAY_ORIGIN`에 검증한 서비스의 전체 HTTPS 주소만 지정한다. 예를 들어 `https://studio-example.up.railway.app` 형식이며 끝에 슬래시가 없다. 이 설정이 있으면 PC 관리자의 경로 갱신을 거부하고 예전 PC로 자동 복귀하지 않는다.

PC를 중지한 상태로 기존 주소에서 `/ready`, `/start`, `/api/session`, OAuth 콜백, 확장 파일, 음악을 확인한다. 재시작 후에도 확인한다. 최초 전환을 취소하려면 새 서버를 먼저 멈춘다. 새 쓰기가 있었다면 최신 데이터를 회수하고 원본과 대조해 복구한 뒤에만 PC를 다시 가동한다. Worker의 `RAILWAY_ORIGIN` 변수는 빈 문자열을 넣지 말고 제거한다. 해당 Railway 도메인을 해제하기 전에는 반드시 연결을 먼저 해제한다.

### 스푼 연결이 만료된 DJ

1. 기존 주소의 `/start`를 열고 **스푼 계정으로 연결하기**를 누른다. 이미 로그인한 경우 **스푼 계정으로 다시 동의하기**를 누른다.
2. 이전과 같은 방송 계정으로 권한에 동의한다. 같은 스푼 사용자 ID로 돌아오면 기존 방을 사용하고 새 인증 정보로 연결한다.
3. 방송 시작 후 연결 상태와 응답을 확인한다. 음악과 음성 안내는 재생 버튼을 누른 기기에서 나온다.

저장된 토큰을 읽을 수 있어도 스푼에서 해당 토큰을 거절할 수 있다. [스푼 토큰 문서](https://developers.spooncast.net/docs/api-reference/tokens)에 따라 갱신 시 `invalid_grant`가 오면 자동 재시도를 멈추고 재동의를 안내한다. 운영자는 DJ에게 비밀번호나 토큰을 요청하지 않는다.

## 6. 무료 운영 중 절전과 장애 대응

[Railway Free](https://docs.railway.com/pricing/free-plan)는 외부 통신이 5~10분 없으면 절전 상태로 들어간다. 요청이 오면 다시 시작하지만, 월 사용량을 다 쓰면 다음 주기까지 중단될 수 있다. 방송 대기와 진행 중에는 유효한 스푼 인증으로 이벤트를 조회한다. [재시작 설정](https://docs.railway.com/deployments/restart-policy)은 실패 시 최대 10회다. [영구 볼륨이 있는 서비스](https://docs.railway.com/deployments/healthchecks)는 재배포 중 일시 중단될 수 있다.

고정 주소의 Worker는 공개 시작 화면과 음성 안내, 음악을 직접 제공한다. 실제 연결 상태는 브라우저가 `/api/session`으로 조회한다. Worker는 원본 연결 실패나 HTTP 502·503·504가 발생하면 쿼리 없는 GET `/`, `/api/session`, `/api/connect-status`만 최대 세 번 더 시도한다. 인증 코드 교환, 방송 명령, 쓰기 요청은 반복하지 않는다. 서버가 정상적으로 돌아오기 전에는 로그인과 봇 응답을 이용할 수 없다.

시작 화면이나 게이트웨이가 바뀌면 아래 명령으로 공개 파일을 포함한 Worker를 다시 만든 뒤 기존 Sites 프로젝트에 게시한다. 기존 비밀 변수와 D1 연결은 유지한다.

```sh
node --test test/gateway.test.mjs test/start-gateway.test.mjs
node tools/build-start-gateway.mjs /path/to/site/worker/index.js
```

게시 후 `/start` 응답의 `X-RadioMate-Source: edge`는 공개 화면 전달만 확인한다. 실제 DB와 설정은 `/ready`, 계정 연결은 DJ가 직접 로그인한 후 확인한다. 공개 화면만 열리는 상태를 봇 정상 작동으로 판단하지 않는다.

## 등록 DJ 집계 확인

운영 서버를 먼저 배포한 후 고정 주소의 `GET /api/public/member-summary`를 확인한다.
응답은 집계 성공 여부(`available`), 등록 DJ 계정 수(`registeredDjs`), 서버 집계 시각(`checkedAt`, Unix 밀리초)만 포함한다.
게이트웨이는 기존 서버 인증을 사용한다. 운영자 토큰이나 개인 정보 목록은 사용하지 않는다.

스푼 로그인에서 확인한 고유 userId 하나가 운영 SQLite의 rooms 기본 키 하나에 해당한다.
동일 계정 재동의와 여러 기기 로그인은 중복 집계하지 않는다. 연결 해제는 등록을 유지하며 계정 삭제는 등록을 제거한다.
별도 DB에서 동작하는 체험, 로컬 demo, 청취자, 빈 키는 제외한다. 현재 방송 중인 인원 또는 실명 기준 인원과는 다르다.
화면을 열거나 새로고침을 누르면 다시 조회한다. 조회 실패 시 0 대신 대시를 표시한다.
로컬 검증은 `npm test`로 실행하고, 게이트웨이 빌드는 `node tools/build-start-gateway.mjs <출력 파일>`로 생성한다.
