@echo off
chcp 65001 >nul
cd /d "%~dp0"
node push-lottery.mjs
echo.
pause
