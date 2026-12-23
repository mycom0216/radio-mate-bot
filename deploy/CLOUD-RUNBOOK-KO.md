# 라디오메이트 클라우드 운영 절차

## 1. 설치 전

이 설치본은 새 VM에 빈 DB를 만듭니다. 설치 전과 사전 검사 중에는 기존 PC를 그대로 운영합니다.
VM을 아직 만들지 않았다면 클라우드에서 봇이 동작하지 않습니다. 서버 PC를 끌 수 있는 시점은 아래 전환 검사를 모두 마친 뒤입니다.

- [Oracle 무료 범위](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm)와 현재 사용량을 대조합니다. Ubuntu 24.04 ARM64, A1 1 OCPU, 6 GB, 부팅 디스크 약 50 GB를 예로 듭니다. 무료 표시, 리전 용량, 유휴 회수 가능성을 확인하고 결제 전환은 하지 않습니다.
- 소유한 DNS 이름과 VM 공인 IP를 연결합니다. TCP 80과 443만 웹용으로 열고 SSH는 운영자 IP로 제한합니다. 4310은 컨테이너 내부에서만 사용합니다.
- 기존 주소를 유지한 채 Spoon 앱에 새 HTTPS 주소의 /oauth/callback 등록 가능 여부를 확인합니다. 기존 콜백을 제거해야 하는 상황이면 방송이 끝날 때까지 보류합니다.
- ZIP을 풀고 Windows에서 Install-RadioMate.exe를 실행합니다. SSH 대상이 본인 VM인지 먼저 대조합니다. 비밀값은 서버의 설치 프롬프트에만 입력합니다. 계정 데이터나 키를 게시하거나 채팅으로 보내지 않습니다.

## 2. PC 운영과 분리해 확인하기

공개 주소로 접속하면 Caddy가 HTTPS를 처리하고 내부 스튜디오에 전달합니다. DB는 studio-data 볼륨에 둡니다. 같은 볼륨을 두 인스턴스에서 열지 않습니다.

| 확인 경로 | 통과 기준 | 실패 시 |
|---|---|---|
| /health | HTTP 200, ok=true | 컨테이너 상태와 로그 확인 |
| /ready | HTTP 200, ready=true | 운영 모드, 설정과 DB 확인 |
| /start | 연결 화면 표시 | DNS, 인증서와 프록시 확인 |
| 별도 테스트 DJ | PC에 연결하지 않은 계정에서 명령 1회에 답장 1회 | 동의, 매니저 권한과 이벤트 수신 확인 |

설정 오류 시 cloud-start.mjs는 설정 이름만 출력합니다. 시작 45초 후 로컬 /health에 첫 요청을 보냅니다. 검사 후 15초를 기다리며 3회 연속 실패하면 자식에 종료 신호를 보냅니다. 7초 후에도 남아 있으면 해당 자식만 강제 종료합니다. 컨테이너의 재기동은 Docker 정책에 맡깁니다. DB나 외부 서비스 장애는 이 검사만으로 복구되지 않습니다.

## 3. 방송 종료 후 선택적으로 전환하기

1. 전환 전 기존 PC 백업과 복원 가능 여부를 확인합니다. 이 패키지에는 기존 DB, 음성, 포인트, 채팅이나 계정 승인이 들어 있지 않습니다. 기존 기록 유지가 필수라면 별도 이관 검증을 마칠 때까지 전환을 보류합니다.
2. 이전할 DJ에 한해 중복 실행을 막습니다. PC가 자동으로 재접속하는 상태에서 같은 계정을 새 서버에 연결하지 않습니다. 기존 운영을 유지하는 동안에는 별도 테스트 DJ만 사용합니다.
3. 새 주소에서 각 DJ가 직접 동의합니다. 방송 연결, 예시 명령 응답, 재시작 후 설정 보존을 확인합니다. 실제 화면 캡처와 OBS는 현장 기기가 여전히 필요합니다.
4. 문제가 있으면 먼저 새 서버를 중지하고 기존 PC의 승인 상태를 확인합니다. 필요하면 재동의를 받습니다. 양쪽 기록은 자동으로 합쳐지지 않습니다.

## 4. VM에서 상태 확인과 복구

설치 폴더에서 아래 명령을 실행합니다. 로그에는 민감한 정보가 있을 수 있으니 공개 공유하지 마세요.

```sh
cd ~/radiomate-cloud
sudo docker compose --env-file deploy/https.env -f deploy/compose.https.yaml ps
sudo docker compose --env-file deploy/https.env -f deploy/compose.https.yaml logs --tail 50 studio
sudo docker compose --env-file deploy/https.env -f deploy/compose.https.yaml exec -T studio node --input-type=module - < deploy/verify-cloud.mjs
```

기존 키를 유지한 채 설치를 재시도하려면 bash deploy/oracle-free-setup.sh --resume 을 사용합니다. 볼륨 삭제 명령을 쓰지 마세요. VM 자체가 회수되면 같은 VM의 볼륨과 백업도 잃을 수 있습니다. 전체 백업과 복원 키는 별도 안전한 장소에 분리 보관하세요.
