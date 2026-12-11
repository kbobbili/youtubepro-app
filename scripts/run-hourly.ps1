# Hourly SportsCenter run. Registered with Windows Task Scheduler by scripts/register-task.ps1.
# Overlap is prevented by the engine's lock file.
#
# Failure isolation is per collection, not all-or-nothing:
# - Each sport's discovery runs independently; a failed or incomplete run is logged and the chain continues.
#   The catalog marks that sport's collections incomplete while still updating healthy collections.
# - The catalog reads stored state, so it always runs. Nothing is published to YouTube (turned off 2026-12-11).
# - The NFL all-teams diagnostic is measurement only and always runs last.
# The script exits with the first non-zero code (diagnostic excluded) so Task Scheduler records the failure.
#
# Scripted dry check (no engine calls):
#   ./scripts/run-hourly.ps1 -Simulate -SimulateFail discover-nfl -LogDir $env:TEMP\sc-check
param(
  [switch]$Simulate,
  [string[]]$SimulateFail = @(),
  [string]$LogDir
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if (-not $LogDir) { $LogDir = Join-Path $root 'data\logs' }
New-Item -ItemType Directory -Force $LogDir | Out-Null
$tsx = Join-Path $root 'node_modules\tsx\dist\cli.mjs'
$cli = Join-Path $root 'engine\src\cli.ts'
# Node writes UTF-8; decode it as UTF-8 so symbols such as "·" and "→" are not garbled in the log.
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

# The shared daily log (scripts/log.ps1): this chain's lines are tagged [sports].
. (Join-Path $PSScriptRoot 'log.ps1')
function Write-Log([string]$text) { Write-DailyLog $LogDir "$((Get-Date).ToUniversalTime().ToString('o')) [sports] $text" }
Remove-OldDailyLogs $LogDir

# Each step is written as one block (header, output, exit code), so the server's lines never land inside it.
function Invoke-Step([string]$name, [string[]]$engineArgs) {
  $header = ":: [$name] $($engineArgs -join ' ')   (started $((Get-Date).ToUniversalTime().ToString('HH:mm:ss'))Z)"
  if ($Simulate) {
    $code = if ($SimulateFail -contains $name) { 3 } else { 0 }
    $output = '(simulated)'
  } else {
    $ErrorActionPreference = 'Continue' # stderr from node is captured, not fatal
    $output = (& node $tsx $cli @engineArgs 2>&1 | Out-String).TrimEnd()
    $code = $LASTEXITCODE
  }
  Write-Log "$header`n$output`nexit=$code"
  return $code
}

# Personal chain, in order. One discover step per sport.
$personal = @(
  @{ name = 'discover-nfl'; args = @('discover', 'nfl', '--days', '7', '--kind', 'prospective') },
  @{ name = 'discover-f1'; args = @('discover', 'f1', '--days', '7', '--kind', 'prospective') },
  @{ name = 'discover-soccer'; args = @('discover', 'soccer', '--days', '7', '--kind', 'prospective') },
  @{ name = 'discover-tennis'; args = @('discover', 'tennis', '--days', '7', '--kind', 'prospective') },
  @{ name = 'discover-cricket'; args = @('discover', 'cricket', '--days', '7', '--kind', 'prospective') },
  @{ name = 'discover-nba'; args = @('discover', 'nba', '--days', '7', '--kind', 'prospective') },
  @{ name = 'discover-mlb'; args = @('discover', 'mlb', '--days', '7', '--kind', 'prospective') },
  # Catalog revalidates retained videos (YouTube API key) and writes data/prod/sports-catalog.json, the sports app's
  # input; incomplete collections are recorded inside it. YouTube publishing (sync-playlists) was turned off 2026-12-11.
  @{ name = 'catalog'; args = @('catalog') }
)
$diagnostic = @{ name = 'diagnostic'; args = @('discover', 'nfl', '--days', '7', '--kind', 'prospective', '--all-teams') }

Set-Location $root
$exitCode = 0
$failed = @()
foreach ($step in $personal) {
  $code = Invoke-Step $step.name $step.args
  if ($code -eq 0) { continue }
  $failed += "$($step.name)=$code"
  if ($exitCode -eq 0) { $exitCode = $code }
}

$code = Invoke-Step $diagnostic.name $diagnostic.args
if ($code -ne 0) { Write-Log "Diagnostic run exit=$code (measurement only; does not affect the exit code)." }
if ($failed.Count) { Write-Log "CHAIN DONE WITH FAILURES: $($failed -join ', ')" } else { Write-Log "CHAIN OK" }
exit $exitCode
