# Creates "Kalshi Advisor" on the Windows desktop with the app icon.
# It opens the desktop app (desktop\Kalshi Advisor.exe: its own window and tray icon) once that has been built with
# scripts\build-desktop.ps1, and otherwise falls back to scripts\launch.ps1 (starts the app and opens it in Chrome).
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$desktop = [Environment]::GetFolderPath('Desktop')   # resolves OneDrive-redirected desktops too
$path = Join-Path $desktop 'Kalshi Advisor.lnk'
$app = Join-Path $root 'desktop\Kalshi Advisor.exe'
$shell = New-Object -ComObject WScript.Shell
$link = $shell.CreateShortcut($path)
$link.WorkingDirectory = $root
$link.WindowStyle = 1
if (Test-Path $app) {
  $link.TargetPath = $app
  $link.Arguments = ''
  $link.IconLocation = "$app,0"
  $link.Description = 'Open Kalshi Advisor'
  $kind = 'the desktop app'
} else {
  $link.TargetPath = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
  $link.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$root\scripts\launch.ps1`""
  $link.IconLocation = "$root\assets\kalshi-advisor.ico,0"
  $link.Description = 'Start Kalshi Advisor and open it in Chrome'
  $kind = 'the browser version (build the desktop app with scripts\build-desktop.ps1)'
}
$link.Save()
Write-Host "Shortcut created: $path (opens $kind)"
