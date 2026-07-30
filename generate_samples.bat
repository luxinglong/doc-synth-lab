@echo off
setlocal

set "ROOT=%~dp0"
set "COUNT=%~1"
set "OUT=%~2"

if "%COUNT%"=="" set "COUNT=30"
if "%OUT%"=="" set "OUT=%ROOT%output\samples"

node "%ROOT%scripts\batch_generate.js" --count "%COUNT%" --out "%OUT%"
exit /b %ERRORLEVEL%
