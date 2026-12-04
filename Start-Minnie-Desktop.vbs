Set WshShell = CreateObject("WScript.Shell")
On Error Resume Next
WshShell.Environment("Process").Remove("ELECTRON_RUN_AS_NODE")
On Error GoTo 0
WshShell.CurrentDirectory = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
WshShell.Run Chr(34) & WshShell.CurrentDirectory & "\node_modules\electron\dist\electron.exe" & Chr(34) & " .", 1, False
