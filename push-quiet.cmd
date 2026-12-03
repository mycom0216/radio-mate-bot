@echo off
chcp 65001 >nul
cd /d "%~dp0"
node push-quiet.mjs
echo.
pause
