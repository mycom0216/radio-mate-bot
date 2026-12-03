@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ===== RadioMate 봇 서버 다시 시작 =====
echo.
echo [1/2] 실행 중인 봇 서버를 종료합니다. (방송 채팅 연결이 잠깐 끊깁니다)
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -match 'server\.mjs' } | ForEach-Object { Write-Host ('종료: PID ' + $_.ProcessId); Stop-Process -Id $_.ProcessId -Force }"

echo.
echo [2/2] 자동 실행 관리자를 띄웁니다. 서버가 새 코드로 다시 올라옵니다.
node tools/managed-runtime.mjs
if errorlevel 1 (
  echo.
  echo 자동 실행 관리자를 띄우지 못했습니다.
  echo 자동 실행을 설치하지 않았다면 시작하기.cmd를 더블클릭해서 서버를 켜세요.
  goto end
)

echo.
echo 완료되었습니다. 1~2분 뒤 DJ 관리 화면을 새로고침하고 안내 메뉴에서
echo "후원 시 복권 - 후원자" 카드가 보이는지 확인하세요.

:end
echo.
pause
