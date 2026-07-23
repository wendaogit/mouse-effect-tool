@echo off
chcp 65001 >nul
set "APP_NAME=MouseEffectTool"
reg delete "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v "%APP_NAME%" /f >nul 2>nul
echo 已取消开机自启：%APP_NAME%
pause
