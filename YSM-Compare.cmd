@echo off
setlocal EnableExtensions DisableDelayedExpansion
"%SystemRoot%\System32\chcp.com" 65001 >nul
set "runner=node"
if exist "%~dp0runtime\node.exe" set "runner=%~dp0runtime\node.exe"
if "%~1"=="" goto usage
if not "%~2"=="" goto usage
"%runner%" "%~dp0scripts\ysm-compare.mjs" --game "%~f1"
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
