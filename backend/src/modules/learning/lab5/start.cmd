@echo off
setlocal DisableDelayedExpansion
set "PSModulePath=%SystemRoot%\System32\WindowsPowerShell\v1.0\Modules"
set "BDU_BATCH_FILE=%~f0"
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -Command "$f=[IO.File]::ReadAllText($env:BDU_BATCH_FILE); $m=[regex]::Match($f,'(?m)^# BEGIN POWERSHELL\r?$'); & ([scriptblock]::Create($f.Substring($m.Index+$m.Length)))"
if errorlevel 1 pause
exit /b %errorlevel%
# BEGIN POWERSHELL
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$utf8=New-Object Text.UTF8Encoding $false
[Console]::OutputEncoding=$utf8
[Console]::InputEncoding=$utf8
[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12
$env:AWS_PAGER=''
$env:AWS_CLI_AUTO_PROMPT='off'
$env:AWS_CLI_FILE_ENCODING='UTF-8'
$env:AWS_RETRY_MODE='standard'
$env:AWS_MAX_ATTEMPTS='4'
$env:PYTHONUTF8='1'
$origin='__BDU_ORIGIN__'
$promptText='__PROMPT__'
$remoteApi="$origin/api/learning/courses/INF1003/guides/bai-5"
$homeLab=Join-Path $env:LOCALAPPDATA 'BDU\INF1003\lab5'
$region='ap-southeast-1'
$project='inf1003-lab5'
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.IO.Compression
