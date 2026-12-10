# OceanLens Scientific Methods and Limitations

## Data representation

The canonical field order is `(time, depth, latitude, longitude)`. Depth is positive downward. Longitudes, latitudes, and depths are physical coordinate arrays rather than assumed texture indices. Invalid and land cells remain masked; they are never converted into zero-valued ocean samples.

The browser receives a bounded, quantized display buffer with scale and offset. This buffer is only for visualization. Numerical calculations use the original floating-point arrays.

## Profile comparison

An observation is matched to the nearest supported model time and interpolated horizontally and vertically. A conservative mask policy rejects interpolation whenever a required corner is invalid. Results include accepted and rejected counts, time offset, source, QC description, and an independence statement.

For the two-depth operational subset, the complete range-screened OSMC cast is retained for display, but residuals are evaluated only at downloaded Copernicus depth levels bracketed by that cast. OceanLens never creates intermediate model levels solely to make the comparison curve look denser. The reported spatial distance is from the observation to the nearest source-grid node; field values are bilinearly sampled at the observation coordinate.

The deterministic fixture is a software known-answer case, not scientific validation. GLORYS may assimilate in-situ observations; comparisons against it must be described as held-out agreement unless independence is demonstrated.

## Measurement-assisted fields

The operational base field is Copernicus Marine GLO12, an approximately 1/12-degree global analysis and forecast system. GLO12 is already a data-assimilating product. OceanLens does not replace that assimilation system.

When the user enables measurement assistance, the API requests NOAA OSMC point observations inside the model domain and within 18 hours of the selected timestamp. Temperature and salinity observations must pass physical-range checks and match the displayed depth within 12 m at the surface or the larger of 25 m and 15% of target depth below the surface. Only the nearest eligible sample in depth and time from each platform is retained, preventing high-frequency platforms from dominating the correction.

At each retained observation, OceanLens bilinearly samples the base analysis and calculates an innovation (`observation - analysis`). Innovations larger than 5 degrees Celsius or 5 salinity units are rejected. Accepted innovations are spread locally with a temporally weighted Gaussian kernel over a 220 km radius scale. Cells without enough local support retain the original GLO12 value, and source land/invalid masks are preserved.

Current correction uses direct OSMC eastward/northward velocity measurements when available. At the surface, consecutive drifting-buoy positions separated by 30 minutes to 12 hours can add displacement-derived constraints after a 3 m/s speed check. These estimates include windage and are explicitly labelled as such. Vector innovations above 1.5 m/s are rejected and accepted innovations use a 280 km Gaussian radius scale. If a depth has no eligible current observations, OceanLens returns the unmodified GLO12 current field rather than fabricating a correction.

The displayed support value is a kernel-weight confidence indicator, not calibrated forecast probability or accuracy. Measurement assistance is a local statistical residual correction, not 3D-Var, 4D-Var, EnKF, or a guaranteed ground-truth reconstruction.

## Particle integration

The default is passive transport at a declared fixed depth. An optional regional multi-depth mode updates particle depth using equivalent-sphere buoyancy and settling; neither mode resolves the circulation equations. The solver uses RK2 midpoint integration. Eastward and northward velocities are metres per second. Displacement is converted to spherical latitude/longitude using Earth radius `6,371,008.8 m` and midpoint latitude for longitude scaling.

Velocity is interpolated over nonuniform depth, horizontal coordinates, and adjacent source times. The fixture has daily frames. A run stops at the end of temporal support and does not loop or extrapolate the source.

For constant isotropic diffusivity `K`, independent east/north stochastic displacement uses standard deviation `sqrt(2*K*dt)`. The random seed is stored in the manifest. Cross-device bitwise identity is not claimed.

Segments are sampled at bounded fractions before accepting a movement so a particle cannot jump directly through a thin masked barrier in one accepted step. Status is exactly one of active, beached, exited, or invalid; counts must sum to the release total.

Global Simulate can use one native 1/12-degree Copernicus GLO12 surface snapshot as a time-frozen diagnostic or the downloaded sampled 1° hourly overview for time-varying surface transport. Neither is a native-resolution, depth-resolved global coastal forecast. Longitude interpolation and particle state wrap across the antimeridian instead of treating it as a model boundary. The Copernicus wet mask excludes land and unsupported cells. The downloaded GEBCO subset adds water-column constraints only inside its Indian Ocean coverage; it is not misrepresented as global bathymetric support.

Before Simulate runs, the release-support endpoint checks the selected source, time and requested depth with the same wet-cell/current/GEBCO point resolver as the solver. The interface shows any relocation and blocks unsupported centers or relocations greater than 25 km. The actual release disk is sampled separately during the run and may still fail if too much of it is dry or lacks complete fields. This checks numerical input support, not real-world drift accuracy.

## River-plume volume-budget experiment

The Harvey evidence includes a separate diagnostic of the prescribed salinity
source before any OceanLens release is added. Daily retrospective Copernicus
salinity is interpolated to the two QC-filtered 2 m GCOOS buoy locations and
then to matched observation hours. Event changes use separate 24 August model
and 22–24 August observed baselines. The resulting source mismatch is not an
OceanLens prediction score, and possible source assimilation of the buoys has
not been ruled out. Run `uv run python -m scripts.diagnose_harvey_source_salinity`
to regenerate its hashed report from cached inputs.

A paired retrospective follow-up runs the same depth-resolved single-Brazos
release over evolving daily source T/S rather than frozen pre-event T/S. The
ambient-only and release values are sampled at identical QC-filtered buoy
hours and 2 m depths; a UTC-day block resampling describes sampling variation
in their absolute-error difference. Run
`uv run python -m scripts.compare_harvey_dynamic_ambient` to regenerate it.
This comparison can double-count a flood signal already in reanalysis and is
not a past-only forecast or a clean independent validation.

