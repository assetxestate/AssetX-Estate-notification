' Accounting inbox watcher: runs scripts\accounting-daily.ps1 -Quick with no window and waits for it to finish.
' Started every minute by the Task Scheduler task "AssetX Accounting Watch" (registered once with scripts\accounting-watch-setup.ps1).
' Waiting keeps the task "running", so Task Scheduler does not start a second copy while Claude is still filing.
Set fso = CreateObject("Scripting.FileSystemObject")
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
rootDir = fso.GetParentFolderName(scriptDir)
Set shell = CreateObject("WScript.Shell")
shell.CurrentDirectory = rootDir
cmd = "powershell.exe -NoProfile -ExecutionPolicy Bypass -File """ & scriptDir & "\accounting-daily.ps1"" -Quick"
WScript.Quit shell.Run(cmd, 0, True)
