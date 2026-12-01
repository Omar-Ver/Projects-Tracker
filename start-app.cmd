@echo off
rem Start PO Workforce Manager on this PC with the built-in database (data\poms.mv.db).
rem Double-click this file. Keep the window open while you use the site; close it (or press Ctrl+C) to stop.
rem Port 8090: on this PC port 8080 is taken by the PostgreSQL/PEM Apache service (PEMHTTPD-x64).
cd /d "%~dp0"
if not defined PORT set "PORT=8090"
set "URL=http://localhost:%PORT%"
title PO Workforce Manager - %URL%

set "JAR=backend\target\po-management-system-1.0.0.jar"
if not exist "%JAR%" (
  echo App file not found: %JAR%
  echo Build it first:  powershell -ExecutionPolicy Bypass -File build.ps1
  pause
  exit /b 1
)

rem Already running? Just open the browser.
curl -s %URL%/actuator/health 2>nul | find "UP" >nul && (
  echo The app is already running. Opening %URL%
  start "" %URL%
  exit /b 0
)

rem Open the browser as soon as the app is up (in the background).
start "" /b powershell -NoProfile -WindowStyle Hidden -Command "for($i=0;$i -lt 120;$i++){try{if((Invoke-WebRequest -UseBasicParsing '%URL%/actuator/health' -TimeoutSec 2).Content -match 'UP'){Start-Process '%URL%';break}}catch{};Start-Sleep 1}"

echo Starting PO Workforce Manager on %URL% ...
echo Keep this window open. Close it to stop the app.
echo.
java -jar "%JAR%"
echo.
echo The app has stopped.
pause
