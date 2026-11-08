@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo [TESTS] Execution de la suite de tests MineMesh...
call npm test
if %ERRORLEVEL% EQU 0 (
    echo [OK] Tous les tests MineMesh (Anti-dup, Election, MCA Merger, Room Code) sont valides.
    exit /b 0
) else (
    echo [ERREUR] Echec des tests MineMesh.
    exit /b 1
)
