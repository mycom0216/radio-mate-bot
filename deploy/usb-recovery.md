# 라디오메이트봇 복구 안내

## PC를 초기화하기 전

운영 서버와 데이터는 Railway 영구 볼륨에 있고 고정 주소는 별도의 Sites 게이트웨이가 제공한다. PC를 초기화해도 운영 서버를 재설치할 필요가 없다. 새 PC에서 예전 서버나 터널 자동 실행을 켜지 않는다. 두 서버가 같은 DJ 계정에 접속하면 방송 수신이 끊길 수 있다.

1. Railway에 로그인할 수 있는 계정과 2단계 인증 수단을 확인한다. GitHub와 고정 주소를 관리하는 ChatGPT 계정의 복구 수단도 확인한다.
2. USB의 암호화 파일과 별도 복구 키 파일을 서로 다른 안전한 장소에 보관한다. 복구 키 파일이 없어도 **백업을 만들 때의 Railway TOKEN_KEY**로 복호화할 수 있다. 키를 바꾸거나 프로젝트를 삭제하기 전에 별도 키를 확보한다.
3. 초기화 전에 USB를 안전하게 꺼내고 물리적으로 분리한다. 이 백업은 라디오메이트봇에만 해당한다.

## USB를 읽는 방법

Windows에서 Node.js 24 이상을 설치한다. 암호화 파일과 함께 있는 `restore-usb.mjs`는 인터넷에 접속하지 않는다. GitHub에서도 같은 파일을 받을 수 있다. 백업 폴더에서 PowerShell을 열고 사용자만 읽을 수 있는 비공개 위치에 새 작업 폴더를 만든다. 이 폴더는 클라우드 자동 동기화와 깃 저장소에서 제외한다.

```powershell
Get-FileHash -LiteralPath .\RadioMate-20261229.rmprotected -Algorithm SHA256
Get-Content -LiteralPath .\SHA256.txt
$target = Join-Path $env:LOCALAPPDATA ('RadioMateRestore-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $target
```

두 해시가 동일한지 확인한다. 아래 두 방법 중 하나만 실행한다.

### 방법 1. 별도 복구 키 파일이 있을 때

```powershell
$keyFile = Read-Host '별도로 보관한 RadioMate-USB-Recovery.key의 전체 경로'
node .\restore-usb.mjs --key .\RadioMate-20261229.rmprotected "$target\backup.tar.gz" "$keyFile"
```

### 방법 2. Railway에서 백업 당시의 TOKEN_KEY를 확인할 수 있을 때

Railway의 해당 프로젝트에서 production 환경의 radiomate-studio 서비스로 들어간다. Variables에서 **TOKEN_KEY** 값을 확인한다. 아래 명령을 먼저 실행하고 숨김 입력란에 값을 입력한다. 채팅, GitHub 또는 명령행 인수로 비밀값을 전달하지 않는다.

```powershell
$secret = Read-Host '백업 당시의 TOKEN_KEY' -AsSecureString
try {
  ([Net.NetworkCredential]::new('', $secret)).Password | node .\restore-usb.mjs --token .\RadioMate-20261229.rmprotected "$target\backup.tar.gz"
} finally { $secret.Dispose() }
```

### 확인과 복구

성공 메시지가 나온 뒤 다음 명령으로 새 폴더에 푼다.

```powershell
tar.exe -xzf "$target\backup.tar.gz" -C $target
Get-ChildItem -LiteralPath $target
```

- `snapshot.rmmove/data`에는 SQLite DB와 복사 당시의 운영 파일이 있다. `manifest.json`의 created는 UTC 기준이며 각 파일의 SHA-256이 포함돼 있다.
- `railway-config.json`과 `gateway-config.json`에는 민감한 운영 설정이 있다. 외부에 공유하지 않는다.
- `radio-mate-bot.zip`은 GitHub 소스이고 `gateway-worker.js`는 고정 주소에서 사용하는 빌드다. `origin.json`에서 저장소 커밋과 대상 프로젝트 정보를 확인할 수 있다.
- 이 사본은 가동 중에 생성했다. 운영의 최신 데이터를 덮어쓰거나 manifest의 offline 값을 바꾸지 않는다. 복구가 꼭 필요한 경우 이전 서버의 쓰기를 멈추고 최신 사본을 먼저 별도로 보전한다. 분리된 환경에서 경로와 계정 및 DB를 대조하고 `deploy/railway.md`의 오프라인 이전 절차로 새 볼륨을 준비한다.
- 운영 데이터는 복사한 뒤에도 변경될 수 있다. 키가 유효해도 스푼에서 만료시킨 연동은 해당 DJ의 재동의가 필요하다.
