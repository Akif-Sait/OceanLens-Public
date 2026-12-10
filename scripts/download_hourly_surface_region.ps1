param(
  [string]$StartTime = '2026-09-21T00:00:00Z',
  [string]$EndTime = '2026-09-29T12:00:00Z',
  [double]$West = 70,
  [double]$East = 90,
  [double]$South = 0,
  [double]$North = 20,
  [string]$OutputName = 'oceanlens_indian_hourly_surface.nc'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$start = [DateTimeOffset]::Parse($StartTime).ToUniversalTime()
$end = [DateTimeOffset]::Parse($EndTime).ToUniversalTime()
if ($end -le $start -or ($end - $start).TotalHours -gt 240) { throw 'Choose a positive window of at most 240 hours.' }
if ($East -le $West -or $North -le $South -or ($East - $West) -gt 40 -or ($North - $South) -gt 40) { throw 'Choose a regular region no larger than 40° by 40°.' }
if ([IO.Path]::GetFileName($OutputName) -ne $OutputName -or -not $OutputName.EndsWith('.nc')) { throw 'OutputName must be a plain .nc filename.' }

$cli = Join-Path $root '.venv\Scripts\copernicusmarine.exe'
$output = Join-Path $root 'data\copernicus'
& $cli subset `
  --dataset-id 'cmems_mod_glo_phy_anfc_0.083deg_PT1H-m' `
  --variable 'thetao' --variable 'so' --variable 'uo' --variable 'vo' `
  --minimum-longitude $West --maximum-longitude $East `
  --minimum-latitude $South --maximum-latitude $North `
  --minimum-depth 0 --maximum-depth 1 `
  --start-datetime $start.ToString('yyyy-MM-ddTHH:mm:ssZ') `
  --end-datetime $end.ToString('yyyy-MM-ddTHH:mm:ssZ') `
  --coordinates-selection-method nearest `
  --output-directory $output --output-filename $OutputName `
  --netcdf-compression-level 4 --overwrite
if ($LASTEXITCODE -ne 0) { throw 'Copernicus hourly subset failed.' }
Write-Output (Join-Path $output $OutputName)
