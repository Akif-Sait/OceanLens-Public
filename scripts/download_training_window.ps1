param(
    [string]$StartDate = "2026-08-25T00:00:00",
    [string]$EndDate = "2026-09-07T23:59:59"
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$cli = Join-Path $root ".venv\Scripts\copernicusmarine.exe"
$output = Join-Path $root "data\training\copernicus"
New-Item -ItemType Directory -Force -Path $output | Out-Null

$requests = @(
    @{ Dataset = "cmems_mod_glo_phy-cur_anfc_0.083deg_P1D-m"; Variables = @("uo", "vo"); Prefix = "currents" },
    @{ Dataset = "cmems_mod_glo_phy-thetao_anfc_0.083deg_P1D-m"; Variables = @("thetao"); Prefix = "temperature" },
    @{ Dataset = "cmems_mod_glo_phy-so_anfc_0.083deg_P1D-m"; Variables = @("so"); Prefix = "salinity" }
)
$depths = @(
    @{ Value = "0.49402499198913574"; Label = "0m" },
    @{ Value = "266.0403137207031"; Label = "266m" }
)

foreach ($request in $requests) {
    foreach ($depth in $depths) {
        $arguments = @(
            "subset",
            "--dataset-id", $request.Dataset,
            "--minimum-longitude", "70",
            "--maximum-longitude", "90",
            "--minimum-latitude", "0",
            "--maximum-latitude", "20",
            "--minimum-depth", $depth.Value,
            "--maximum-depth", $depth.Value,
            "--start-datetime", $StartDate,
            "--end-datetime", $EndDate,
            "--coordinates-selection-method", "nearest",
            "--output-directory", $output,
            "--output-filename", "$($request.Prefix)_$($depth.Label).nc",
            "--netcdf-compression-level", "4",
            "--overwrite"
        )
        foreach ($variable in $request.Variables) {
            $arguments += @("--variable", $variable)
        }
        Write-Host "Downloading $($request.Prefix) at $($depth.Value) m..."
        & $cli @arguments
        if ($LASTEXITCODE -ne 0) {
            throw "Copernicus subset failed for $($request.Prefix) $($depth.Label)"
        }
    }
}

Write-Host "Training window downloaded to $output"
