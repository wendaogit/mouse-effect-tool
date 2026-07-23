@echo off
cd /d "%~dp0"

set "NW_EXE=%~dp0..\nw.exe"
if not exist "%NW_EXE%" (
  echo [ERROR] nw.exe not found
  pause
  exit /b 1
)

REM Always restore transparent package.json before launch
if exist "%~dp0package.transparent.bak" (
  copy /Y "%~dp0package.transparent.bak" "%~dp0package.json" >nul
)

start "" "%NW_EXE%" "%~dp0."
exit
