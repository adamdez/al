$ErrorActionPreference = "Stop"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$alRoot = Resolve-Path (Join-Path $scriptDir "..\..\..")
$logDir = Join-Path $alRoot ".tmp"
$logFile = Join-Path $logDir "desktop-companion-relay-loop.log"

New-Item -ItemType Directory -Force -Path $logDir | Out-Null
Set-Location $alRoot

"[$(Get-Date -Format o)] Starting AL desktop companion relay loop." | Add-Content -Path $logFile
& npx tsx apps/desktop-companion/src/index.ts relay-loop 2>&1 |
  ForEach-Object { "[$(Get-Date -Format o)] $_" } |
  Out-File -FilePath $logFile -Append -Encoding utf8
