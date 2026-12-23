@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Node.js 24 or newer is required on the PC.
  pause
  exit /b 1
)
set "wizard=%~dp0tools\phone-export.mjs"
if not exist "%wizard%" set "wizard=%~dp0..\tools\phone-export.mjs"
node.exe "%wizard%" "%~1"
set "result=%errorlevel%"
pause
exit /b %result%
