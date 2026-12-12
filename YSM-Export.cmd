@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
set "BLOCKBENCH_YSM_DESKTOP=1"
set "rc=0"
if not "%~1"=="" goto many
node "%~dp0scripts\ysm-export.mjs"
if errorlevel 1 set "rc=1"
goto finish
:many
node "%~dp0scripts\ysm-export.mjs" "%~f1"
if errorlevel 1 set "rc=1"
shift /1
if not "%~1"=="" goto many
:finish
if not "%rc%"=="0" echo Export failed for one or more files. Check Node.js 22+ and the inputs.
pause
exit /b %rc%
