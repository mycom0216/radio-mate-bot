# 개인 PC를 꺼도 스푼 채팅 봇 운영하기

클라우드에서 Node 서버 한 개가 웹 화면과 스푼 이벤트 수신을 함께 처리합니다. PC 터널은 필요 없습니다. 이 구성에는 **유료 Render 웹 서비스와 5GB 영구 디스크**가 필요합니다. 생성 전에 대시보드의 비용을 확인하세요. 배포·점검·외부 장애 중에는 연결이 끊길 수 있습니다.

## 먼저 기존 PC에서 확인할 사항

- 기존 DJ 설정·포인트가 필요하면 먼저 백업하세요. 새 디스크는 비어 있고 PC DB는 자동으로 복사되지 않습니다.
- 같은 앱과 계정으로 서버 두 대를 동시에 운영하면 중복 연결로 한쪽이 멈출 수 있습니다. PC 자동 실행을 사용했다면 프로젝트에서 `node tools/install-automation.mjs remove`로 해제하고 서버 종료를 확인하세요.
- 전체 백업 예시로 실제 운영 폴더가 data이고 기존 키가 .env에 있다면 `node --env-file=.env backup.mjs backup data before-cloud.rmbak`을 실행합니다. 다른 운영 폴더·환경 파일을 쓰면 경로를 바꿔야 합니다. 원본과 키를 별도로 안전하게 보관하세요.

## 배포

1. [Render 대시보드](https://dashboard.render.com/)에서 New → Blueprint를 선택하고 GitHub의 이 저장소에서 render.yaml이 있는 브랜치를 연결합니다. 기존 유료 서비스를 변경하지 않도록 생성 예정 항목을 확인하세요.
2. 스푼 개발자 앱의 SPOON_CLIENT_ID, SPOON_CLIENT_SECRET과 서버의 TOKEN_KEY를 입력합니다. 기존 백업 복구에는 **원래 키**가 필요합니다. 신규 설치에만 로컬에서 `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`로 키를 한 번 생성합니다. 키와 백업 파일은 채팅이나 Git에 올리지 마세요.
3. 한국 지역, 싱가포르 서버 1개, /var/data 디스크와 요금을 확인한 뒤 배포합니다. 기본 주소는 RENDER_EXTERNAL_URL에서 가져옵니다. 자체 도메인은 HTTPS 연결 후 PUBLIC_URL에 경로 없이 등록합니다. 추가 API 키나 별도 권한 설정은 필요한 것만 옮깁니다.
4. 실제 발급된 주소가 https://example.onrender.com 이라면 스푼 개발자 앱에 `https://example.onrender.com/oauth/callback`을 등록합니다. 개인 봇 앱을 따로 등록한 DJ도 해당 앱의 콜백을 확인하세요.
5. 새로 시작할 때는 휴대폰에서 새 주소의 `/start`를 열고 DJ 계정으로 동의합니다. 방송을 켜고 관리 화면에서 연결 상태와 실제 채팅 명령 응답을 확인하세요. 기존 PC 터널 링크 대신 새 주소를 공유하세요.

## 기존 전체 백업을 복원할 때

새 DJ를 연결하기 전, 빈 서비스에서만 진행하세요. 기존 자료가 있는 서비스라면 덮어쓰지 마세요. [Render 디스크 안내](https://render.com/docs/disks)에 따라 암호화한 백업을 SCP로 /var/data/before-cloud.rmbak 에 전송합니다. 서버 셸에서 아래 명령으로 별도 폴더에 복구하세요.

```sh
cd /app
node backup.mjs restore /var/data/before-cloud.rmbak /var/data/restored &&
chown -R node:node /var/data/restored
```

복원 결과와 권한을 확인한 다음 서버가 같은 DB를 열지 않은 상태에서 전환해야 합니다. 이 구성에서는 서비스 환경에 `STUDIO_RESTORE=1`을 설정하고 재배포하면 시작 시 기존 studio 폴더 대신 restored 폴더를 사용합니다. 원래 폴더는 보존됩니다. 복구 폴더가 없으면 시작을 거부합니다. 운영 전환 후 이 설정을 유지하세요. 문제가 있으면 서비스를 중지한 뒤 기존 백업과 PC 설정으로 돌아가세요. 이후 변경한 자료는 두 폴더 사이에서 동기화되지 않습니다.

## 운용 확인

- `/health`는 HTTP 응답, `/ready`는 필수 설정 존재와 SQLite 조회를 확인합니다. 둘 다 200이어도 스푼 자격증명 유효성이나 방송 입장을 보장하지 않습니다.
- 방송을 켠 채 PC를 끄고 휴대폰에서 명령을 보냅니다. 서비스 재시작 뒤 같은 DJ의 설정과 응답이 유지되는지도 확인하세요. 재동의 안내가 나오면 /start에서 다시 연결합니다.
- 배포 중에는 단일 디스크를 공유할 수 없어 잠깐 멈춥니다. 자동 코드 배포를 껐으므로 방송이 끝난 뒤 수동 배포하세요. 음성과 백업이 늘면 디스크 여유를 확인하고 외부에도 백업을 보관하세요.
- OBS, 브라우저 음성 재생, 화면 캡처 등은 해당 기기에서 켜 둬야 합니다. 서버 쪽 채팅 응답과 별개입니다.

[Blueprint 사양](https://render.com/docs/blueprint-spec) · [기본 환경 변수](https://render.com/docs/environment-variables)
