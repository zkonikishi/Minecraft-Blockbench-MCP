@echo off
setlocal DisableDelayedExpansion
"%SystemRoot%\System32\chcp.com" 65001 >nul
set "runner=node"
if exist "%~dp0runtime\node.exe" set "runner=%~dp0runtime\node.exe"
if "%~1"=="" (
  echo Drag a directory of YSM files onto this script.
  pause
  exit /b 1
)
"%runner%" "%~dp0scripts\ysm-export.mjs" --batch "%~f1"
set "rc=%errorlevel%"
pause
exit /b %rc%
