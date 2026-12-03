@echo off
rem 더블클릭으로 실행해도 오류가 났을 때 창이 닫히지 않도록, 닫히지 않는 창에서 다시 실행합니다.
if not "%~1"=="stay" goto relaunch
chcp 65001 >nul
cd /d "%~dp0"

echo ===== RadioMate 후원 캡처 서버 보관 + 연결 상태 진단 적용 + GitHub 푸시 =====

echo.
echo [1/6] 현재 상태 확인
git diff --quiet HEAD
if errorlevel 1 (
  echo 이미 수정된 추적 파일이 있습니다. 아래 목록을 확인하고 알려 주세요.
  git status --short
  goto fail
)
git log --oneline -1

findstr /c:"runChatEvent" spoon.mjs >nul
if errorlevel 1 (
  echo 이전 단계가 아직 없습니다. push-parallel.cmd까지 올린 뒤 다시 실행하세요.
  goto fail
)
findstr /c:"lastDonation" screen-capture.mjs >nul
if not errorlevel 1 (
  echo 이미 적용되어 있습니다. 할 일이 없습니다.
  goto end
)

rem 서버 보관 기능이 이미 올라가 있으면 진단 부분만, 아니면 전체를 한 번에 적용합니다.
findstr /c:"capture_files" screen-capture.mjs >nul
if errorlevel 1 goto everything
set PATCH=capture-status.patch
set COUNT_EXPECT=7
set ADDFILES=test/capture-diagnostics.test.mjs
echo 서버 보관 기능은 이미 있어서 연결 상태 진단만 적용합니다.
goto havepatch

:everything
set PATCH=capture-all.patch
set COUNT_EXPECT=21
set ADDFILES=zip-store.mjs test/capture-gallery-ui.test.mjs test/capture-storage.test.mjs test/capture-upload-http.test.mjs test/capture-upload-worker.test.mjs test/capture-diagnostics.test.mjs
echo 서버 보관 기능과 연결 상태 진단을 한 번에 적용합니다.

:havepatch
if not exist %PATCH% (
  echo %PATCH% 파일이 이 폴더에 없습니다. 같은 폴더에 넣고 다시 실행하세요.
  goto fail
)

echo.
echo [2/6] 패치를 적용할 수 있는지 확인: %PATCH%
git apply --check %PATCH%
if errorlevel 1 (
  echo 패치가 맞지 않습니다. 이미 적용했거나 코드가 달라졌을 수 있으니 이 메시지를 알려 주세요.
  goto fail
)
git apply %PATCH%
if errorlevel 1 goto fail

echo.
echo [3/6] 자동 테스트 실행 - 3분 안팎 걸립니다
node --test
if errorlevel 1 (
  echo 테스트가 실패했습니다. 커밋과 푸시를 하지 않고 멈춥니다.
  goto fail
)

echo.
echo [4/6] 변경한 파일만 추가 - 관계없는 파일은 건드리지 않습니다
git add -u
git add %ADDFILES%
if errorlevel 1 goto fail

echo.
echo [5/6] 추가된 파일 확인 - %COUNT_EXPECT%개여야 정상입니다
git diff --cached --name-only
for /f %%i in ('git diff --cached --name-only ^| find /c /v ""') do set COUNT=%%i
if not "%COUNT%"=="%COUNT_EXPECT%" (
  echo 추가된 파일이 %COUNT_EXPECT%개가 아닙니다. 커밋하지 않고 멈춥니다. 위 목록을 알려 주세요.
  goto fail
)
git diff --quiet
if errorlevel 1 (
  echo 추가되지 않은 변경이 남아 있습니다. 커밋하지 않고 멈춥니다. 아래 목록을 알려 주세요.
  git status --short
  goto fail
)

echo.
echo [6/6] 커밋과 GitHub 푸시 - 로그인 창이 뜨면 본인 계정으로 로그인하세요
git commit -m "feat: donation capture server storage with tablet gallery, capture connection diagnostics, tolerant donation event parsing"
if errorlevel 1 goto fail
git push origin main
if errorlevel 1 (
  echo 푸시에 실패했습니다. 위 메시지를 알려 주세요. 커밋은 내 PC에 남아 있습니다.
  goto fail
)

echo.
echo 완료되었습니다. 이제 봇 서버를 다시 시작하고, 확장 프로그램 ZIP을 새로 받아 교체하세요.
git log --oneline -1
goto end

:fail
echo.
echo 중단되었습니다. 위 메시지를 알려 주세요.

:end
pause
exit /b

:relaunch
cmd /k ""%~f0" stay"
