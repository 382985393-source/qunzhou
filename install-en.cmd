@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
node -e "let [a,b]=process.versions.node.split('.').map(Number);process.exit(a>24||a===24&&b>=10?0:1)" >nul 2>&1
if errorlevel 1 (
  echo Node.js 24.10+ is required.
  pause
  exit /b 1
)
node desktop\install.mjs en
if errorlevel 1 (
  pause
  exit /b 1
)
echo Setup finished. Press any key to close.
pause >nul
