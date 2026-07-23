@echo off
cd /d "%~dp0"
if exist "%~dp0tools\MouseBridge.exe" (
  "%~dp0tools\MouseBridge.exe" --restore-cursor
  echo Cursor restored.
) else (
  echo MouseBridge.exe not found.
)
pause
