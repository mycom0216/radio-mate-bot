RadioMate 공용 봇 설치 안내

운영 PC를 끄면 Ubuntu VM이 연결을 유지합니다. 이 파일은 새 서버를 설치합니다.
실행 전 준비가 필요합니다. 설치 파일은 계정을 만들거나 VM을 주문하지 않습니다.
기존 방송의 포인트, 채팅 기록, 설정, 동의 정보, 로그인 키를 포함하지 않습니다.

1. 비용을 확인하고 VM을 준비합니다.

• Oracle Cloud 계정 등록과 본인 인증은 직접 진행하세요. 전화번호와 카드 확인이 필요할 수 있습니다.
  https://www.oracle.com/cloud/free/
  https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm
• 홈 리전에서 Always Free Eligible 표시를 확인하세요. Ubuntu 24.04 ARM64,
  VM.Standard.A1.Flex 1 OCPU, 메모리 6 GB, 부팅 볼륨 약 50 GB를 예시로 사용합니다.
  기존 사용량을 합산하세요. 유료 전환, 체험 크레딧 전용 리소스, 유료 옵션은 선택하지 마세요.
  비용이 있거나 무료 적용 여부가 불명확하면 진행하지 마세요. 무료 VM은 용량 부족이나 회수로 중단될 수 있습니다.
• VM 공인 IPv4 주소와 SSH 개인 키 파일을 준비하세요. 개인 키와 앱 비밀값은 타인에게 보내지 마세요.
  OCI 보안 규칙과 VM 방화벽에서 인바운드 TCP 80, 443을 허용하세요.
  SSH 22는 본인 IP에서만 허용하세요. 앱 포트 4310을 외부에 개방할 필요는 없습니다.
• 사용 권한이 있는 DNS 이름(예: https://www.duckdns.org/ 에서 설정)의 A 레코드를 VM 공인 IP로 연결하세요.
  HTTPS 발급 전에는 해당 주소가 작동하지 않을 수 있습니다.
• Spoon Developers에서 한국 앱의 Redirect URI에 https://본인호스트이름/oauth/callback 을 정확히 등록하세요.
  실제 사용 승인과 Client ID, Client Secret이 필요합니다. 승인 전에는 봇이 방송에 연결되지 않습니다.

2. Windows에서 설치합니다.

• ZIP 전체를 일반 폴더에 풀고 Install-RadioMate.exe를 두 번 클릭하세요.
  Windows 10/11 x64, OpenSSH 클라이언트(ssh.exe 및 scp.exe), .NET Framework 4.8이 필요합니다.
  서명되지 않은 실행 파일입니다. Windows가 실행을 차단하면 보안 설정을 바꾸지 말고 아래 수동 설치 방법을 사용하세요.
  명령 프롬프트에서 Install-RadioMate.exe --check 로 파일과 OpenSSH만 검사할 수도 있습니다.
• VM 공인 IPv4와 SSH 개인 키 파일 경로를 입력하세요. 접속 대상은 ubuntu 사용자입니다.
  첫 접속 시 서버 지문을 신뢰할 수 있는 VM 콘솔 정보와 비교하세요. 일치하지 않으면 중단하세요.
  개인 키는 이 PC에서 인증에만 사용합니다. 서버에 전송하는 설치 파일은 radiomate.tar.gz 하나입니다.
• SSH 터미널에서 호스트 이름만 입력하고 안내에 따라 Spoon 앱 정보를 입력하세요.
  예시 호스트 이름은 my-radio.duckdns.org 입니다. Secret 입력 중에는 화면에 표시되지 않습니다.
  VM에서 Docker, Compose 설치 후 앱과 HTTPS 프록시가 실행됩니다.
• 최초 설치 중 발급한 TOKEN_KEY는 VM의 ~/radiomate-cloud/deploy/https.env에 저장됩니다.
  이 파일과 데이터 백업은 외부의 안전한 장소에 따로 보관하세요. 채팅, Git, 공개 폴더에 올리지 마세요.
  VM 내 관리자 권한을 가진 사람은 서버 데이터에 접근할 수 있습니다.

3. 연결과 재시작을 확인합니다.

• 설치 완료 후 휴대폰 데이터망에서 https://본인호스트이름/ready 를 엽니다.
  {"ready":true}는 서버의 필수 설정과 DB 조회 확인입니다. Spoon의 실제 승인은 별도로 확인합니다.
• https://본인호스트이름/start 를 DJ에게 전달하세요. 각 DJ가 본인 방송 계정으로 로그인하고 동의해야 합니다.
  새 서버와 기존 PC에서 같은 계정을 동시에 운영하면 연결이 충돌할 수 있습니다.
  기존 데이터가 필요하면 먼저 백업하고 이전 계획을 정하세요. 기존 PC와 새 서버를 동시에 켜지 마세요.
• 두 DJ가 각각 방송 중에 !내정보 생성 명령을 확인하고, 관리자 페이지와 설치 PC를 닫아 다시 확인하세요.
  서버가 재시작되면 저장된 유효한 동의로 재연결을 시도합니다. 권한 철회, 토큰 만료 등에는 재동의가 필요합니다.
  브라우저 화면 캡처, OBS, 실제 Spoon 프로필 변경 연동 등은 해당 기기나 확장 프로그램이 별도로 필요합니다.

4. 재시도와 수동 설치

• 같은 설치 파일을 다시 실행하면 기존 설정을 유지한 채 재시도합니다. 다른 버전은 자동 덮어쓰기하지 않습니다.
  DNS, 인증서, 방화벽 오류가 발생해도 서버가 이미 실행 중일 수 있습니다. 설정 파일과 볼륨을 삭제하지 마세요.
• 수동 설치는 신뢰할 수 있는 SSH 도구로 radiomate.tar.gz만 VM의 홈 디렉터리에 전송한 뒤
  VM 터미널에서 아래를 실행합니다. sha256sum 결과를 ZIP의 SHA256.txt와 먼저 비교하세요.

  sha256sum radiomate.tar.gz
  mkdir -m 700 ~/radiomate-cloud && cd ~/radiomate-cloud && tar -xzf ~/radiomate.tar.gz && bash deploy/oracle-free-setup.sh

• 수동 설치 후 기존 설정 파일이 있을 때의 재시도 명령입니다.

  cd ~/radiomate-cloud && bash deploy/oracle-free-setup.sh --resume

• 상태 확인과 최근 로그 확인은 아래 명령으로 합니다. 로그에 포함된 개인정보를 공개하지 마세요.

  cd ~/radiomate-cloud
  sudo docker compose --env-file deploy/https.env -f deploy/compose.https.yaml ps
  sudo docker compose --env-file deploy/https.env -f deploy/compose.https.yaml logs --tail=80 studio caddy

• 설치 파일 버전은 VERSION.txt의 Git 커밋입니다. 자료와 코드는 아래에서 확인할 수 있습니다.
  https://github.com/mycom0216/radio-mate-bot/tree/main/deploy
