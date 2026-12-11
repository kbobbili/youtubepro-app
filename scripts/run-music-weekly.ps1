# Weekly music run (docs/11-music/plan.md §5.7). Registered by scripts/register-music-task.ps1 (Phase 5).
# Never part of the hourly sports chain (ADR-020): music holds its own music.lock and spends YouTube quota only
# through its budget guard, which always leaves the sports reserve untouched.
#
# `pnpm music weekly` runs films → mirror → recent → catalog (roll-over) for config weekly.languages.
# Publishing is deferred until the YouTube quota increase; once Slice 7 lands it joins the weekly command itself.
# Exit codes: 0 done or stopped cleanly at the budget/quota, 3 degraded, 4 needs the user, 2 failed.
#
# Scripted dry check (no engine calls):
#   ./scripts/run-music-weekly.ps1 -Simulate -LogDir $env:TEMP\music-check
param(
  [switch]$Simulate,
  [string]$LogDir
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if (-not $LogDir) { $LogDir = Join-Path $root 'data\logs' }
New-Item -ItemType Directory -Force $LogDir | Out-Null
$tsx = Join-Path $root 'node_modules\tsx\dist\cli.mjs'
$cli = Join-Path $root 'engine\src\music\cli.ts'
# Node writes UTF-8; decode it as UTF-8 so symbols such as "·" and "→" are not garbled in the log.
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

# The shared daily log (scripts/log.ps1): this run's lines are tagged [music-weekly]. The run's history also stays
# in the database (Health), so 14 days of log lines are enough.
. (Join-Path $PSScriptRoot 'log.ps1')
function Write-Log([string]$text) { Write-DailyLog $LogDir "$((Get-Date).ToUniversalTime().ToString('o')) [music-weekly] $text" }
Remove-OldDailyLogs $LogDir

Set-Location $root
Write-Log ':: [music-weekly] weekly: started'
if ($Simulate) {
  $code = 0
  $output = '(simulated)'
} else {
  $ErrorActionPreference = 'Continue' # stderr from node is captured, not fatal
  $output = (& node $tsx $cli weekly 2>&1 | Out-String).TrimEnd()
  $code = $LASTEXITCODE
}
Write-Log ":: [music-weekly] weekly: finished`n$output`nexit=$code" # one block, so other writers' lines stay outside it
exit $code
