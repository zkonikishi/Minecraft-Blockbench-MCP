@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
if "%~1"=="" (
  echo Drag a directory of YSM files onto this script.
  pause
  exit /b 1
)
node "%~dp0scripts\ysm-export.mjs" --batch "%~f1"
set "rc=%errorlevel%"
pause
exit /b %rc%
