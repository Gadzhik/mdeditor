# MD Editor for Windows: one command to start it. Run it through mdeditor.cmd:
#
#   mdeditor            build (if needed), start the server and open the editor window
#   mdeditor <file>     open a .md or .pdf file in the installed app
#   mdeditor serve      only start the server and print its address (open it in any browser)
#   mdeditor stop       stop the background server
#   mdeditor status     show whether the server is running
#   mdeditor install    add "Open with MD Editor" to the Explorer context menu of .md and .pdf files
#   mdeditor uninstall  remove the context menu entries
#   mdeditor default    register MD Editor for .md and .pdf and open Settings to make it the default
#   mdeditor undefault  remove that registration and show the previous default apps
#
# The port can be changed with MDEDITOR_PORT (default 4317).
# install and default need MD Editor installed as an app (PWA) in Chrome or Edge;
# if it is not, the editor opens in the browser so you can click Install.
#
# This file is kept ASCII-only: Windows PowerShell 5.1 reads scripts without a BOM as ANSI.

# no param() block: it would treat --help and -h as parameter names
$Command = if ($args.Count -gt 0) { [string]$args[0] } else { '' }
$Arg = if ($args.Count -gt 1) { [string]$args[1] } else { '' }

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 3

$AppDir = $PSScriptRoot
$Port = if ($env:MDEDITOR_PORT) { $env:MDEDITOR_PORT } else { '4317' }
$Url = "http://localhost:$Port/" # the app's origin: keep it stable, the installed app is tied to it
# checks go to the IPv4 address the server listens on: on Windows a refused
# connection to ::1 (where localhost resolves first) only fails after ~2 seconds
$ProbeUrl = "http://127.0.0.1:$Port/"
$RunDir = Join-Path $env:LOCALAPPDATA 'mdeditor'
$PidFile = Join-Path $RunDir 'server.pid'
$LogFile = Join-Path $RunDir 'server.log'
$PrevDefaults = Join-Path $RunDir 'previous-defaults.txt'
$AppName = 'MD Editor'
$ProgId = 'MDEditor.Document'
$CapKey = 'HKCU:\Software\MDEditor\Capabilities'
$Classes = 'HKCU:\Software\Classes'
$MdExts = @('.md', '.markdown', '.mdown', '.mkd')
$AllExts = $MdExts + '.pdf'
$VerbKey = 'MDEditor'

function Fail([string]$msg) {
  [Console]::Error.WriteLine("mdeditor: $msg")
  exit 1
}

# --- Build and server -----------------------------------------------------------

function Test-ServerUp {
  try {
    $r = Invoke-WebRequest -Uri $ProbeUrl -UseBasicParsing -TimeoutSec 2
    return $r.Content -match '<title>MD Editor'
  } catch {
    return $false
  }
}

function Test-PortBusy {
  try {
    Invoke-WebRequest -Uri $ProbeUrl -UseBasicParsing -TimeoutSec 2 | Out-Null
    return $true
  } catch [System.Net.WebException] {
    # an HTTP error still means something answers on the port
    return $null -ne $_.Exception.Response
  } catch {
    return $false
  }
}

function Assert-Built {
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Fail 'Node.js not found (version 20+ is required)' }
  Push-Location $AppDir
  try {
    if (-not (Test-Path 'node_modules')) {
      Write-Host 'Installing dependencies...'
      & npm.cmd install --no-fund --no-audit
      if ($LASTEXITCODE) { Fail 'npm install failed' }
    }
    # rebuild only if the sources are newer than the build
    $built = Get-Item 'dist\index.html' -ErrorAction SilentlyContinue
    $newer = $null
    if ($built) {
      $newer = Get-ChildItem 'src', 'public', 'index.html', 'vite.config.ts', 'package.json' -Recurse -File |
        Where-Object { $_.LastWriteTime -gt $built.LastWriteTime } | Select-Object -First 1
    }
    if (-not $built -or $newer) {
      Write-Host 'Building...'
      & npm.cmd run build --silent | Out-Null
      if ($LASTEXITCODE) { Fail "build failed, run 'npm run build' in $AppDir" }
    }
  } finally {
    Pop-Location
  }
}

