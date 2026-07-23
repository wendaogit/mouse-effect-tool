@echo off
chcp 65001 >nul
setlocal EnableExtensions

cd /d "%~dp0"

set "APP_DIR=%~dp0"
set "NW_DIR=%~dp0.."
set "DIST_DIR=%~dp0dist\MouseEffectTool"
set "APP_NAME=MouseEffectTool"

echo ========================================
echo  Build Mouse Effect Tool
echo ========================================
echo.

if not exist "%NW_DIR%\nw.exe" (
  echo [ERROR] nw.exe not found: %NW_DIR%\nw.exe
  pause
  exit /b 1
)

if exist "%APP_DIR%package.transparent.bak" (
  copy /Y "%APP_DIR%package.transparent.bak" "%APP_DIR%package.json" >nul
)

echo [1/4] Preparing output folder...
if exist "%DIST_DIR%" rmdir /s /q "%DIST_DIR%"
mkdir "%DIST_DIR%" 2>nul
mkdir "%DIST_DIR%\locales" 2>nul
mkdir "%DIST_DIR%\swiftshader" 2>nul
mkdir "%DIST_DIR%\css" 2>nul
mkdir "%DIST_DIR%\js" 2>nul
mkdir "%DIST_DIR%\tools" 2>nul

echo [2/4] Copying NW.js runtime...
copy /Y "%NW_DIR%\nw.exe" "%DIST_DIR%\%APP_NAME%.exe" >nul
copy /Y "%NW_DIR%\nw.dll" "%DIST_DIR%\" >nul
copy /Y "%NW_DIR%\nw_elf.dll" "%DIST_DIR%\" >nul
copy /Y "%NW_DIR%\node.dll" "%DIST_DIR%\" >nul
copy /Y "%NW_DIR%\ffmpeg.dll" "%DIST_DIR%\" >nul
copy /Y "%NW_DIR%\libEGL.dll" "%DIST_DIR%\" >nul
copy /Y "%NW_DIR%\libGLESv2.dll" "%DIST_DIR%\" >nul
copy /Y "%NW_DIR%\d3dcompiler_47.dll" "%DIST_DIR%\" >nul
copy /Y "%NW_DIR%\icudtl.dat" "%DIST_DIR%\" >nul
copy /Y "%NW_DIR%\v8_context_snapshot.bin" "%DIST_DIR%\" >nul
copy /Y "%NW_DIR%\resources.pak" "%DIST_DIR%\" >nul
copy /Y "%NW_DIR%\nw_100_percent.pak" "%DIST_DIR%\" >nul
copy /Y "%NW_DIR%\nw_200_percent.pak" "%DIST_DIR%\" >nul
if exist "%NW_DIR%\notification_helper.exe" copy /Y "%NW_DIR%\notification_helper.exe" "%DIST_DIR%\" >nul
xcopy /E /I /Y /Q "%NW_DIR%\locales\*" "%DIST_DIR%\locales\" >nul
if exist "%NW_DIR%\swiftshader" xcopy /E /I /Y /Q "%NW_DIR%\swiftshader\*" "%DIST_DIR%\swiftshader\" >nul

echo [3/4] Copying app files...
copy /Y "%APP_DIR%package.json" "%DIST_DIR%\" >nul
copy /Y "%APP_DIR%index.html" "%DIST_DIR%\" >nul
copy /Y "%APP_DIR%icon.png" "%DIST_DIR%\" >nul
xcopy /E /I /Y /Q "%APP_DIR%css\*" "%DIST_DIR%\css\" >nul
xcopy /E /I /Y /Q "%APP_DIR%js\*" "%DIST_DIR%\js\" >nul
xcopy /E /I /Y /Q "%APP_DIR%tools\*" "%DIST_DIR%\tools\" >nul
if exist "%APP_DIR%settings.json" copy /Y "%APP_DIR%settings.json" "%DIST_DIR%\" >nul
if exist "%APP_DIR%README.md" copy /Y "%APP_DIR%README.md" "%DIST_DIR%\" >nul

echo [4/4] Writing helper scripts...
call :write_helpers

echo.
echo ========================================
echo  Build finished
echo ========================================
echo Output:
echo   %DIST_DIR%
echo Main exe:
echo   %DIST_DIR%\%APP_NAME%.exe
echo.
echo Next steps:
echo   1. Copy folder to a fixed path, e.g. D:\Apps\MouseEffectTool
echo   2. Run MouseEffectTool.exe
echo   3. Run install-autostart.bat
echo   4. Sign out or reboot to verify
echo.
pause
endlocal
exit /b 0

:write_helpers
> "%DIST_DIR%\start.bat" (
  echo @echo off
  echo cd /d "%%~dp0"
  echo start "" "%%~dp0%APP_NAME%.exe"
)

> "%DIST_DIR%\restore-cursor.bat" (
  echo @echo off
  echo cd /d "%%~dp0"
  echo if exist "%%~dp0tools\MouseBridge.exe" ^(
  echo   "%%~dp0tools\MouseBridge.exe" --restore-cursor
  echo   echo Cursor restored.
  echo ^) else ^(
  echo   echo MouseBridge.exe not found.
  echo ^)
  echo pause
)

> "%DIST_DIR%\install-autostart.bat" (
  echo @echo off
  echo setlocal
  echo set "EXE=%%~dp0%APP_NAME%.exe"
  echo if not exist "%%EXE%%" ^(
  echo   echo EXE not found: %%EXE%%
  echo   pause
  echo   exit /b 1
  echo ^)
  echo reg add "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v "%APP_NAME%" /t REG_SZ /d "\"%%EXE%%\"" /f ^>nul
  echo echo Autostart installed: %APP_NAME%
  echo echo Path: %%EXE%%
  echo pause
)

> "%DIST_DIR%\uninstall-autostart.bat" (
  echo @echo off
  echo reg delete "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v "%APP_NAME%" /f ^>nul 2^>nul
  echo echo Autostart removed: %APP_NAME%
  echo pause
)
exit /b 0
