@echo off
del /Q "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\loop-chat-agente.vbs" >nul 2>nul
for /f "tokens=2" %%p in ('wmic process where "commandline like '%%LoopChat%%loop-chat-hub.mjs%%'" get processid ^| findstr [0-9]') do taskkill /F /PID %%p >nul 2>nul
rmdir /S /Q "%LOCALAPPDATA%\LoopChat" >nul 2>nul
netsh advfirewall firewall delete rule name="Loop Chat P2P (TCP)" >nul 2>nul
netsh advfirewall firewall delete rule name="Loop Chat P2P (UDP)" >nul 2>nul
echo Autoarranque de Loop Chat eliminado. Tus datos siguen en %USERPROFILE%\.loop-chat
pause
