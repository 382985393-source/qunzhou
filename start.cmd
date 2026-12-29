@echo off
cd /d "%~dp0"
node --disable-warning=ExperimentalWarning src/server.ts --open --lang=zh
if errorlevel 1 pause
