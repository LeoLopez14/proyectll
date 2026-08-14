@echo off
chcp 65001 >nul
title Generando paquete distribuible — SUCOOPE Gestor de Contratos
color 2F
cd /d "%~dp0"

:: Node.js portable
set "NODE_DIR=%~dp0..\nodejs"
set "PATH=%NODE_DIR%;%PATH%"

:: Sin firma de codigo (uso interno)
set CSC_IDENTITY_AUTO_DISCOVERY=false
set WIN_CSC_LINK=
set ELECTRON_BUILDER_SKIP_SIGNING=true

:: Verificar node
node --version >nul 2>&1
if %errorlevel% neq 0 (
    echo.
    echo  [ERROR] No se encontro Node.js en: %NODE_DIR%
    pause
    exit /b 1
)

echo.
echo  ╔══════════════════════════════════════════════════════════╗
echo  ║   GENERANDO PAQUETE DISTRIBUIBLE                        ║
echo  ║   Resultado en carpeta: dist\                           ║
echo  ╚══════════════════════════════════════════════════════════╝
echo.
echo  - dist\win-unpacked\  →  Carpeta lista para usar (copiar a cualquier PC)
echo  - dist\*.zip          →  ZIP comprimido para enviar por correo/USB
echo.
echo  Empaquetando... (puede tardar 2-5 minutos)
echo.

npm run build

if %errorlevel% equ 0 (
    echo.
    echo  ══════════════════════════════════════════════════════════
    echo   OK  Paquete generado en: dist\
    echo.
    echo   Para instalar en otra PC:
    echo   1. Copiar la carpeta "win-unpacked" completa
    echo   2. Ejecutar "Gestor de Contratos SUCOOPE.exe"
    echo  ══════════════════════════════════════════════════════════
    echo.
    explorer "%~dp0dist"
) else (
    echo.
    echo  ERROR al generar el paquete. Revisa los mensajes arriba.
)

pause
