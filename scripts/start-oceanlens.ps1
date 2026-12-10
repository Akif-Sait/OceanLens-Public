param(
  [switch]$SkipInstall
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if (-not $SkipInstall) {
  uv sync --extra science --extra test
  npm install
}

Write-Host 'Starting OceanLens API at http://127.0.0.1:8000' -ForegroundColor Cyan
$api = Start-Process -FilePath 'uv.exe' -ArgumentList @('run', 'oceanlens', 'api') -WorkingDirectory $root -WindowStyle Hidden -PassThru
try {
  Start-Sleep -Seconds 2
  Write-Host 'Starting OceanLens web client at http://127.0.0.1:5173' -ForegroundColor Cyan
  npm run dev -- --host 127.0.0.1
}
finally {
  if (-not $api.HasExited) { Stop-Process -Id $api.Id }
}
