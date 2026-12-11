# Start the music dashboard (Muzic) unless it is already running (docs/11-music/sharing-and-profiles.md §4).
#
# Called by the "Media Center music dashboard" scheduled task at logon and every 5 minutes as a watchdog, and safe to
# run by hand. Exits at once when something already listens on the port, so it never starts a second copy; a crashed
# server is back within 5 minutes. Same pattern as the sastatv-redirector proxy, which has been reliable on this laptop.
#
#   ./scripts/start-music-dashboard.ps1            start if not running
#   ./scripts/start-music-dashboard.ps1 -Restart   stop the running server, then start it from this shell
#   (day to day, use `pnpm music prod`: it restarts the service through Task Scheduler and shows its log;
#   for development use `pnpm music dev`, a separate server on 4174)
#
# Everything goes to the shared daily log, data/logs/YYYY-MM-DD.log (scripts/log.ps1): the server's lines are tagged
# [muzic], this script's [service]. Node's raw console output (a crash before the server's log is open) is redirected
# to %TEMP%\muzic-service.out/.err, outside data/logs because Windows holds those files open while the server runs;
# this script folds anything in them into the daily log before the next start.
param(
  [int]$Port = 4173,
  [switch]$Restart
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$logDir = Join-Path $root 'data\logs'
New-Item -ItemType Directory -Force $logDir | Out-Null
. (Join-Path $PSScriptRoot 'log.ps1')
function Write-Log([string]$text) { Write-DailyLog $logDir "$((Get-Date).ToUniversalTime().ToString('o')) [service] $text" }

$listening = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
if ($listening -and $Restart) {
  foreach ($procId in ($listening | Select-Object -ExpandProperty OwningProcess -Unique)) {
    Write-Log "restart: stopping pid $procId on port $Port"
    Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
  }
  for ($i = 0; $i -lt 20 -and (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Milliseconds 250 }
  $listening = $null
}
if ($listening) {
  Write-Output "already listening on $Port; nothing to do"
  exit 0
}

# A scheduled task does not always inherit a usable PATH: fall back to Volta's node, then the usual install folder.
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) {
  foreach ($c in @("$env:LOCALAPPDATA\Volta\bin\node.exe", "$env:ProgramFiles\nodejs\node.exe")) { if (Test-Path $c) { $node = $c; break } }
}
if (-not $node) { Write-Log 'no node found'; throw 'no node found' }

$tsx = Join-Path $root 'node_modules\tsx\dist\cli.mjs'
$cli = Join-Path $root 'engine\src\music\cli.ts'
$out = Join-Path $env:TEMP 'muzic-service.out'
$err = Join-Path $env:TEMP 'muzic-service.err'

# The previous run's raw console output (usually empty) goes into the daily log before it is overwritten.
foreach ($f in @($out, $err)) {
  try {
    $text = if (Test-Path $f) { (Get-Content -Raw -Encoding utf8 $f) } else { '' }
    if ($text -and $text.Trim()) { Write-Log "previous run's console output ($(Split-Path -Leaf $f)):`n$($text.TrimEnd())" }
  } catch { Write-Log "could not read $f`: $($_.Exception.Message)" }
}

$env:MUSIC_DASHBOARD_QUIET = '1' # the server logs to the daily file only (the child inherits this)
Start-Process -FilePath $node -ArgumentList @("`"$tsx`"", "`"$cli`"", 'dashboard-serve', '--port', $Port) `
  -WorkingDirectory $root -WindowStyle Hidden `
  -RedirectStandardOutput $out -RedirectStandardError $err

Write-Log "started on port $Port using $node"
Write-Output "started the music dashboard on port $Port using $node"
Write-Output "logs: $logDir"
