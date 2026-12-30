@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
node -e "let [a,b]=process.versions.node.split('.').map(Number);process.exit(a>24||a===24&&b>=10?0:1)" >nul 2>&1
if errorlevel 1 (
  echo 请先安装 Node.js 24.10 或更高版本。
  pause
  exit /b 1
)
node desktop\install.mjs zh
if errorlevel 1 (
  pause
  exit /b 1
)
echo 安装完成，按任意键关闭。
pause >nul
