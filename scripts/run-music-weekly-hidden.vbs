' Hidden launcher for the weekly music run (same pattern as run-hourly-hidden.vbs, kept separate so the hourly
' sports chain is never changed by music work). wscript.exe creates no console; PowerShell is hidden at creation.
Option Explicit
Dim shell, fso, script, command, argument
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
script = fso.BuildPath(fso.GetParentFolderName(WScript.ScriptFullName), "run-music-weekly.ps1")
command = Quote(shell.ExpandEnvironmentStrings("%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe")) _
    & " -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File " & Quote(script)
' Forward script options, including -Simulate, for checks without engine/API calls.
For Each argument In WScript.Arguments
    command = command & " " & Quote(argument)
Next
' Wait for completion and propagate the exit code so Scheduler records the result.
WScript.Quit shell.Run(command, 0, True)

Function Quote(value)
    If InStr(value, Chr(34)) > 0 Then WScript.Quit 2
    Quote = Chr(34) & value & Chr(34)
End Function
