@echo off
rem MD Editor for Windows: runs mdeditor.ps1 next to this file. See "mdeditor --help".
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0mdeditor.ps1" %*
