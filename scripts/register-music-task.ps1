# Registers the weekly music task for the current user (docs/11-music/plan.md §5.7). Written in Slice 8,
# registered in Phase 5, after the Hindi backfill. Sunday 23:00 local time: outside the hourly sports run's busy
# minutes, and the music budget guard leaves the sports reserve untouched whenever it runs.
# Remove with: Unregister-ScheduledTask -TaskName 'Media Center music weekly' -Confirm:$false
$root = Split-Path -Parent $PSScriptRoot
$script = Join-Path $root 'scripts\run-music-weekly-hidden.vbs'
# A GUI host prevents the console flash that occurs before PowerShell handles -WindowStyle Hidden.
$action = New-ScheduledTaskAction -Execute (Join-Path $env:SystemRoot 'System32\wscript.exe') -Argument "//B //NoLogo `"$script`"" -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Sunday -At '23:00'
# A missed run (laptop asleep) starts as soon as possible; never two at once (music.lock also guards this).
# Claude tagging of a busy week can take a while: allow up to 3 hours.
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 3) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName 'Media Center music weekly' -Action $action -Trigger $trigger -Settings $settings -Description 'Weekly curated music run: films, mirror, This Year, catalog (docs/11-music/plan.md)' -Force | Out-Null
Get-ScheduledTask -TaskName 'Media Center music weekly' | Select-Object TaskName, State
