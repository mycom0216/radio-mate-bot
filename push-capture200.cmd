@echo off
chcp 65001 >nul
cd /d "%~dp0"
node push-capture200.mjs
echo.
pause
