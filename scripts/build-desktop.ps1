# Builds the Kalshi Advisor desktop app (the window, tray icon and quit) and points the desktop shortcut at it.
# Only needed after changing something in desktop\. The engine, dashboard, edge and bot do not need this.
#
#   powershell -ExecutionPolicy Bypass -File scripts\build-desktop.ps1     (or: npm run desktop:build)
#
# Needs Rust (https://rustup.rs) and the Visual Studio C++ build tools, the same as Ember and Command.
# The first build takes several minutes; later ones are quick.

$ErrorActionPreference = 'Stop'
$Project = Split-Path -Parent $PSScriptRoot
$Desktop = Join-Path $Project 'desktop'
$env:Path += ";$env:USERPROFILE\.cargo\bin"
# Fewer parallel compile jobs: this PC runs short of memory.
if (-not $env:CARGO_BUILD_JOBS) { $env:CARGO_BUILD_JOBS = '4' }

if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) { throw 'Rust was not found. Install it from https://rustup.rs, then run this again.' }
$exe = Join-Path $Desktop 'Kalshi Advisor.exe'
if (Get-Process | Where-Object { $_.Path -eq $exe }) { throw 'Kalshi Advisor is open. Shut it down first (right-click the tray icon), then run this again.' }

Push-Location $Desktop
try {
  & (Join-Path $Project 'node_modules\.bin\tauri.cmd') build --no-bundle
  if ($LASTEXITCODE -ne 0) { throw 'The desktop build failed.' }
} finally {
  Pop-Location
}

Copy-Item (Join-Path $Desktop 'src-tauri\target\release\kalshi-advisor.exe') $exe -Force
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'install-shortcut.ps1')
Write-Host "Built $exe"
