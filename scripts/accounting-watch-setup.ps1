# Run once by the owner: registers the Task Scheduler task "AssetX Accounting Watch".
# Every minute it runs scripts\accounting-watch-hidden.vbs (no window), which checks the accounting inbox
# and calls Claude only when a new file has just arrived by Telegram or LINE.
#   powershell -ExecutionPolicy Bypass -File scripts\accounting-watch-setup.ps1
# Remove:  Unregister-ScheduledTask -TaskName 'AssetX Accounting Watch' -Confirm:$false
$repo = Split-Path -Parent $PSScriptRoot
$vbs = Join-Path $PSScriptRoot 'accounting-watch-hidden.vbs'
$action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument ('"{0}"' -f $vbs) -WorkingDirectory $repo
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 1)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 40) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName 'AssetX Accounting Watch' -Action $action -Trigger $trigger -Settings $settings -Force `
  -Description 'Checks the AssetX accounting inbox every minute; calls Claude only when a new file arrived' | Format-List TaskName, State
