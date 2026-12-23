# RadioMate 기기 단독 실행

운영자의 안드로이드폰 한 대 또는 Linux 기기 한 대가 기존에 승인된 여러 DJ의 방송을 직접 처리합니다. PC는 최초 자료 전송 때만 사용합니다. 실행 중에는 선택한 기기가 켜져 있고 인터넷으로 Spoon에 접속할 수 있어야 합니다. 이 기기에서 웹 서버를 열지 않으며 클라우드 가입, 도메인, 터널, 포트 개방이 필요 없습니다.

이 ZIP은 운영자 전용 프로그램입니다. 기존 DJ의 방송 기록과 로그인 정보는 포함되어 있지 않습니다. 운영자 이외의 DJ에게 이전 폴더나 코드를 보내면 안 됩니다. 다른 기기에서 저장된 동의를 사용할 권한이 있는지 먼저 확인하세요.

## 1. 프로그램을 먼저 준비하세요

- Windows에서는 Node.js 24 이상이 필요합니다. ZIP을 클라우드 동기화 대상이 아닌 본인 전용 폴더에 풉니다.
- 안드로이드에서는 Termux를 공식 안내에 따라 설치합니다. 기존 RadioMate WebView 앱과 별개의 실행 방식입니다. https://github.com/termux/termux-app#installation
- 휴대폰의 Download 폴더로 원본 ZIP을 복사하세요. 아래 명령은 ZIP의 이름을 RadioMate-Device.zip으로 유지한 경우입니다.
- Termux에서 아래를 한 줄씩 실행합니다. 저장소 접근을 요청하면 내용을 확인하세요. 앱과 패키지 다운로드에는 인터넷 연결과 데이터 사용이 필요합니다.

```sh
pkg install nodejs-lts unzip
termux-setup-storage
mkdir -m 700 "$HOME/radiomate" && cd "$HOME/radiomate"
unzip -n "$HOME/storage/downloads/RadioMate-Device.zip"
bash run.sh --check
```

폴더가 이미 있다면 새 빈 폴더를 사용하세요. 기본 실행 환경 확인이 완료되어야 다음 단계로 진행할 수 있습니다. 지원되는 Node.js에는 node:sqlite가 있어야 합니다. 공유 다운로드 폴더에서는 복원하거나 실행하지 마세요.

개인 Linux 기기는 Node.js 24 이상과 Bash가 필요합니다. 관리자가 아닌 본인 사용자 계정의 비공개 로컬 폴더에 압축을 풀고 그 폴더에서 bash run.sh --check 를 실행하세요. Android 전용 명령은 생략하세요.

## 2. PC에서 방송이 끝난 뒤에만 이전하세요

1. 원래 운영 폴더는 deploy/temporary.env와 tools 폴더가 있는 기존 radio-mate-bot입니다. GitHub에서 새로 내려받은 소스에는 실제 동의 정보가 없습니다.
2. 기존 데이터를 안전하게 백업하세요. 자동 실행을 사용 중이면 원래 운영 폴더에서 아래 명령으로 기존 PC 서버와 자동 시작을 중지하세요. 예약 작업 또는 시작프로그램 등록이 해제되며 현재 방송에 영향을 줍니다. 일반 터미널에서 직접 시작한 경우에는 해당 터미널에서 Ctrl+C로 종료하세요.

```sh
node tools/install-automation.mjs remove
```

3. 서버가 종료된 후 압축을 푼 폴더의 PC-Export.cmd를 실행합니다. 기존 radio-mate-bot 폴더를 창으로 끌어 놓고 Enter를 누릅니다. 이전할 방송 수와 용도를 확인하고 YES를 입력합니다. 실행 중인 서버나 잘못된 설정이 감지되면 중단합니다. 강제로 잠금을 지우지 마세요.
4. 생성된 RadioMate.rmdevice 폴더 안의 두 파일을 USB 등으로 본인 휴대폰의 Download/RadioMate.rmdevice 폴더에 복사하세요. 전송 파일은 암호화되어 있습니다. 표시된 이전 코드는 별도로 직접 입력하고 로그나 스크린샷에 보관하지 마세요. 코드와 파일을 모두 가지면 복원이 가능하며 코드는 재사용될 수 있습니다.
5. PC의 원본은 그대로 두고, 같은 계정의 봇을 양쪽에서 동시에 실행하지 마세요.

## 3. 기기에서 복원 및 실행

Termux에서 아래를 실행하고 PC에서 확인한 이전 코드를 입력하세요. 입력한 글자는 화면에 보이지 않습니다.

```sh
cd "$HOME/radiomate"
bash run.sh import "$HOME/storage/downloads/RadioMate.rmdevice"
bash run.sh check
bash run.sh start
```

Linux는 import 뒤에 본인이 복사한 이전 폴더 경로를 지정합니다. check는 저장된 동의 정보와 설정을 로컬에서 검사합니다. start 실행 후 방송 연결 또는 방송 대기 상태를 확인하세요. 이미 실행한 기기에서는 다음부터 프로그램 폴더에서 bash run.sh 만 실행하면 됩니다. Ctrl+C로 종료하면 기기의 연결만 중단됩니다.

실제 방송에서 각 DJ가 !내정보 생성, !출석 등을 확인하세요. PC를 끄고 해당 방송에서 명령을 다시 확인하세요. 연결 끊김, 권한 철회, 만료 또는 재동의 필요가 표시될 수 있습니다. 일단 설정과 실제 방송이 확인되면 공유 저장소와 이동식 매체에 남은 이전 사본을 직접 정리하세요.

## 4. 제한 및 백업

- 기기 잠금과 배터리 절약 설정 등으로 Android가 인터넷이나 실행을 중지할 수 있습니다. 장시간 방송 시 전원과 네트워크를 유지하고 Termux 세션을 종료하지 마세요. 재부팅 시 앱을 열고 다시 시작하세요. https://developer.android.com/training/monitoring-device-state/doze-standby
- 웹 대시보드, 웹 음성 접수, 웹 플레이어, 외부 유료 AI, 기존 PC 브라우저의 OBS·프로필 연동은 기기 모드에서 제공되지 않습니다. 신규 DJ 추가와 동의 갱신에는 기존에 승인된 Spoon OAuth 연결 절차가 필요합니다.
- 복원 후 로그인 키와 DB는 프로그램 아래 device-state에 있습니다. 이 폴더나 사용한 프로그램 폴더 전체를 공유하지 마세요. 원래 DB와 음성 카드는 백업 대상이며 캡처 이미지, 프로필 연동 파일, 터널 키, 기타 외부 서비스 키는 이전하지 않습니다. 백업 형식은 압축 전 JSON 512 MiB 한도이고 임시 공간과 메모리가 필요합니다.
- 기기에서 방송을 진행하면 포인트와 갱신 토큰이 바뀝니다. 기존 PC 사본과 자동으로 합쳐지지 않습니다. 구버전 DB로 재시작하지 마세요. 종료 후 아래와 같이 새 암호화 폴더를 만들어 기기 간 복원할 수 있습니다. 이전 실행 폴더는 백업하고, 새 폴더에 압축을 풀어 복원하세요.

```sh
bash run.sh export-local "$HOME/RadioMate-backup.rmdevice"
```

기기 자체가 꺼지거나 인터넷이 끊기면 그동안은 채팅에 응답할 수 없습니다. 운영자가 꺼도 되는 것은 기존 PC입니다.
