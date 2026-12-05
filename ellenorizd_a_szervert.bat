@echo off
chcp 65001 > nul
title Okoskodo - Szerver Kornyezet Ellenorzo

cd /d "%~dp0"

if not exist "src\scripts\check_server.ps1" (
  echo [HIBA] A src\scripts\check_server.ps1 fajl nem talalhato!
  pause
  exit /b 1
)

set "APP_ROOT=%~dp0"
if "%APP_ROOT:~-1%"=="\" set "APP_ROOT=%APP_ROOT:~0,-1%"

powershell -NoProfile -ExecutionPolicy Bypass -File "%APP_ROOT%\src\scripts\check_server.ps1" -RootDir "%APP_ROOT%"
echo.
pause