function Start-Server {
  if (Test-ServerUp) { return }
  if (Test-PortBusy) { Fail "port $Port is used by another application; pick another one: set MDEDITOR_PORT=4318" }
  New-Item -ItemType Directory -Force $RunDir | Out-Null
  $vite = Join-Path $AppDir 'node_modules\vite\bin\vite.js'
  # a hidden window of its own, so the server outlives this script and its console
  $p = Start-Process node -ArgumentList "`"$vite`" preview --port $Port --strictPort --host 127.0.0.1" `
    -WorkingDirectory $AppDir -WindowStyle Hidden -RedirectStandardOutput $LogFile -RedirectStandardError "$LogFile.err" -PassThru
  for ($i = 0; $i -lt 50; $i++) {
    if (Test-ServerUp) {
      Set-Content $PidFile $p.Id
      return
    }
    Start-Sleep -Milliseconds 100
  }
  Fail "the server did not start, see $LogFile"
}

function Stop-Server {
  $id = Get-Content $PidFile -ErrorAction SilentlyContinue
  Remove-Item $PidFile -ErrorAction SilentlyContinue
  $p = if ($id) { Get-Process -Id $id -ErrorAction SilentlyContinue } else { $null }
  if ($p) {
    Stop-Process -Id $p.Id -Force
    Write-Host 'Server stopped'
  } else {
    Write-Host 'Server is not running'
  }
}

# --- Browser and installed app --------------------------------------------------

# A registry value, or $null if the key or value is missing ('' is the default value).
function Get-RegValue([string]$key, [string]$name) {
  $item = Get-Item -LiteralPath $key -ErrorAction SilentlyContinue
  if ($item) { return $item.GetValue($name) }
  return $null
}

function Find-Browser {
  foreach ($exe in 'chrome.exe', 'msedge.exe', 'brave.exe', 'vivaldi.exe') {
    foreach ($hive in 'HKCU:', 'HKLM:') {
      $k = "$hive\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\$exe"
      $path = Get-RegValue $k ''
      if ($path) { $path = $path.Trim('"') }
      if ($path -and (Test-Path $path)) { return $path }
    }
  }
  return $null
}

