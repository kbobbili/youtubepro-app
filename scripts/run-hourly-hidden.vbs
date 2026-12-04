' Use wscript.exe (the GUI host) so no console is created for the launcher.
' Hide PowerShell at process creation; -WindowStyle alone can hide it too late.
Option Explicit
Dim shell, fso, script, command, argument
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
script = fso.BuildPath(fso.GetParentFolderName(WScript.ScriptFullName), "run-hourly.ps1")
command = Quote(shell.ExpandEnvironmentStrings("%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe")) _
    & " -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File " & Quote(script)
' Forward script options, including -Simulate, for checks without engine/API calls.
For Each argument In WScript.Arguments
    command = command & " " & Quote(argument)
Next
' Wait for completion and propagate failures so Scheduler tracks the whole run.
WScript.Quit shell.Run(command, 0, True)

Function Quote(value)
    If InStr(value, Chr(34)) > 0 Then WScript.Quit 2
    Quote = Chr(34) & value & Chr(34)
End Function
