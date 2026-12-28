@echo off
rem Start Agent Arena: dev server minimized + browser. If it's running already,
rem only the browser.
cd /d "%~dp0"
netstat -aon | findstr /r /c:":3417 .*LISTENING" >nul && goto open
start "agent-arena" /min cmd /c "npm run dev"
for /l %%i in (1,1,30) do (
  netstat -aon | findstr /r /c:":3417 .*LISTENING" >nul && goto open
  ping -n 2 127.0.0.1 >nul
)
:open
start http://localhost:3417
