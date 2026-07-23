@echo off
chcp 65001 >nul
cd /d "%~dp0"

REM 源码目录下的开机自启（指向 start.bat / 或打包后的 exe）
set "APP_NAME=MouseEffectTool"
set "TARGET="

if exist "%~dp0dist\MouseEffectTool\MouseEffectTool.exe" (
  set "TARGET=%~dp0dist\MouseEffectTool\MouseEffectTool.exe"
) else if exist "%~dp0..\nw.exe" (
  REM 开发模式：开机启动 start.bat
  set "TARGET=%~dp0start.bat"
)

if not defined TARGET (
  echo 未找到可启动目标。请先运行 build.bat 打包，或确认 nw.exe 存在。
  pause
  exit /b 1
)

reg add "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v "%APP_NAME%" /t REG_SZ /d "\"%TARGET%\"" /f >nul
if errorlevel 1 (
  echo 写入注册表失败。
  pause
  exit /b 1
)

echo 已设置开机自启。
echo 名称：%APP_NAME%
echo 目标：%TARGET%
echo.
echo 取消自启请运行 uninstall-autostart.bat
pause
