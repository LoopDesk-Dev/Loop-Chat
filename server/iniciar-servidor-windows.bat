@echo off
title Loop Chat - Servidor
where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [!] Instala Node.js LTS desde https://nodejs.org y vuelve a abrir este archivo.
  pause
  exit /b 1
)
set /p KEY=Clave de acceso para tus usuarios (Enter = sin clave, NO recomendado): 
set /p URL=Direccion publica (ej. https://chat.midominio.com o http://MI_IP:3980) [Enter = luego]: 
set ARGS=--server
if not "%KEY%"=="" set ARGS=%ARGS% --key "%KEY%"
if not "%URL%"=="" set ARGS=%ARGS% --public-url "%URL%"
node "%~dp0..\lan-hub\loop-chat-hub.mjs" %ARGS%
pause
