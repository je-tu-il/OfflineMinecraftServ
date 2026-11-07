@echo off
chcp 65001 >nul
echo [TESTS] Verification des packages MineMesh...
if exist "%~dp0minemesh-client\package.json" (
    echo [OK] Client package present.
)
if exist "%~dp0minemesh-server\package.json" (
    echo [OK] Server package present.
)
exit /b 0
