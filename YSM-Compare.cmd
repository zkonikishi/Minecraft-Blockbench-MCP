@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
if "%~1"=="" goto usage
if not "%~2"=="" goto usage
node "%~dp0scripts\ysm-compare.mjs" --game "%~f1"
set "rc=%errorlevel%"
if "%rc%"=="1" echo Check your recording, original OPEN.bbmodel and runtime.
goto finish
:usage
echo Drop a *.reference.json next to OPEN.bbmodel, then drag the file or folder here.
echo See docs\1.51-1.56.md for instructions.
set "rc=1"
:finish
pause
exit /b %rc%
