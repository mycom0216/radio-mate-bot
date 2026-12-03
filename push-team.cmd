@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ===== RadioMate 팀 대결 · DJ 랭킹 · 캡처 300스푼 적용 + GitHub 푸시 =====

if not exist team-rank-capture.patch (
  echo team-rank-capture.patch 파일이 이 폴더에 없습니다. 같은 폴더에 넣고 다시 실행하세요.
  goto fail
)

echo.
echo [1/6] 현재 상태 확인
git diff --quiet HEAD
if errorlevel 1 (
  echo 이미 수정된 추적 파일이 있습니다. 아래 목록을 확인하고 알려 주세요.
  git status --short
  goto fail
)
git log --oneline -1

rem 이 패치는 "모의 후원" 기능이 이미 올라간 상태가 기준입니다.
findstr /c:"processDonation" core.mjs >nul
if errorlevel 1 (
  echo 모의 후원 기능이 아직 없습니다. 먼저 push-mock.cmd를 실행해 올린 뒤 이 스크립트를 다시 실행하세요.
  goto fail
)

echo.
echo [2/6] 패치를 적용할 수 있는지 확인
git apply --check team-rank-capture.patch
if errorlevel 1 (
  echo 패치가 맞지 않습니다. 이미 적용했거나 코드가 달라졌을 수 있으니 이 메시지를 알려 주세요.
  goto fail
)
git apply team-rank-capture.patch
if errorlevel 1 goto fail

echo.
echo [3/6] 자동 테스트 실행 (1~2분 걸립니다)
node --test
if errorlevel 1 (
  echo 테스트가 실패했습니다. 커밋과 푸시를 하지 않고 멈춥니다.
  goto fail
)

echo.
echo [4/6] 변경한 파일만 추가 (관계없는 파일은 건드리지 않습니다)
git add -u
git add test/dj-rank.test.mjs test/screen-capture-min.test.mjs test/team-battle.test.mjs
if errorlevel 1 goto fail

echo.
echo [5/6] 추가된 파일 확인
git diff --cached --name-only
for /f %%i in ('git diff --cached --name-only ^| find /c /v ""') do set COUNT=%%i
if not "%COUNT%"=="13" (
  echo 추가된 파일이 13개가 아닙니다. 커밋하지 않고 멈춥니다. 위 목록을 알려 주세요.
  goto fail
)

echo.
echo [6/6] 커밋과 GitHub 푸시 (로그인 창이 뜨면 본인 계정으로 로그인하세요)
git commit -m "feat: team battle (blue vs white), DJ rank and next choice commands, screen capture minimum 300 spoons"
if errorlevel 1 goto fail
git push origin main
if errorlevel 1 (
  echo 푸시에 실패했습니다. 위 메시지를 알려 주세요. 커밋은 내 PC에 남아 있습니다.
  goto fail
)

echo.
echo 완료되었습니다. 이제 봇 서버를 다시 시작하세요. (확장 프로그램은 바꾸지 않았으니 다시 설치할 필요가 없습니다)
git log --oneline -1
goto end

:fail
echo.
echo 중단되었습니다. 위 메시지를 알려 주세요.

:end
pause
