@echo off
setlocal
chcp 65001 >nul
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Node.js 24 or newer is required.
  pause
  exit /b 1
)
if exist "%~dp0tools\device.mjs" (
  node.exe "%~dp0tools\device.mjs" pc
) else (
  node.exe "%~dp0..\tools\device.mjs" pc
)
set "result=%errorlevel%"
pause
exit /b %result%
