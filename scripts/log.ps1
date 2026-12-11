# The shared daily log, PowerShell side (engine/src/music/server-log.ts is the Node side). Dot-source it:
#   . (Join-Path $PSScriptRoot 'log.ps1')
#
# Every process writes to one file per local day, data/logs/YYYY-MM-DD.log, tagging its lines: [sports] the hourly
# chain, [music-weekly] the weekly music run, [service] the dashboard's start script, [muzic] the server. 14 days are
# kept and every writer prunes. Appends use the file system's atomic append and share the file, so concurrent writers
# interleave whole blocks, never characters, and never lock each other out.

$LogDaysKept = 14

function Get-DailyLogFile([string]$Dir) {
  Join-Path $Dir ((Get-Date).ToString('yyyy-MM-dd') + '.log')
}

# Appends $Text (one line or a whole block) to today's file in a single atomic write. Retries briefly; a failed write
# never stops the caller.
function Write-DailyLog([string]$Dir, [string]$Text) {
  $bytes = [System.Text.UTF8Encoding]::new($false).GetBytes($Text + "`n")
  for ($attempt = 0; $attempt -lt 5; $attempt++) {
    try {
      # AppendData (not Write) makes every write land at the end of the file, even with other writers;
      # buffer size 1 sends the whole block in one write.
      $fs = [System.IO.FileStream]::new((Get-DailyLogFile $Dir), [System.IO.FileMode]::Append,
        [System.Security.AccessControl.FileSystemRights]::AppendData, [System.IO.FileShare]'ReadWrite, Delete', 1,
        [System.IO.FileOptions]::None)
      try { $fs.Write($bytes, 0, $bytes.Length) } finally { $fs.Dispose() }
      return
    } catch { Start-Sleep -Milliseconds 100 }
  }
}

# Removes YYYY-MM-DD.log files older than $LogDaysKept days. Other files are never touched; a failure is logged.
function Remove-OldDailyLogs([string]$Dir) {
  try {
    $cutoff = (Get-Date).AddDays(-$LogDaysKept).ToString('yyyy-MM-dd')
    Get-ChildItem -Path $Dir -File | Where-Object { $_.Name -match '^(\d{4}-\d{2}-\d{2})\.log$' -and $Matches[1] -lt $cutoff } |
      Remove-Item -Force -ErrorAction Stop
  } catch { Write-DailyLog $Dir "$((Get-Date).ToUniversalTime().ToString('o')) [log] cleanup failed: $($_.Exception.Message)" }
}
