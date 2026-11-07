@echo off
title MineMesh Companion Launcher
cls
echo =========================================================
echo       MineMesh - P2P Sync & Minecraft Java Proxy
echo =========================================================
echo.
echo [1/2] Verification des modules...
if not exist "node_modules" (
    echo Installation initiale des dependances...
    call npm.cmd install
)

echo [2/2] Lancement de l'interface MineMesh...
echo L'application va s'ouvrir dans votre navigateur par defaut :
echo http://127.0.0.1:35565
echo.
call npm.cmd run client
pause
