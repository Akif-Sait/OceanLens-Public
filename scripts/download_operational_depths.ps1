param(
    [string]$ValidDate = "2026-09-07T00:00:00"
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$cli = Join-Path $root ".venv\Scripts\copernicusmarine.exe"
$output = Join-Path $root "data\copernicus"
$requests = @(
    @{ Dataset = "cmems_mod_glo_phy-cur_anfc_0.083deg_P1D-m"; Variables = @("uo", "vo"); Prefix = "currents" },
    @{ Dataset = "cmems_mod_glo_phy-thetao_anfc_0.083deg_P1D-m"; Variables = @("thetao"); Prefix = "temperature" },
    @{ Dataset = "cmems_mod_glo_phy-so_anfc_0.083deg_P1D-m"; Variables = @("so"); Prefix = "salinity" }
)
$depths = @(
    @{ Value = "1062.43994140625"; Label = "1062" },
    @{ Value = "1941.8929443359375"; Label = "1942" }
)

foreach ($request in $requests) {
    foreach ($depth in $depths) {
        $arguments = @(
            "subset", "--dataset-id", $request.Dataset,
            "--minimum-longitude", "60", "--maximum-longitude", "100",
            "--minimum-latitude", "-10", "--maximum-latitude", "30",
            "--minimum-depth", $depth.Value, "--maximum-depth", $depth.Value,
            "--start-datetime", $ValidDate, "--end-datetime", $ValidDate,
            "--coordinates-selection-method", "nearest",
            "--output-directory", $output,
            "--output-filename", "$($request.Prefix)_$($depth.Label)m.nc",
            "--netcdf-compression-level", "4", "--overwrite"
        )
        foreach ($variable in $request.Variables) { $arguments += @("--variable", $variable) }
        Write-Host "Downloading $($request.Prefix) at native $($depth.Value) m"
        & $cli @arguments
        if ($LASTEXITCODE -ne 0) { throw "Copernicus subset failed for $($request.Prefix) $($depth.Label)" }
    }
}
