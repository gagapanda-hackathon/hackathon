@echo off
setlocal
cd /d "%~dp0"
node --version
if errorlevel 1 (
  echo Install Node.js 24, then run this file again.
  pause
  exit /b 1
)
echo Starting the learning workspace. Use the address printed below. Press Ctrl+C to stop.
node --use-env-proxy scripts\start_local.cjs
if errorlevel 1 pause
