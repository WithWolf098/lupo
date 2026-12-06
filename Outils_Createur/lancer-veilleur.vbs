' Lance le veilleur sans fenêtre (utilisé par la tâche planifiée « Lupo Veilleur MCP »).
Set sh = CreateObject("WScript.Shell")
dossier = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
sh.Run """C:\Program Files\nodejs\node.exe"" """ & dossier & "\veilleur-mcp.mjs""", 0, False
