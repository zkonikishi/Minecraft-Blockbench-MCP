@echo off
setlocal EnableExtensions DisableDelayedExpansion
"%SystemRoot%\System32\chcp.com" 65001 >nul
set "runner=node"
if exist "%~dp0runtime\node.exe" set "runner=%~dp0runtime\node.exe"
set "rc=0"
if not "%~1"=="" goto files
"%runner%" --max-old-space-size=6144 "%~dp0scripts\ysm-drop.mjs"
if errorlevel 1 set "rc=1"
goto done
:files
"%runner%" --max-old-space-size=6144 "%~dp0scripts\ysm-drop.mjs" "%~f1"
if errorlevel 1 set "rc=1"
shift /1
if not "%~1"=="" goto files
:done
pause
exit /b %rc%
