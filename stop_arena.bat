@echo off
rem Stop Agent Arena: ends the server on its port, and only if that's Node.
rem Whatever else has the port isn't ours.
for /f "tokens=5" %%a in ('netstat -aon ^| findstr /r /c:":3417 .*LISTENING"') do (
  taskkill /f /t /fi "PID eq %%a" /fi "IMAGENAME eq node.exe" >nul 2>&1
)
echo Agent Arena stopped.
ping -n 3 127.0.0.1 >nul
