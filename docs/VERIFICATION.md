# OceanLens — Recorded Verification

## Verdict

**Recorded demonstration-grade verification.** The six primary workspaces load from the local application, the operational data path is active, the principal calculations are reproducible, and browser QA completes without application or API errors.

This verdict means demonstration readiness. It does not mean operational forecast certification or “100% ocean accuracy.”

## Verified build

- Web client: production TypeScript/Vite build passes.
- Backend: 24 tests pass, including known-answer trajectories, antimeridian crossing, coastal release resolution, irregular source-time interpolation and flood-plume decay/volume checks.
- Lint: exits successfully on project source and QA scripts; non-blocking legacy warnings remain.
- API: health, datasets, fields, vectors, observations, comparison, instruments, model manifest, particle simulation and disaster simulation endpoints respond.
- Browser: Explore, Compare, Simulate, Disaster Control, Model Lab and Data complete without console or failed API requests.
- Simulation browser path: Global Surface and Regional Depth modes are selectable. A 120-particle global run completes at the default offshore release, renders globe-wide ocean-only current arrows, representative trails and all particle heads, and keeps the whole-Earth camera available for inspection.
- Volume browser path: the operational 481 × 481 × 4 field opens with a live WebGL canvas.
- Disaster browser path: a 300-particle, 72-hour Godavari scenario runs against the 15-frame Copernicus history and renders trajectories, shoreline outcomes, forcing and limitations.

## Accuracy statement

Accuracy has three different meanings and must not be collapsed into one percentage:

1. **Numerical implementation accuracy:** the zero-current test remains stationary within `1e-12` degrees and the constant 0.25 m/s eastward test matches its spherical analytical displacement within `1e-10` degrees. Seeded runs are repeatable and particle counts are conserved across terminal statuses.
2. **Source-grid fidelity:** the global surface mode preserves the native Copernicus wet mask on a 2041 × 4320 grid spanning 80°S–90°N with periodic longitude. The regional 481 × 481 cube retains four native depths: 0.494, 266.040, 1062.440 and 1941.893 m. GEBCO adds regional bathymetric constraints, and a separate 15-day source cube drives historical playback and disaster scenarios.
3. **Ocean agreement audit:** across 20 recent OSMC profiles and 53 valid model-depth collocations, temperature residuals have MAE 0.292 °C, RMSE 0.462 °C and bias -0.125 °C; salinity residuals have MAE 0.042 PSS-78, RMSE 0.080 PSS-78 and bias 0.013 PSS-78. Per-depth results and counts are stored in `docs/OPERATIONAL_PROFILE_EVALUATION.json`.

The profile audit is not independent validation because GLO12 may assimilate these or related observations. No percentage current-vector accuracy is claimed without a held-out drifter, ADCP or HF-radar benchmark.

## Scientific boundaries

- Global Simulate is a single time-frozen GLO12 surface diagnostic; Regional Simulate adds four depth choices inside the Indian Ocean subset. Disaster Control can use the loaded 15-day daily history with interpolation between actual source timestamps.
- Particles are passive and fixed-depth. No vertical velocity, waves, tides, windage, oil chemistry or biology is included.
- Disaster Control is a surface Lagrangian advection-diffusion screening model with user-specified river discharge, temperature and salinity anomalies. It is not river hydraulics, storm surge, inundation, sediment transport or a 3D hydrodynamic forecast.
- GLO12 may assimilate related in-situ records, so OSMC comparison is labelled agreement rather than independent validation.
- The ML artifact proves the CUDA/data/checkpoint pipeline only. Promotion requires multi-year hindcasts and baseline comparison.
- OceanLens consumes public WMS/WMTS imagery but does not yet expose a conformant WMS/WCS service.
- The validated particle solver is Float64 CPU RK2; a CUDA particle path needs parity tests before any speed claim.

## Reproducing the checks

Run the backend tests and frontend typecheck, build and lint commands in the root README. Historical QA screenshots and operational source data are not distributed. This report records earlier results, not a fresh verification of this release.
