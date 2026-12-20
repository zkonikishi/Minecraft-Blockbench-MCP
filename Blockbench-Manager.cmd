@echo off
setlocal DisableDelayedExpansion
"%SystemRoot%\System32\chcp.com" 65001 >nul
set "runner=node"
if exist "%~dp0runtime\node.exe" set "runner=%~dp0runtime\node.exe"
set "ROOT=%~dp0"
set "HOME_MCP=%~dp0..\Blockbench-MCP-local"
if defined BLOCKBENCH_MCP_HOME set "HOME_MCP=%BLOCKBENCH_MCP_HOME%"
if not exist "%ROOT%manifest.json" (
 echo Please extract the release package first.
 pause
 exit /b 1
)
echo Minecraft Blockbench MCP
echo Home: "%HOME_MCP%"
echo 1 Install or upgrade   2 Check   3 Rollback   4 Start relay   5 Test connection   6 Repair   7 Exit
choice /C 1234567 /N
if errorlevel 7 exit /b
if errorlevel 6 (set "ACTION=repair"&goto run)
if errorlevel 5 (set "ACTION=doctor"&goto run)
if errorlevel 4 (set "ACTION=run"&goto run)
if errorlevel 3 (set "ACTION=rollback"&goto run)
if errorlevel 2 (set "ACTION=status"&goto run)
set "ACTION=install"
if exist "%HOME_MCP%\active.json" set "ACTION=upgrade"
:run
"%runner%" "%ROOT%scripts\manage.mjs" "%ACTION%" "%HOME_MCP%"
set "RC=%errorlevel%"
pause
exit /b %RC%
