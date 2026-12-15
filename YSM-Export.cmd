@echo off
setlocal EnableExtensions DisableDelayedExpansion
"%SystemRoot%\System32\chcp.com" 65001 >nul
set "runner=node"
if exist "%~dp0runtime\node.exe" set "runner=%~dp0runtime\node.exe"
set "BLOCKBENCH_YSM_DESKTOP=1"
set "rc=0"
if not "%~1"=="" goto many
"%runner%" "%~dp0scripts\ysm-export.mjs"
if errorlevel 1 set "rc=1"
goto finish
:many
"%runner%" "%~dp0scripts\ysm-export.mjs" "%~f1"
if errorlevel 1 set "rc=1"
shift /1
if not "%~1"=="" goto many
:finish
if not "%rc%"=="0" echo Export failed for one or more files. Check Node.js 22+ and the inputs.
pause
exit /b %rc%
