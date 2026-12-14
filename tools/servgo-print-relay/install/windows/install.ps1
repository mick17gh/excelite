# Installs the ServGo print relay as a per-user scheduled task that starts at logon.
# Runs hidden (no console window) so closing a CMD window cannot kill the relay.
# Run via install.cmd (handles execution policy) or: powershell -ExecutionPolicy Bypass -File install.ps1
param(
  [int]$Port = 9312,
  [string]$AllowedOrigins = "",
  # Hub mode: print jobs sent from phones/tablets. Both come from ServGo > Branch > Printers > Add print hub.
  [string]$ServerUrl = "",
  [string]$HubToken = ""
)

$ErrorActionPreference = "Stop"
$TaskName = "ServGo Print Relay"
$InstallDir = Join-Path $env:LOCALAPPDATA "ServGoPrintRelay"
$Source = Resolve-Path (Join-Path $PSScriptRoot "..\..\server.mjs")

$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) {
  Write-Host "Node.js 18+ is required. Install the LTS from https://nodejs.org and run this again." -ForegroundColor Red
  exit 1
}
$major = [int]((& $node --version).TrimStart("v").Split(".")[0])
if ($major -lt 18) {
  Write-Host "Node.js 18+ is required (found $(& $node --version))." -ForegroundColor Red
  exit 1
}

New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
Copy-Item $Source (Join-Path $InstallDir "server.mjs") -Force

# Stop any previous visible/hidden relay before replacing files.
Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -like "*ServGoPrintRelay*server.mjs*" } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

# Small launcher so the task carries the env vars and logs to a file.
$launcherCmd = Join-Path $InstallDir "run-relay.cmd"
@"
@echo off
set PRINT_RELAY_PORT=$Port
set PRINT_RELAY_HOST=127.0.0.1
set PRINT_RELAY_ALLOWED_ORIGINS=$AllowedOrigins
set SERVGO_URL=$ServerUrl
set SERVGO_HUB_TOKEN=$HubToken
"$node" "$InstallDir\server.mjs" >> "$InstallDir\relay.log" 2>&1
"@ | Set-Content -Path $launcherCmd -Encoding ASCII

# VBScript starts the .cmd with window style 0 (hidden) and waits, so Task Scheduler
# tracks the process — and there is no console for the user to close.
$launcherVbs = Join-Path $InstallDir "run-relay-hidden.vbs"
@"
' ServGo print relay — hidden launcher (do not run by double-click; Task Scheduler uses this)
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
' 0 = hide window, True = wait until the relay exits
sh.Run "cmd.exe /c """ & dir & "\run-relay.cmd""", 0, True
"@ | Set-Content -Path $launcherVbs -Encoding ASCII

if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
  Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
}

$action = New-ScheduledTaskAction -Execute "wscript.exe" -Argument "//B `"$launcherVbs`""
$trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -Hidden
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal | Out-Null
Start-ScheduledTask -TaskName $TaskName
Start-Sleep -Seconds 2

try {
  $health = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/health" -TimeoutSec 3
  Write-Host "ServGo print relay $($health.version) is running on http://127.0.0.1:$Port" -ForegroundColor Green
  Write-Host "It runs in the background (no console window). Closing this installer window is safe." -ForegroundColor Green
  if ($HubToken) { Write-Host "Hub mode is on. The hub should show as Online in ServGo shortly." -ForegroundColor Green }
} catch {
  Write-Host "Installed, but the relay did not answer yet. Check $InstallDir\relay.log" -ForegroundColor Yellow
}
