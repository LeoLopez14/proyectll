@echo off
chcp 65001 >nul
title Gestor de Contratos SUCOOPE — Instalación
color 1F

echo.
echo  ╔══════════════════════════════════════════════════════════╗
echo  ║     GESTOR DE CONTRATOS — SUCOOPE R.L.                  ║
echo  ║     Instalación de dependencias y primer arranque        ║
echo  ╚══════════════════════════════════════════════════════════╝
echo.

:: Verificar Node.js
node --version >nul 2>&1
if %errorlevel% neq 0 (
    echo  [ERROR] Node.js no está instalado.
    echo.
    echo  Por favor descarga e instala Node.js desde:
    echo  https://nodejs.org/  (versión LTS recomendada)
    echo.
    pause
    exit /b 1
)

echo  [OK] Node.js detectado:
node --version

echo.
echo  Instalando dependencias (Electron)...
echo  Esto puede tardar unos minutos la primera vez...
echo.

npm install

if %errorlevel% neq 0 (
    echo.
    echo  [ERROR] Falló la instalación. Verifica tu conexión a internet.
    pause
    exit /b 1
)

echo.
echo  ══════════════════════════════════════════════════════════
echo   Instalación completada. Iniciando la aplicación...
echo  ══════════════════════════════════════════════════════════
echo.

npm start
