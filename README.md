<div align="center">

# OceanLens

**A browser-native scientific workspace for ocean data, observation comparison and numerical transport experiments.**

![OceanLens illustrative ocean volume workspace](public/cutaway_clean_volume.png)

<sub>Illustrative design preview — demo data, not a measured ocean field or validated simulation.</sub>

[Capabilities](#capabilities) · [Architecture](#architecture) · [Quick start](#quick-start) · [Scientific evidence](#scientific-evidence) · [Limitations](#limitations)

`React 19` · `TypeScript` · `CesiumJS` · `WebGL2` · `FastAPI` · `NumPy` · `PyTorch`

</div>

## Overview

OceanLens brings ocean-model fields, in-situ observations and reproducible numerical experiments into one interactive environment. Explore temperature, salinity and horizontal currents across space, depth and time; compare model profiles against observations; and investigate passive transport with explicit forcing, physical constraints and uncertainty boundaries.

The repository contains the scientific backend, browser client, data acquisition and validation scripts, and a deterministic software-verification fixture. Real ocean products, operational caches and trained model weights are obtained separately.

## Capabilities

| Workspace | What it does |
| --- | --- |
| **Explore** | Inspect globe-scale fields, regional 3D volumes, depth slices, scalar isosurfaces, current vectors and observing-platform locations. |
| **Compare** | Collocate model fields with observed temperature and salinity profiles; inspect residuals, units, depth support and quality metadata. |
| **Simulate** | Configure seeded passive-particle releases, integrate trajectories using Float64 RK2, inspect particle outcomes and export run evidence. |
| **Disaster Control** | Explore regional surface advection–diffusion screening scenarios with source history, river inputs and explicit limitations. |
| **Model Lab** | Inspect a CUDA-enabled masked residual-forecast pilot and its training/evaluation manifest. |
| **Data** | Inspect data provenance, source coverage, checksums, synthetic-fixture status and observation catalogs. |

### Model–observation comparison

![Illustrative model-observation comparison](public/Details_pahe.jpeg)

*Illustrative comparison interface using demo profiles; plotted values are not measured validation results.*

### Regional transport

![Illustrative regional particle transport](public/simulation_regional_map.png)

*Concept illustration of regional particle trajectories at different depths, not output from a validated experiment.*

## Architecture

```mermaid
flowchart TD
    A[Copernicus Marine / NetCDF] --> D[CF-aware ingestion]
    B[NOAA OSMC / Argo / NDBC] --> E[Observation adapters]
    C[GEBCO bathymetry] --> F[Water-column constraints]
    D --> G[Scientific data store]
    E --> G
    F --> H[Float64 RK2 transport]
    G --> H
    G --> I[Profile comparison / bounded residual correction]
    G --> J[Masked residual forecast pilot]
    H --> K[FastAPI REST API]
    I --> K
    J --> K
    G --> K
    K --> L[React / Cesium / WebGL2 workspace]
```

| Layer | Implementation |
| --- | --- |
| Browser client | React, TypeScript, Vite, CesiumJS, Three.js / WebGL2 |
| API and data contracts | FastAPI, Pydantic, versioned REST endpoints |
| Numerical core | NumPy Float64 RK2, SciPy, xarray, GSW |
| Ingestion | CF-aware regular-grid NetCDF, Argo, Copernicus Marine |
| Observation network | NOAA OSMC, NDBC and OceanOPS platform metadata |
| ML research | Optional CUDA PyTorch residual model with chronological holdout |

### Repository layout

```text
backend/oceanlens/   Scientific API, ingestion, solvers and ML
backend/tests/       Numerical and API regression tests
src/components/     Interactive scientific workspaces
src/services/       Data clients, rendering and field utilities
scripts/            Acquisition, validation and browser QA
configs/            Source-product metadata and example configuration
docs/               Scientific methods and recorded verification
public/             Browser assets and illustrative previews
data/               Local dataset instructions (data excluded)
```

## Quick start

**Requirements:** Python 3.12 or 3.13, [uv](https://docs.astral.sh/uv/), Node.js/npm and a WebGL2-capable browser. CUDA is optional for the ML pilot, not required for the CPU reference solver.

```bash
git clone https://github.com/Akif-Sait/OceanLens-Public.git
cd OceanLens-Public
uv sync --extra science --extra test
npm ci
```

Start the API and frontend in separate terminals:

```bash
uv run oceanlens api
```

```bash
npm run dev -- --host 127.0.0.1
```

Open **http://127.0.0.1:5173**. API documentation is available at **http://127.0.0.1:8000/docs**.

Without downloaded source products, the application uses its deterministic verification fixture. On Windows, the existing `scripts/start-oceanlens.ps1` launcher is also available. Install the optional ML dependencies with `uv sync --extra science --extra test --extra ml` if using the CUDA training pilot.

### Register real datasets

Obtain data under the relevant provider terms. On Linux/macOS:

```bash
export OCEANLENS_DATASET_PATH=/path/to/ocean.nc
export OCEANLENS_ARGO_PATH=/path/to/argo.nc
uv run oceanlens inspect "$OCEANLENS_DATASET_PATH" --argo "$OCEANLENS_ARGO_PATH"
uv run oceanlens api
```

On PowerShell:

```powershell
$env:OCEANLENS_DATASET_PATH = 'C:\oceanlens-data\ocean.nc'
$env:OCEANLENS_ARGO_PATH = 'C:\oceanlens-data\argo.nc'
uv run oceanlens api
```

The Argo path is optional. The adapter expects strictly increasing one-dimensional longitude, latitude and depth coordinates with supported temperature, salinity and horizontal velocity variables. Unsupported grids are rejected rather than silently interpreted. See [local data instructions](data/README.md) and the acquisition scripts. Copernicus login credentials must remain outside the repository.

## Scientific evidence

A previously recorded operational profile agreement audit compared 20 NOAA OSMC profiles across 53 valid model-depth collocations:

| Variable | MAE | RMSE | Bias |
| --- | ---: | ---: | ---: |
| Temperature (°C) | 0.292 | 0.462 | −0.125 |
| Practical salinity (PSS-78) | 0.042 | 0.080 | +0.013 |

These are historical agreement statistics, **not independent forecast validation**: GLO12 may assimilate related observations. No current-vector accuracy percentage or forecast-skill claim follows from these values.

The numerical reference uses seeded experiments, source-time interpolation, wet masks, dateline wrapping, regional bathymetry and explicit terminal particle accounting. See the [scientific methods](docs/SCIENTIFIC_METHODS.md), [recorded verification](docs/VERIFICATION.md) and [profile audit](docs/OPERATIONAL_PROFILE_EVALUATION.json).

### Verify locally

```bash
uv run oceanlens doctor
uv run pytest -q
npm run typecheck
npm run lint
npm run build
```

Some real-data tests require source products that are not distributed. The historical report is not a fresh test result for this release.

## Limitations

OceanLens is a research and software prototype, not an operational ocean forecast, flood or tsunami warning service, spill response system or search-and-rescue product. The passive-particle solver integrates supplied velocity fields rather than solving global ocean circulation from first principles. It does not represent every relevant transport process. The optional ML pilot demonstrates a research pipeline, not independently established forecast skill.

The development API is intended for trusted local use. New on-demand source downloads are disabled by default; existing downloaded windows can still be queried. A trusted local operator can enable new downloads by setting `OCEANLENS_ENABLE_SOURCE_DOWNLOADS=1` before starting the API (PowerShell: `$env:OCEANLENS_ENABLE_SOURCE_DOWNLOADS = '1'`). The single-worker download service limits active jobs to one and retains at most 16 distinct window IDs before operator cleanup. Raw downloader errors stay in local logs. These are application-level safeguards, not a complete disk quota or multi-worker admission controller. Do not expose the API directly to the internet: a public deployment requires authentication, request and resource limits, storage quotas, isolated workers, and a separate security review.

## Data sources and licensing

OceanLens integrates [Copernicus Marine](https://marine.copernicus.eu/), [GEBCO](https://www.gebco.net/), [Argo](https://argo.ucsd.edu/), [NOAA NDBC](https://www.ndbc.noaa.gov/), NOAA OSMC, OceanOPS, [NASA GIBS](https://www.earthdata.nasa.gov/data/visualization/global-imagery-browse-services-gibs) and imagery providers including Esri. Their respective terms, attribution and redistribution requirements apply. This repository does not grant rights to third-party datasets or imagery.

NASA GIBS imagery is acknowledged as provided by NASA's Global Imagery Browse Services, part of its Earth Science Data and Information System (ESDIS). The bundled `public/data/gibs-capabilities.xml` is a service metadata snapshot from the [public WMTS capabilities endpoint](https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/1.0.0/WMTSCapabilities.xml). See [GIBS data-use guidance](https://nasa-gibs.github.io/gibs-api-docs/#data-use-guidance-and-acknowledgements); individual imagery layers may have their own terms. No NASA endorsement is implied.

OceanLens source code is licensed under the [Apache License 2.0](LICENSE).
