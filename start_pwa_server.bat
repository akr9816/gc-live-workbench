@echo off
chcp 65001 >nul
setlocal
set "PORT=8765"
echo Starting GC Live Catalysis Workbench PWA server on port %PORT%...
start "" "http://127.0.0.1:%PORT%/"
node "%~dp0scripts\serve_static.mjs"
pause
