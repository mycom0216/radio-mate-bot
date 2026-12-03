@echo off
rem 더블클릭으로 실행해도 오류가 났을 때 창이 닫히지 않도록, 닫히지 않는 창에서 다시 실행합니다.
if not "%~1"=="stay" goto relaunch
chcp 65001 >nul
cd /d "%~dp0"

echo ===== RadioMate 마무리: 빠뜨린 새 시험 파일 2개를 추가하고 커밋 · 푸시 =====

echo.
echo [1/4] 상태 확인
git log --oneline -1
if not exist test\live-stats.test.mjs (
  echo test\live-stats.test.mjs 파일이 없습니다. 먼저 push-remaining.cmd를 실행해 패치를 적용하세요.
  goto fail
)
if not exist test\target-by-name.test.mjs (
  echo test\target-by-name.test.mjs 파일이 없습니다. 먼저 push-remaining.cmd를 실행해 패치를 적용하세요.
  goto fail
)
findstr /c:"choiceGuide" core.mjs >nul
if errorlevel 1 (
  echo 패치가 적용되어 있지 않습니다. 먼저 push-remaining.cmd를 실행하세요.
  goto fail
)

echo.
echo [2/4] 새 시험 파일 2개 추가
git add test/live-stats.test.mjs test/target-by-name.test.mjs
if errorlevel 1 goto fail

echo.
echo [3/4] 추가된 파일 확인 - 16개여야 정상입니다
git diff --cached --name-only
for /f %%i in ('git diff --cached --name-only ^| find /c /v ""') do set COUNT=%%i
if not "%COUNT%"=="16" (
  echo 추가된 파일이 16개가 아닙니다. 커밋하지 않고 멈춥니다. 위 목록을 알려 주세요.
  goto fail
)
git diff --quiet
if errorlevel 1 (
  echo 추가되지 않은 변경이 남아 있습니다. 커밋하지 않고 멈춥니다. 아래 목록을 알려 주세요.
  git status --short
  goto fail
)

echo.
echo [4/4] 커밋과 GitHub 푸시 - 로그인 창이 뜨면 본인 계정으로 로그인하세요
git commit -m "feat: answer all plain chat, nickname lottery grant, next choice tiers, live days and hours tracking"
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
exit /b

:relaunch
cmd /k ""%~f0" stay"
