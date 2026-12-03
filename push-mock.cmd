@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ===== RadioMate 모의 후원 적용 + GitHub 푸시 =====

echo.
echo [1/6] 현재 상태 확인
git diff --quiet HEAD
if errorlevel 1 (
  echo 이미 수정된 추적 파일이 있습니다. 아래 목록을 확인하고 알려 주세요.
  git status --short
  goto fail
)
git log --oneline -1

rem 전국 옷차림 요약이 이미 올라가 있는지 보고, 알맞은 패치를 고릅니다.
findstr /c:"nationalOutfitReply" weather-extras.mjs >nul
if errorlevel 1 goto both
goto onlymock

:both
set PATCH=national-and-mock.patch
set EXPECT=10
echo 전국 옷차림 요약이 아직 없어서 "옷차림 + 모의 후원" 패치를 적용합니다.
goto check

:onlymock
set PATCH=mock-donation.patch
set EXPECT=7
echo 전국 옷차림 요약이 이미 있어서 "모의 후원" 패치만 적용합니다.

:check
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
echo [3/6] 자동 테스트 실행 (1~2분 걸립니다)
node --test
if errorlevel 1 (
  echo 테스트가 실패했습니다. 커밋과 푸시를 하지 않고 멈춥니다.
  goto fail
)

echo.
echo [4/6] 변경한 파일만 추가 (관계없는 파일은 건드리지 않습니다)
git add -u
git add test/mock-donation.test.mjs
if errorlevel 1 goto fail

echo.
echo [5/6] 추가된 파일 확인
git diff --cached --name-only
for /f %%i in ('git diff --cached --name-only ^| find /c /v ""') do set COUNT=%%i
if not "%COUNT%"=="%EXPECT%" (
  echo 추가된 파일이 %EXPECT%개가 아닙니다. 커밋하지 않고 멈춥니다. 위 목록을 알려 주세요.
  goto fail
)

echo.
echo [6/6] 커밋과 GitHub 푸시 (로그인 창이 뜨면 본인 계정으로 로그인하세요)
if "%PATCH%"=="national-and-mock.patch" (
  git commit -m "feat: mock donation test (no payment) sharing the real donation processing, and national outfit summary"
) else (
  git commit -m "feat: mock donation test (no payment) sharing the real donation processing"
)
if errorlevel 1 goto fail
git push origin main
if errorlevel 1 (
  echo 푸시에 실패했습니다. 위 메시지를 알려 주세요. 커밋은 내 PC에 남아 있습니다.
  goto fail
)

echo.
echo 완료되었습니다. 이제 봇 서버를 다시 시작하세요.
git log --oneline -1
goto end

:fail
echo.
echo 중단되었습니다. 위 메시지를 알려 주세요.

:end
pause
