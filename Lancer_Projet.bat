@echo off
chcp 65001 >nul
title MineMesh - Serveur P2P Minecraft Offline
echo ========================================================
echo   MineMesh - Synchronisation P2P Minecraft Distribué
echo ========================================================
echo.
cd /d "%~dp0"

if not exist "node_modules" (
    echo [*] Installation des dépendances du monorepo...
    call npm install
)

if not exist "shared\dist\index.js" (
    echo [*] Compilation de la bibliothèque partagée...
    call npm run build --workspace=shared
)

echo.
echo Choisissez le mode de lancement :
echo 1. Client MineMesh (Interface locale joueur)
echo 2. Serveur Coordinateur / Relais (Pour hôte de salle ou Raspberry Pi)
echo 3. Lancer les deux (Mode autonome)
echo.
set /p choice="Votre choix [1-3] (défaut: 1) : "

if "%choice%"=="2" (
    echo [*] Lancement du serveur coordinateur...
    cd /d "%~dp0minemesh-server"
    call npm run start
    exit /b 0
)

if "%choice%"=="3" (
    echo [*] Lancement coordinateur en arrière-plan...
    start "MineMesh Server" cmd /k "cd /d \"%~dp0minemesh-server\" && npm run start"
    timeout /t 2 >nul
    echo [*] Lancement client...
    cd /d "%~dp0minemesh-client"
    start http://localhost:8080
    call npm run start
    exit /b 0
)

echo [*] Lancement du client MineMesh...
cd /d "%~dp0minemesh-client"
start http://localhost:8080
call npm run start