# The Start menu shortcut Chrome or Edge creates when MD Editor is installed as an app.
function Find-App {
  $shell = New-Object -ComObject WScript.Shell
  $dirs = @([Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('CommonPrograms'))
  foreach ($d in $dirs) {
    foreach ($f in Get-ChildItem $d -Recurse -Filter "$AppName.lnk" -ErrorAction SilentlyContinue) {
      $l = $shell.CreateShortcut($f.FullName)
      if ($l.Arguments -match '--app-id=') {
        $icon = ($l.IconLocation -replace ',-?\d+$', '')
        if (-not $icon -or -not (Test-Path $icon)) { $icon = $l.TargetPath }
        $id = [regex]::Match($l.Arguments, '--app-id=(\S+)').Groups[1].Value
        return [pscustomobject]@{ Target = $l.TargetPath; Args = $l.Arguments; Icon = $icon; Id = $id }
      }
    }
  }
  return $null
}

function Open-Window([string]$file) {
  $app = Find-App
  if ($app) {
    $a = $app.Args
    if ($file) { $a += " `"$((Resolve-Path -LiteralPath $file).Path)`"" }
    Start-Process $app.Target -ArgumentList $a
    return
  }
  if ($file) { Fail "opening files needs MD Editor installed as an app: run 'mdeditor default' first" }
  $b = Find-Browser
  if ($b) { Start-Process $b -ArgumentList "--app=$Url" } else { Start-Process $Url }
}

# Without the installed app: open the editor in a normal browser window (installing is not
# offered in an --app window) and explain what to do.
function Request-Install([string]$then) {
  $b = Find-Browser
  if (-not $b) { Fail 'a Chromium-based browser is required (Chrome, Edge, Brave)' }
  Assert-Built
  Start-Server
  Start-Process $b -ArgumentList "--new-window $Url"
  Write-Host 'First install MD Editor as an app. In the browser window that opened,'
  Write-Host 'click the Install button on the editor toolbar (or the install icon'
  Write-Host 'in the address bar), then run again:'
  Write-Host ''
  Write-Host "  mdeditor $then"
  exit 1
}

# The file type Chrome or Edge registered for the installed app's file handlers, if any.
# Reusing it keeps a single "MD Editor" in the Open with list.
function Find-BrowserProgId($app, [string]$ext) {
  $item = Get-Item -LiteralPath "$Classes\$ext\OpenWithProgids" -ErrorAction SilentlyContinue
  if (-not $item) { return $null }
  foreach ($name in $item.GetValueNames()) {
    $cmd = Get-RegValue "$Classes\$name\shell\open\command" ''
    if ($cmd -and $cmd -match [regex]::Escape("--app-id=$($app.Id)")) { return $name }
  }
  return $null
}

# Command line that opens a file in the installed app: the browser's own launcher if it
# registered one, otherwise the Start menu shortcut's target.
function Get-OpenCommand($app) {
  foreach ($e in $AllExts) {
    $prog = Find-BrowserProgId $app $e
    if ($prog) { return Get-RegValue "$Classes\$prog\shell\open\command" '' }
  }
  return "`"$($app.Target)`" $($app.Args) `"%1`""
}

function Update-Shell {
  # SHChangeNotify(SHCNE_ASSOCCHANGED): Explorer re-reads associations and menus
  if (-not ('MdEditor.Shell' -as [type])) {
    Add-Type -Namespace MdEditor -Name Shell -MemberDefinition '[DllImport("shell32.dll")] public static extern void SHChangeNotify(int e, uint f, System.IntPtr a, System.IntPtr b);'
  }
  [MdEditor.Shell]::SHChangeNotify(0x08000000, 0, [IntPtr]::Zero, [IntPtr]::Zero)
}

function Set-RegDefault([string]$key, [string]$value) {
  New-Item -Path $key -Force | Out-Null
  Set-ItemProperty -Path $key -Name '(default)' -Value $value
}

# --- Context menu ---------------------------------------------------------------

function Install-ContextMenu {
  $app = Find-App
  if (-not $app) { Request-Install 'install' }
  foreach ($e in $AllExts) {
    $k = "$Classes\SystemFileAssociations\$e\shell\$VerbKey"
    Set-RegDefault $k "Open with $AppName"
    Set-ItemProperty $k -Name 'Icon' -Value $app.Icon
    Set-RegDefault "$k\command" (Get-OpenCommand $app)
  }
  Update-Shell
  Write-Host "Done: the context menu of .md and .pdf files now has 'Open with $AppName'."
  Write-Host "On Windows 11 it is under 'Show more options' (Shift+F10); 'Open with' in the"
  Write-Host 'short menu also lists MD Editor.'
}

function Uninstall-ContextMenu {
  foreach ($e in $AllExts) {
    Remove-Item "$Classes\SystemFileAssociations\$e\shell\$VerbKey" -Recurse -ErrorAction SilentlyContinue
  }
  Update-Shell
  Write-Host 'Context menu entries removed'
}

# --- Default app ----------------------------------------------------------------

function Get-CurrentDefault([string]$ext) {
  $base = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\$ext"
  foreach ($k in "$base\UserChoiceLatest\ProgId", "$base\UserChoiceLatest", "$base\UserChoice") {
    $v = Get-RegValue $k 'ProgId'
    if ($v) { return $v }
  }
  return ''
}

function Register-Default {
  $app = Find-App
  if (-not $app) { Request-Install 'default' }
  New-Item -ItemType Directory -Force $RunDir | Out-Null
  # remember the previous apps once, so that undefault can show exactly those
  if (-not (Test-Path $PrevDefaults)) {
    $AllExts | ForEach-Object {
      $cur = Get-CurrentDefault $_
      if ($cur -eq $ProgId -or $cur -eq (Find-BrowserProgId $app $_)) { $cur = '' }
      "$_=$cur"
    } | Set-Content $PrevDefaults
  }

  # the browser's file type where it registered one, otherwise a file type of our own
  $assoc = [ordered]@{}
  foreach ($e in $AllExts) {
    $prog = Find-BrowserProgId $app $e
    if (-not $prog) {
      $prog = $ProgId
      if (-not (Test-Path "$Classes\$ProgId")) {
        $cmd = Get-OpenCommand $app
        Set-RegDefault "$Classes\$ProgId" "$AppName document"
        Set-RegDefault "$Classes\$ProgId\DefaultIcon" $app.Icon
        Set-RegDefault "$Classes\$ProgId\shell\open\command" $cmd
        Set-ItemProperty "$Classes\$ProgId\shell\open" -Name 'FriendlyAppName' -Value $AppName
      }
      New-Item "$Classes\$e\OpenWithProgids" -Force | Out-Null
      New-ItemProperty "$Classes\$e\OpenWithProgids" -Name $ProgId -Value ([byte[]]@()) -PropertyType None -Force | Out-Null
    }
    $assoc[$e] = $prog
  }

  # registered application: gives MD Editor its own page in Settings > Default apps
  New-Item "$CapKey\FileAssociations" -Force | Out-Null
  Set-ItemProperty $CapKey -Name 'ApplicationName' -Value $AppName
  Set-ItemProperty $CapKey -Name 'ApplicationDescription' -Value 'Markdown editor and PDF reader'
  Set-ItemProperty $CapKey -Name 'ApplicationIcon' -Value $app.Icon
  foreach ($e in $AllExts) { Set-ItemProperty "$CapKey\FileAssociations" -Name $e -Value $assoc[$e] }
  New-Item 'HKCU:\Software\RegisteredApplications' -Force | Out-Null
  Set-ItemProperty 'HKCU:\Software\RegisteredApplications' -Name $AppName -Value 'Software\MDEditor\Capabilities'
  Update-Shell

  # Windows lets only the user change default apps, so finish in Settings
  Start-Process "ms-settings:defaultapps?registeredAppUser=$([uri]::EscapeDataString($AppName))"
  Write-Host "MD Editor is registered for $($AllExts -join ', ')."
  Write-Host 'Windows only lets you change default apps yourself: in the Settings page that'
  Write-Host "opened, click 'Set default' at the top (or pick MD Editor for .md and .pdf one by one)."
  Write-Host 'To undo: mdeditor undefault'
}

function Unregister-Default {
  foreach ($e in $AllExts) {
    Remove-ItemProperty "$Classes\$e\OpenWithProgids" -Name $ProgId -ErrorAction SilentlyContinue
  }
  Remove-Item "$Classes\$ProgId" -Recurse -ErrorAction SilentlyContinue
  Remove-Item 'HKCU:\Software\MDEditor' -Recurse -ErrorAction SilentlyContinue
  Remove-ItemProperty 'HKCU:\Software\RegisteredApplications' -Name $AppName -ErrorAction SilentlyContinue
  Update-Shell
  Write-Host 'MD Editor is no longer registered as a default app.'
  if (Test-Path $PrevDefaults) {
    Write-Host 'Previous default apps:'
    Get-Content $PrevDefaults | ForEach-Object {
      $e, $p = $_ -split '=', 2
      if ($p) { Write-Host "  $e -> $p" } else { Write-Host "  $e -> (unknown)" }
    }
    Remove-Item $PrevDefaults
  }
  Write-Host 'Windows asks which app to use the next time such a file is opened;'
  Write-Host 'you can also pick one in Settings > Apps > Default apps.'
  Start-Process 'ms-settings:defaultapps'
}

# --- Commands -------------------------------------------------------------------

switch ($Command) {
  { $_ -in '', 'open' } {
    if ($Arg) { Open-Window $Arg } else { Assert-Built; Start-Server; Open-Window '' }
  }
  'serve' { Assert-Built; Start-Server; Write-Host $Url }
  'stop' { Stop-Server }
  'status' { if (Test-ServerUp) { Write-Host "Running: $Url" } else { Write-Host 'Not running' } }
  'install' { Install-ContextMenu }
  'uninstall' { Uninstall-ContextMenu }
  'default' { Register-Default }
  'undefault' { Unregister-Default }
  { $_ -in '-h', '--help', 'help', '/?' } {
    Get-Content $PSCommandPath | Select-Object -First 15 | ForEach-Object { $_ -replace '^# ?', '' }
  }
  default {
    if (Test-Path -LiteralPath $Command -PathType Leaf) { Open-Window $Command }
    else { Fail "unknown command '$Command', see mdeditor --help" }
  }
}
