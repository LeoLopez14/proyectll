@echo off
chcp 65001 >nul
title Gestor de Contratos — SUCOOPE R.L.
cd /d "%~dp0"

:: Node.js portable
set "NODE_DIR=%~dp0..\nodejs"
set "PATH=%NODE_DIR%;%PATH%"

:: Cerrar instancias anteriores si las hay
taskkill /f /im electron.exe >nul 2>&1
timeout /t 1 /nobreak >nul

:: Lanzar la app directamente con electron.exe
"%~dp0node_modules\electron\dist\electron.exe" "%~dp0"
