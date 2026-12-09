# Register the scheduled task that keeps the music dashboard (Muzic) running (docs/11-music/sharing-and-profiles.md §4).
#
# At logon (after 2 minutes, so networking settles) and then every 5 minutes as a watchdog: start-music-dashboard.ps1
# exits at once while the server is listening, so the repeats only act after a crash. Same pattern as the
# sastatv-redirector's "Inflix - start VOD proxy" task. Runs as the current user while signed in; no admin needed.
# Remove with:  Unregister-ScheduledTask -TaskName 'Media Center music dashboard' -Confirm:$false
$taskName = 'Media Center music dashboard'
$script = Join-Path $PSScriptRoot 'start-music-dashboard.ps1'
if (-not (Test-Path $script)) { throw "missing $script" }

Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue

# conhost --headless: launched directly, powershell.exe flashes a console window before -WindowStyle Hidden applies,
# which the 5-minute watchdog would repeat all day.
$action = New-ScheduledTaskAction -Execute "$env:WINDIR\System32\conhost.exe" `
  -Argument "--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`""

$logon = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$logon.Delay = 'PT2M'
$watchdog = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) `
  -RepetitionInterval (New-TimeSpan -Minutes 5) -RepetitionDuration (New-TimeSpan -Days 3650)

$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
  -MultipleInstances IgnoreNew -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 5) `
  -ExecutionTimeLimit (New-TimeSpan -Hours 0)   # 0 = no limit

$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $taskName -Action $action -Trigger @($logon, $watchdog) -Settings $settings `
  -Principal $principal -Description 'Keeps the Muzic music dashboard running (docs/11-music/sharing-and-profiles.md).' | Out-Null

Write-Output "registered: $taskName"
Get-ScheduledTask -TaskName $taskName | Select-Object TaskName, State | Format-Table -AutoSize