The downloaded 2017 subset encodes daily times at 00:00 UTC, although the
[product manual](https://catalogue.marine.copernicus.eu/documents/PUM/CMEMS-GLO-PUM-001-030.pdf)
describes the daily mean over midnight-to-midnight centered at noon. The
source-salinity diagnostic therefore collocates observations with −12, 0 and
+12 h nominal time-label offsets as a sensitivity check, without modifying
the original data or rerunning the plume. The two-site conclusion is unchanged.
The [Mercator GLORYS12V1 product sheet](https://www.mercator-ocean.eu/wp-content/uploads/2017/06/PRODUCT-sheet-_GLORYS12V1_GLORYS12_v1.pdf)
lists climatological runoff and CORA in-situ T/S-profile assimilation. It
does not establish whether these specific GCOOS time series entered CORA.

The screen accepts a constant discharge or a piecewise-linear discharge
hydrograph. The latter is integrated over each hourly tracer step. The gridded
freshwater field is a finite-volume tracer, not a density map reconstructed from
display particles. Water moves across wet cell faces under source currents;
wet coast faces are closed and outer grid edges are open. The source wet mask
and available GEBCO depth constrain transport. When the downloaded source has
supported shallow depth levels, a water-column solve also exchanges tracer
between layers under an assumed vertical diffusivity.

Display particles use the same source currents but are a separate stochastic
trajectory representation. For a supplied hydrograph, equal-volume display
parcels are emitted at cumulative-volume quantiles, rounded to the integration
step; a constant-discharge pulse uses uniformly staggered emission. Their
number and display limit do not change the finite-volume tracer. The parcels
are not individual fluid cells and their paths need not match a salinity contour.

For cell area A, assumed mixing depth H, and freshwater volume F, the freshwater
fraction is F / (A H + F). H is capped by local GEBCO water depth where available.
Temperature and practical salinity are volume-weighted between the timestamped
ambient field and user river values. This approximation assumes equal density
and heat capacity; it is not TEOS-10 conservative-temperature thermodynamics.
It models diagnostic mixing under prescribed currents without solving river
momentum, buoyancy feedback, resolved vertical flow, or inundation. The optional
water-column exchange is diffusive and its coefficient is an assumption.

Freshwater balance is checked as released = in-grid + exited + unresolved
volume; the current finite-volume model does not assign a separate coast-retained
volume. Surface frames use 96 by 96 cells over a trajectory-scouted extent, with
cell areas calculated on a sphere. Spatial resolution, grid-domain containment
and convergence still require evaluation. Values outside source support stay
null. Colour opacity and displayed trajectory count do not enter the tracer
calculation.

The frontend offers the source baseline, ocean with release, and their difference
at each saved hour. Legacy saved runs retain their old reconstruction and should
be rerun to obtain the current finite-volume budget and hydrograph-timed display parcels.
Before a new run, `/api/v1/datasets/{dataset_id}/release-support` checks the
requested point against the selected source's wet mask, current support and
available GEBCO depth. It returns any model-grid relocation up to 150 km;
the UI displays that distance and blocks a run with no supported wet point.
This is an input-integrity check, not verified shore geometry or local skill.

## Rendering implementation

Volume rendering uses a WebGL2 three-dimensional texture and ray marching. Zero is reserved for invalid voxels in the display texture. Volume opacity and transfer functions affect presentation only. Vertical scaling never changes scientific coordinates or solver inputs.

“Isosurface” in the current browser build is a ray-marched scalar band. A production mesh export should use mask-aware marching cubes on the backend and record its resampling resolution.

## Explicit limitations

### Body-property assessment and ML evaluation

Simulate records physical diameter (centimetres), body density and an assumed
water density separately from marker size and release number density. It reports
homogeneous-sphere mass, fully submerged net force and equilibrium submerged
volume fraction. With vertical motion enabled on a multi-depth regional source,
the equivalent-sphere Schiller–Naumann terminal speed, capped at the requested
maximum, updates depth at each RK2 stage; horizontal currents are resampled at
that depth. Source-water density uses TEOS-10 from interpolated temperature,
salinity and pressure when selected. Fixed-depth runs still use the body values
only for a diagnostic. Neither branch has validated real-object drift skill;
windage, waves, body shape and vertical ocean velocity are absent.

`scripts/evaluate_forecast_cases.py --adapt` evaluates the frozen daily residual
checkpoint and a separate predict-before-update supervised candidate. Scores use
cosine-latitude-weighted physical-unit errors and persistence on matched valid
cells. Requested sub-daily leads are rejected as unsupported by daily truth.
The evaluated period is the original monitored validation tail, not an untouched
test set; targets are source analysis rather than independent measurements.
The current training code prevents future target availability entering input
mask channels, but existing checkpoint provenance retains that legacy caveat.

- Interactive particle integration is the tested CPU reference, not an operationally validated body-drift solver. CUDA is currently limited to the separately labelled residual-model training pilot and is not operational forecast evidence.
- The included fixture is synthetic and prominently labelled.
- The CF adapter initially rejects descending, curvilinear, or staggered grids.
- The Argo adapter currently implements the core QC=1 path and a documented pressure-depth approximation; TEOS-10 GSW conversion remains required for production evidence.
- Optional equivalent-sphere vertical particle motion exists, but body shape, windage, waves, resolved vertical ocean velocity, biology, chemistry and pollutant concentration remain unsupported.
- No full circulation solver or operational forecast is included.
- The global view can replay available source frames, but downloaded time/depth coverage is sparse and selection-dependent; it is not a continuously observed global four-dimensional ocean.
