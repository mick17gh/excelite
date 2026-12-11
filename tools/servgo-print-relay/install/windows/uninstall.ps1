$ErrorActionPreference = "SilentlyContinue"
$TaskName = "ServGo Print Relay"
$InstallDir = Join-Path $env:LOCALAPPDATA "ServGoPrintRelay"

Stop-ScheduledTask -TaskName $TaskName
Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
  Where-Object { $_.CommandLine -like "*ServGoPrintRelay*server.mjs*" } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Remove-Item -Recurse -Force $InstallDir

Write-Host "ServGo print relay removed." -ForegroundColor Green
