param(
    [string]$ValidDate = "2026-09-07T00:00:00"
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$cli = Join-Path $root ".venv\Scripts\copernicusmarine.exe"
$output = Join-Path $root "data\copernicus"
$common = @(
    "--minimum-longitude", "-180", "--maximum-longitude", "179.9167",
    "--minimum-latitude", "-80", "--maximum-latitude", "90",
    "--minimum-depth", "0", "--maximum-depth", "1",
    "--start-datetime", $ValidDate, "--end-datetime", $ValidDate,
    "--coordinates-selection-method", "nearest",
    "--output-directory", $output,
    "--netcdf-compression-level", "4", "--overwrite"
)
$requests = @(
    @{ Dataset = "cmems_mod_glo_phy-cur_anfc_0.083deg_P1D-m"; Variables = @("uo", "vo"); Filename = "global_surface_currents_native.nc" },
    @{ Dataset = "cmems_mod_glo_phy-thetao_anfc_0.083deg_P1D-m"; Variables = @("thetao"); Filename = "global_surface_temperature_native.nc" },
    @{ Dataset = "cmems_mod_glo_phy-so_anfc_0.083deg_P1D-m"; Variables = @("so"); Filename = "global_surface_salinity_native.nc" }
)

foreach ($request in $requests) {
    $arguments = @("subset", "--dataset-id", $request.Dataset)
    foreach ($variable in $request.Variables) { $arguments += @("--variable", $variable) }
    $arguments += $common + @("--output-filename", $request.Filename)
    Write-Host "Downloading $($request.Filename)" -ForegroundColor Cyan
    & $cli @arguments
    if ($LASTEXITCODE -ne 0) { throw "Copernicus download failed for $($request.Filename)" }
}

Write-Host "Global surface bundle is ready in $output" -ForegroundColor Green
