@echo off
setlocal DisableDelayedExpansion
"%SystemRoot%\System32\chcp.com" 65001 >nul
set "runner=node"
if exist "%~dp0runtime\node.exe" set "runner=%~dp0runtime\node.exe"
if defined BLOCKBENCH_MCP_NODE set "runner=%BLOCKBENCH_MCP_NODE%"
"%runner%" "%~dp0scripts\platform.mjs" %*
set "RC=%errorlevel%"
if "%~1"=="" pause
exit /b %RC%
