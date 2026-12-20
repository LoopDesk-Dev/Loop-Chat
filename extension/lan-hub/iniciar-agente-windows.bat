@echo off
title Loop Chat - Agente P2P
color 09
echo ========================================================
echo        LOOP CHAT v2.0.2 - AGENTE P2P DE ESTE ORDENADOR
echo ========================================================
echo.
where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [!] No tienes Node.js instalado en este ordenador.
  echo     Descargalo gratis en: https://nodejs.org  ^(version LTS^)
  echo     Despues vuelve a hacer doble clic en este archivo.
  echo.
  pause
  exit /b 1
)
echo Arrancando el agente. Cada PC de la red ejecuta su propio agente
echo y todos se conectan entre si directamente (P2P, sin servidor central).
echo.
echo - Si Windows pregunta por el Firewall, pulsa "Permitir" en redes PRIVADAS.
echo - Deja esta ventana abierta, o instala el autoarranque para no pensar mas en ello.
echo.
node "%~dp0loop-chat-hub.mjs" %*
pause
