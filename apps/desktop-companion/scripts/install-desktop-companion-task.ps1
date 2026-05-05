$ErrorActionPreference = "Stop"

$taskName = "AL Desktop Companion Relay Loop"
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$runner = Resolve-Path (Join-Path $scriptDir "run-desktop-companion-relay-loop.ps1")

function Install-StartupShortcut {
  $startup = [Environment]::GetFolderPath("Startup")
  $linkPath = Join-Path $startup "AL Desktop Companion Relay Loop.lnk"
  $wsh = New-Object -ComObject WScript.Shell
  $link = $wsh.CreateShortcut($linkPath)
  $link.TargetPath = "powershell.exe"
  $link.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$runner`""
  $link.WorkingDirectory = Resolve-Path (Join-Path $scriptDir "..\..\..")
  $link.WindowStyle = 7
  $link.Description = "Keeps AL's desktop companion online for mobile chat, local files, and Codex CLI jobs."
  $link.Save()

  Start-Process powershell.exe -WindowStyle Hidden -ArgumentList @(
    "-NoProfile",
    "-ExecutionPolicy",
    "Bypass",
    "-File",
    $runner
  )

  [PSCustomObject]@{
    Mode = "StartupShortcut"
    Path = $linkPath
    State = "Started"
  }
}

try {
  $action = New-ScheduledTaskAction `
    -Execute "powershell.exe" `
    -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$runner`""

  $trigger = New-ScheduledTaskTrigger -AtLogOn
  $settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Days 7) `
    -RestartCount 999 `
    -RestartInterval (New-TimeSpan -Minutes 1)

  $principal = New-ScheduledTaskPrincipal `
    -UserId $env:USERNAME `
    -LogonType Interactive `
    -RunLevel Limited

  Register-ScheduledTask `
    -TaskName $taskName `
    -Action $action `
    -Trigger $trigger `
    -Settings $settings `
    -Principal $principal `
    -Description "Keeps AL's desktop companion online for mobile chat, local files, and Codex CLI jobs." `
    -Force | Out-Null

  Start-ScheduledTask -TaskName $taskName
  Get-ScheduledTask -TaskName $taskName | Select-Object @{Name = "Mode"; Expression = { "TaskScheduler" } }, TaskName, State
} catch {
  Write-Warning "Task Scheduler install failed; falling back to the user's Startup folder. Detail: $($_.Exception.Message)"
  Install-StartupShortcut
}
