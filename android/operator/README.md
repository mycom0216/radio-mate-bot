# RadioMate 운영자 APK

운영자 한 명이 직접 관리하는 휴대폰에서 기존 DJ 여러 명의 방송을 처리합니다. 설치와 이전은 [사용자 안내](../../device/PHONE-README.md)를 참고하세요. `net.radiomate.operator`는 기존 웹 관리 앱 `:app`과 별개의 앱입니다. 운영자용 이전 자료는 DJ에게 배포하지 마세요.

## 실행 구조와 한계

- 앱의 **봇 시작**으로만 포그라운드 서비스를 시작합니다. Android 14 이상에서는 `specialUse` 유형으로 진행 중인 방송 이벤트 스트림과 실시간 응답 목적을 명시합니다. 알림을 허용하면 알림에서도 중지할 수 있습니다. 실행 중 화면을 켜지 않는 CPU 잠금을 유지하며 배터리 사용량이 늘 수 있습니다.
- 휴대폰이 인터넷으로 Spoon 서버에 직접 연결합니다. PC 웹 서버, 중계 서비스, 터널, Termux 앱은 필요 없습니다. 방별 토큰 갱신과 이벤트 재연결은 기존 `tools/device-runtime.mjs`가 처리합니다. 인증이 만료·철회되면 재동의가 필요할 수 있습니다.
- 절전, 네트워크 상태, 제조사 정책에 따라 연결이 중단될 수 있습니다. 강제 종료·재부팅 뒤에는 다시 시작해야 합니다. 웹 대시보드, 신규 OAuth 동의, 브라우저 프로필 변경, 웹 음성 접수 및 플레이어는 지원하지 않습니다.
- `RadioMate.rmphone`은 암호화된 설정과 백업 두 항목만 포함합니다. 가져오면 앱 전용 자동 백업 제외 폴더에 복원합니다. 운영 설정과 DB가 기기 내부에 저장되므로 화면 잠금을 사용하세요. 최초 이전 파일은 이후 변경을 반영하지 않습니다. 앱 삭제·데이터 지우기 전에 이 점을 확인하세요. 이 버전은 휴대폰에서 다시 내보내거나 기존 자료를 덮어쓰지 않습니다.
- 엔진은 APK가 포함한 JS 모듈과 설치 관리자가 설치한 네이티브 실행 파일만 사용합니다. 별도 셸이나 패키지 관리자를 실행하지 않습니다. Node.js와 의존 라이브러리는 Termux 프로젝트의 Android용 빌드를 사용합니다. [버전과 SHA-256](runtime-lock.json) 및 [출처와 고지](src/main/assets/notices/SOURCES.txt)를 확인하세요. 실행 중 외부에서 프로그램을 다운로드하지 않습니다.

## 로컬 빌드

깨끗한 Git 체크아웃, Python 3.14 이상, Node.js 24 이상, JDK 21, Android SDK 36과 Build Tools 36.0.0이 필요합니다. 저장소 루트에서 실행하세요. Windows에서는 Gradle 명령을 `gradlew.bat`로 실행합니다.

```sh
python tools/build-phone-pc-kit.py RadioMate-Phone-PC.zip
python tools/build-operator.py
cd android
./gradlew :operator:assembleRelease :operator:lintRelease
```

빌더는 기본적으로 Git HEAD의 모듈을 사용합니다. 미커밋 코드 검증에만 `--staged`를 사용하세요. 첫 실행 시 `runtime-lock.json`에 고정한 Android 패키지를 받아 해시와 ELF 아키텍처를 확인합니다. 원격 저장소에서 이전 버전이 사라질 수 있으므로 검증된 `--cache` 폴더를 보관하세요. 개인 파일과 인증 정보를 `generated`나 `src`에 넣지 마세요.

`operator/build/outputs/apk/release/operator-release-unsigned.apk`를 SDK의 `zipalign -P 16 -f 4`로 정렬하고 본인 키로 `apksigner sign` 후 `apksigner verify --verbose --print-certs`로 검증하세요. 키와 암호는 저장소에 올리지 마세요. 업데이트할 때는 동일한 키와 더 큰 versionCode가 필요합니다. 앱은 Android 9 이상 64비트 arm64-v8a와 x86_64를 대상으로 합니다.

## 격리된 검증

저장소 루트에서 `npm test`를 실행합니다. 아래 계측 시험에는 사용자 자료가 없는 새 Android 에뮬레이터 한 대를 사용하세요. 디버그 패키지는 운영자 앱과 저장소가 분리되며, 시험은 기존 자료가 있으면 중단합니다. 파일명과 이전 코드가 고정된 시험 데이터는 테스트 APK에만 넣습니다.

```sh
cd android
./gradlew :operator:assembleDebug :operator:assembleDebugAndroidTest :operator:lintDebug
adb -s SERIAL install -t operator/build/outputs/apk/debug/operator-debug.apk
adb -s SERIAL install -t operator/build/outputs/apk/androidTest/debug/operator-debug-androidTest.apk
adb -s SERIAL shell am instrument -w -r net.radiomate.operator.testbuild.test/net.radiomate.operator.OperatorChecks
```

SERIAL은 시험용 에뮬레이터의 고유 번호로 바꾸세요. 결과에 `OperatorChecks OK`가 있어야 합니다. 기본 시험은 실제 로그인 없이 기기 점검, 잘못된 코드 거부, 두 개의 모의 방송 가져오기와 재열기, 중복 거부, 화면 종료 후 서비스 유지와 중지를 검사합니다. 선택 인자 `-e https yes`를 `-r` 뒤에 추가하면 인증 없이 Spoon 한국 공개 호스트 루트에 HEAD 요청을 한 번 보냅니다. 응답 성공은 계정 권한 검증과 별개입니다.

[Android 포그라운드 서비스 유형](https://developer.android.com/develop/background-work/services/fgs/service-types)과 [절전 모드 제약](https://developer.android.com/training/monitoring-device-state/doze-standby)도 참고하세요.
