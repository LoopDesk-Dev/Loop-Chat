@echo off
title Loop Chat - Servidor Host Local
color 09
echo ========================================================
echo           LOOP CHAT - INICIAR MODO HOST (RED LOCAL)
echo ========================================================
echo.
where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [!] No tienes Node.js instalado en este ordenador.
  echo     Descargalo gratis en: https://nodejs.org (version LTS)
  echo     Despues vuelve a hacer doble clic en este archivo.
  echo.
  pause
  exit /b 1
)
echo Iniciando el Hub local de Loop Chat...
echo No cierres esta ventana mientras quieras hacer de Host.
echo.
node "%~dp0loop-chat-hub.mjs"
pause
