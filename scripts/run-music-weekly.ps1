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
$log = Join-Path $LogDir ('music-' + (Get-Date).ToUniversalTime().ToString('yyyy-MM-dd') + '.log')
$tsx = Join-Path $root 'node_modules\tsx\dist\cli.mjs'
$cli = Join-Path $root 'engine\src\music\cli.ts'
# Node writes UTF-8; decode it as UTF-8 so symbols such as "·" and "→" are not garbled in the log.
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

function Write-Log([string]$text) { Add-Content -Path $log -Value $text -Encoding utf8 }

Set-Location $root
Write-Log "`n=== $((Get-Date).ToUniversalTime().ToString('o')) :: [music-weekly] weekly"
if ($Simulate) {
  $code = 0
  Write-Log "(simulated)"
} else {
  $ErrorActionPreference = 'Continue' # stderr from node is captured, not fatal
  $output = & node $tsx $cli weekly 2>&1 | Out-String
  $code = $LASTEXITCODE
  Write-Log $output
}
Write-Log "exit=$code"
exit $code
