@echo off
title Loop Chat - Instalar autoarranque
where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [!] Instala primero Node.js LTS desde https://nodejs.org y repite este paso.
  pause
  exit /b 1
)
set "DEST=%LOCALAPPDATA%\LoopChat"
if not exist "%DEST%" mkdir "%DEST%"
copy /Y "%~dp0loop-chat-hub.mjs" "%DEST%\loop-chat-hub.mjs" >nul
> "%DEST%\loop-chat-agente.vbs" echo CreateObject("Wscript.Shell").Run "cmd /c node ""%DEST%\loop-chat-hub.mjs""", 0, False
copy /Y "%DEST%\loop-chat-agente.vbs" "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\loop-chat-agente.vbs" >nul
netsh advfirewall firewall add rule name="Loop Chat P2P (TCP)" dir=in action=allow protocol=TCP localport=41235 profile=private >nul 2>nul
netsh advfirewall firewall add rule name="Loop Chat P2P (UDP)" dir=in action=allow protocol=UDP localport=41234 profile=private >nul 2>nul
echo.
echo Listo. El agente de Loop Chat arrancara solo (en segundo plano) cada vez que inicies sesion.
echo Arrancandolo ahora...
wscript "%DEST%\loop-chat-agente.vbs"
echo.
echo Nota: si no se pudieron crear las reglas del Firewall (hace falta ejecutar como administrador),
echo Windows te preguntara la primera vez: pulsa "Permitir" en redes privadas.
pause
