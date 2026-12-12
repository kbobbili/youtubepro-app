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
  -ExecutionTimeLimit (New-TimeSpan -Hours 0) -Priority 4
# ExecutionTimeLimit 0 = no limit. Priority 4 = normal: Task Scheduler's default 7 runs the server below normal, which
# measured ~3x slower (docs/11-music/performance-optimizations.md §3).
# Windows also throttles windowless task-started processes onto efficiency cores whatever their priority. Exempt Node
# once, as admin, and again after every Node upgrade (the path names the version):
#   powercfg /powerthrottling disable /path "$env:LOCALAPPDATA\Volta\tools\image\node\<version>\node.exe"
# (<version> as in `node --version` without the v, e.g. 24.19.0.)
# Health's Speed card shows the server build; ~2.5 s+ instead of ~1 s means the exemption is missing.

$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $taskName -Action $action -Trigger @($logon, $watchdog) -Settings $settings `
  -Principal $principal -Description 'Keeps the Muzic music dashboard running (docs/11-music/sharing-and-profiles.md).' | Out-Null

Write-Output "registered: $taskName"
Get-ScheduledTask -TaskName $taskName | Select-Object TaskName, State | Format-Table -AutoSize
