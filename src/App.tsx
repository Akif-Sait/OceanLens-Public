import React, { useState, useRef, useEffect, useCallback } from 'react';
import * as Cesium from 'cesium';
import { GlobeViewer } from './components/GlobeViewer';
import { SearchOverlay } from './components/SearchOverlay';
import { NavRail } from './components/NavRail';
import { LayersDrawer } from './components/LayersDrawer';
import { OceanWorkbench } from './components/OceanWorkbench';
import { VoyagerDrawer } from './components/VoyagerDrawer';
import { MeasureTool } from './components/MeasureTool';
import { PlacemarksDrawer } from './components/PlacemarksDrawer';
import { ControlsOverlay } from './components/ControlsOverlay';
import { StatusBar } from './components/StatusBar';
import { MooringModal } from './components/MooringModal';
import { AboutModal } from './components/AboutModal';
import { ScientificExplore } from './components/ScientificExplore';
import { ScientificCompare } from './components/ScientificCompare';
import { ScientificSimulation } from './components/ScientificSimulation';
import { ScientificDisaster } from './components/ScientificDisaster';
import { ScientificEmptyWorkspace } from './components/ScientificEmptyWorkspace';
import {
  ActiveDrawer,
  BasemapId,
  Coordinates,
  OceanSample,
  OverlayOptions,
  Placemark,
  OceanCutawayConfig,
  OceanCutawayRegion,
  GlobalOceanConfig,
  ActiveAppMode,
  HardwareProfile,
  SimulationConfig,
} from './types';
import { MooringStation } from './services/oceanData';
import { CUTAWAY_REGIONS } from './services/oceanCutawayData';
import { scientificApi, type ScientificHealth, type ScientificSimulationResult } from './services/scientificApi';
import { Cpu, Waves, HelpCircle, Settings, SunMedium, X } from 'lucide-react';

export function App() {
  const globeViewerRef = useRef<Cesium.Viewer | null>(null);

  // Basemap & Layer Overlays
  const [basemapId, setBasemapId] = useState<BasemapId>('esri-satellite');
  const [gibsDate, setGibsDate] = useState<string>('2024-05-01');
  const [overlays, setOverlays] = useState<OverlayOptions>({
    labels: true,
    borders: true,
    terrain3D: false,
    nightLights: false,  // Earth at night
    atmosphere: true,    // Planetary atmosphere scattering
    sunLighting: false,  // Even daylight illumination across poles and all latitudes
    graticule: false,
  });

  // Camera & Navigation State
  const [cameraHeading, setCameraHeading] = useState<number>(0);
  const [cameraPitch, setCameraPitch] = useState<number>(-80);
  const [cameraHeight, setCameraHeight] = useState<number>(12000000);
  const [is3D, setIs3D] = useState<boolean>(true);

  // Real-time Cursor Readout State
  const [coordinates, setCoordinates] = useState<Coordinates | null>(null);
  const [oceanSample, setOceanSample] = useState<OceanSample | null>(null);

  // Active UI Drawer
  const [activeDrawer, setActiveDrawer] = useState<ActiveDrawer>('none');
  const [isAboutOpen, setIsAboutOpen] = useState<boolean>(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [liveCelestialTime, setLiveCelestialTime] = useState(true);
  const [clockOffsetHours, setClockOffsetHours] = useState(0);
  const [selectedMooring, setSelectedMooring] = useState<MooringStation | null>(null);

  // Ocean Science Features
  const [waterColumnBoxPos, setWaterColumnBoxPos] = useState<{ lat: number; lon: number } | null>(null);
  const [showCurrents, setShowCurrents] = useState<boolean>(false);
  const [showMoorings, setShowMoorings] = useState<boolean>(false);

  // OceanLens 3D Cutaway State (Initialized with Indian Ocean matching Image 3)
  const [cutawayConfig, setCutawayConfig] = useState<OceanCutawayConfig>({
    enabled: false,
    region: 'indian-ocean',
    variable: 'temperature',
    displayMode: 'volume',
    depthSliceM: 250,
    volumeOpacity: 0.6,
    verticalExaggeration: 100,
    showCurrents: true,
    showArgo: true,
    showBathymetry: true,
    activeArgoFloatId: 'argo-demo-03',
    timelineDate: '2024-06-04',
    isPlaying: false,
  });

  // Global Ocean Translucency / Drained Seafloor State
  const [globalOceanConfig, setGlobalOceanConfig] = useState<GlobalOceanConfig>({
    waterTranslucency: 1.0,
    enableBathymetryRelief: true,
  });

  // Active App Mode (Explore | Compare | Simulate | Model Lab | Data)
  const [activeMode, setActiveMode] = useState<ActiveAppMode>('explore');
  const [compareObservationId, setCompareObservationId] = useState<string | undefined>();
  const [exploreViewMode, setExploreViewMode] = useState<'globe' | 'volume'>('globe');
  const [hardwareProfile] = useState<HardwareProfile>('ultra');
  const [scientificHealth, setScientificHealth] = useState<ScientificHealth | null>(null);

  const handleOpenCompare = useCallback((observationId?: string) => {
    setCompareObservationId(observationId);
    setActiveMode('compare');
  }, []);

  useEffect(() => {
    scientificApi.health().then(setScientificHealth).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (activeMode === 'explore') return;
    const viewer = globeViewerRef.current;
    if (!viewer || viewer.isDestroyed()) return;
    viewer.entities.removeById('oceanlens-scientific-surface');
    for (const entity of [...viewer.entities.values]) {
      const id = String(entity.id ?? '');
      if (id.startsWith('oceanlens-current-') || id.startsWith('oceanlens-osmc-')) viewer.entities.remove(entity);
    }
    viewer.scene.requestRender();
  }, [activeMode]);

  // Multi-Depth Current & In-Situ Particle Simulation State
  const [simulationConfig, setSimulationConfig] = useState<SimulationConfig>({
    enabled: true,
    releaseLat: 8.8,
    releaseLon: 75.0,
    releaseRadiusKm: 2,
    experiment: 'compare-two',
    particles: 120,
    particleSize: 3,
    durationHours: 6,
    diffusivity: 10,
    seed: 42,
    solver: 'RK2',
    computeDevice: 'gpu',
    selectedDepths: [0, 250],
    searchRadiusKm: 5000,
    isPlaying: false,
    currentTimeHour: 6,
    playbackSpeed: 1,
  });

  const [isPickingCoordinates, setIsPickingCoordinates] = useState<boolean>(false);
  const [scientificSimulationResult, setScientificSimulationResult] = useState<ScientificSimulationResult | null>(null);


  const handlePickReleaseCoordinates = (lat: number, lon: number) => {
    setSimulationConfig((prev) => ({
      ...prev,
      releaseLat: Number(lat.toFixed(4)),
      releaseLon: Number(lon.toFixed(4)),
    }));
    setIsPickingCoordinates(false);
  };

  // Measurement State
  const [measureMode, setMeasureMode] = useState<'none' | 'distance' | 'area'>('none');
  const [measurePoints, setMeasurePoints] = useState<Cesium.Cartesian3[]>([]);

  // Placemarks State with LocalStorage
  const [placemarks, setPlacemarks] = useState<Placemark[]>(() => {
    try {
      const saved = localStorage.getItem('terranova_placemarks');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('terranova_placemarks', JSON.stringify(placemarks));
    } catch (e) {
      console.error(e);
    }
  }, [placemarks]);

  // Camera Flight Helper
  const handleFlyTo = (
    lat: number,
    lon: number,
    height: number = 350000,
    heading: number = 0,
    pitch: number = -60,
    duration: number = 2.0
  ) => {
    const viewer = globeViewerRef.current;
    if (!viewer || viewer.isDestroyed()) return;

    if (duration <= 0) {
      viewer.camera.setView({
        destination: Cesium.Cartesian3.fromDegrees(lon, lat, height),
        orientation: {
          heading: Cesium.Math.toRadians(heading),
          pitch: Cesium.Math.toRadians(pitch),
          roll: 0.0,
        },
      });
      try {
        viewer.scene.requestRender();
      } catch (_) {}
      return;
    }

    viewer.camera.flyTo({
      destination: Cesium.Cartesian3.fromDegrees(lon, lat, height),
      orientation: {
        heading: Cesium.Math.toRadians(heading),
        pitch: Cesium.Math.toRadians(pitch),
        roll: 0.0,
      },
      duration,
    });
    try {
      viewer.scene.requestRender();
    } catch (_) {}
  };

  const handleOpenCutaway = (region: OceanCutawayRegion = 'indian-ocean', duration: number = 2.0) => {
    setActiveDrawer('none');
    const regData = CUTAWAY_REGIONS[region];
    setCutawayConfig((prev) => ({
      ...prev,
      enabled: true,
      region,
      activeArgoFloatId: regData?.floats[0]?.id || null,
    }));
    if (regData) {
      handleFlyTo(
        regData.camera.lat,
        regData.camera.lon,
        regData.camera.height,
        regData.camera.heading,
        regData.camera.pitch,
        duration
      );
    }
  };

  const handleFlyToRelease = (latitude = simulationConfig.releaseLat, longitude = simulationConfig.releaseLon) => {
    handleFlyTo(
      latitude,
      longitude,
      550000,
      0,
      -82
    );
  };

  const handleViewGlobalSimulation = () => {
    handleFlyTo(12, 0, 20_000_000, 0, -90);
  };

  const handleSimulationPlaybackHourChange = useCallback((currentTimeHour: number) => {
    setSimulationConfig((previous) => ({ ...previous, currentTimeHour }));
  }, []);

  const handleSimulationDurationChange = useCallback((durationHours: number) => {
    setSimulationConfig((previous) => ({ ...previous, durationHours, currentTimeHour: Math.min(previous.currentTimeHour, durationHours) }));
  }, []);

  // Reset Camera North
  const handleResetNorth = () => {
    const viewer = globeViewerRef.current;
    if (!viewer) return;

    const currentPos = viewer.camera.positionCartographic;
    if (!currentPos) return;

    const safePitch = typeof viewer.camera.pitch === 'number' && !isNaN(viewer.camera.pitch)
      ? viewer.camera.pitch
      : -1.396; // ~-80 deg

    viewer.camera.flyTo({
      destination: Cesium.Cartesian3.fromRadians(
        currentPos.longitude,
        currentPos.latitude,
        currentPos.height || 9500000
      ),
      orientation: {
        heading: 0.0,
        pitch: safePitch,
        roll: 0.0,
      },
      duration: 1.0,
    });
  };

  // Zoom In
  const handleZoomIn = () => {
    const viewer = globeViewerRef.current;
    if (!viewer) return;
    const pos = viewer.camera.positionCartographic;
    const h = pos && typeof pos.height === 'number' ? pos.height : 10000000;
    viewer.camera.zoomIn(h * 0.4);
  };

  // Zoom Out
  const handleZoomOut = () => {
    const viewer = globeViewerRef.current;
    if (!viewer) return;
    const pos = viewer.camera.positionCartographic;
    const h = pos && typeof pos.height === 'number' ? pos.height : 10000000;
    viewer.camera.zoomOut(h * 0.5);
  };

  // Tilt Camera (toggle horizon oblique angle)
  const handleTiltToggle = () => {
    const viewer = globeViewerRef.current;
    if (!viewer) return;

    const pitch = viewer.camera.pitch;
    const currentPitchDeg = typeof pitch === 'number' && !isNaN(pitch) ? (pitch * 180.0) / Math.PI : -80;
    const targetPitchDeg = currentPitchDeg < -60 ? -35 : -85;

    const currentPos = viewer.camera.positionCartographic;
    if (!currentPos) return;

    viewer.camera.flyTo({
      destination: Cesium.Cartesian3.fromRadians(
        currentPos.longitude,
        currentPos.latitude,
        currentPos.height || 9500000
      ),
      orientation: {
        heading: typeof viewer.camera.heading === 'number' ? viewer.camera.heading : 0.0,
        pitch: (targetPitchDeg * Math.PI) / 180.0,
        roll: 0.0,
      },
      duration: 1.2,
    });
  };

  // Home: Reset to Indian Ocean
  const handleHome = () => {
    handleFlyTo(15.0, 82.0, 12000000.0, 0, -90);
  };

  // Locate User GPS
  const handleLocateUser = () => {
    if (!navigator.geolocation) {
      alert('Geolocation is not supported by your browser.');
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        handleFlyTo(pos.coords.latitude, pos.coords.longitude, 12000, 0, -50);
      },
      (err) => {
        console.warn('Geolocation failed:', err);
        // Fallback to New Delhi / India
        handleFlyTo(28.6139, 77.2090, 85000, 0, -55);
      },
      { timeout: 8000 }
    );
  };

  // Toggle 2D / 3D
  const handleToggle2D3D = () => {
    const viewer = globeViewerRef.current;
    if (!viewer) return;

    if (is3D) {
      viewer.scene.morphTo2D(1.5);
      setIs3D(false);
    } else {
      viewer.scene.morphTo3D(1.5);
      setIs3D(true);
    }
  };

  const handleToggleOverlay = (key: keyof OverlayOptions) => {
    setOverlays((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleAddMeasurePoint = (pt: Cesium.Cartesian3) => {
    if (measureMode !== 'none') {
      setMeasurePoints((prev) => [...prev, pt]);
    }
  };

  const handleAddPlacemark = (mark: Placemark) => {
    setPlacemarks((prev) => [mark, ...prev]);
  };

  const handleDeletePlacemark = (id: string) => {
    setPlacemarks((prev) => prev.filter((p) => p.id !== id));
  };

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-slate-950 font-sans select-none">
      {/* 3D Virtual Globe Viewport */}
      <GlobeViewer
        basemapId={basemapId}
        gibsDate={gibsDate}
        overlays={overlays}
        onCoordinatesChange={setCoordinates}
        onOceanSampleChange={setOceanSample}
        onCameraChange={(h, p, alt) => {
          setCameraHeading(h);
          setCameraPitch(p);
          setCameraHeight(alt);
        }}
        onSelectMooring={setSelectedMooring}
        waterColumnBoxPos={waterColumnBoxPos}
        showCurrents={showCurrents}
        showMoorings={showMoorings}
        measureMode={measureMode}
        measurePoints={measurePoints}
        onAddMeasurePoint={handleAddMeasurePoint}
        globeRef={globeViewerRef}
        cutawayConfig={cutawayConfig}
        onSelectCutawayFloat={(float) =>
          setCutawayConfig((prev) => ({ ...prev, activeArgoFloatId: float ? float.id : null }))
        }
        globalOceanConfig={globalOceanConfig}
        simulationConfig={activeMode === 'simulate' || activeMode === 'disaster' ? simulationConfig : undefined}
        simulationResult={scientificSimulationResult}
        hardwareProfile={hardwareProfile}
        isPickingCoordinates={isPickingCoordinates}
        onPickReleaseCoordinates={handlePickReleaseCoordinates}
      />

      {/* Global scientific workspace navigation */}
      {(
        <header className="absolute top-3 left-4 right-4 z-20 flex items-center justify-between px-4 sm:px-6 py-2.5 rounded-2xl bg-[#091523]/92 backdrop-blur-2xl border border-white/10 shadow-2xl shadow-black/80">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-cyan-500/20 border border-cyan-500/40 flex items-center justify-center text-cyan-400">
              <Waves className="w-4 h-4" />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-base font-bold tracking-tight text-white">OceanLens</span>
              <span className="text-[10px] uppercase font-mono tracking-widest text-cyan-400/80">RESEARCH PROTOTYPE</span>
            </div>
          </div>

          <nav className="flex items-center gap-1 sm:gap-2">
            {(['explore', 'compare', 'simulate', 'disaster', 'model-lab', 'data'] as ActiveAppMode[]).map((tab) => {
              const isActive = tab === activeMode;
              const labels: Record<ActiveAppMode, string> = {
                explore: 'Explore',
                compare: 'Compare',
                simulate: 'Simulate',
                disaster: 'Disaster Control',
                'model-lab': 'Model Lab',
                data: 'Data',
              };
              return (
                <button
                  key={tab}
                  onClick={() => {
                    setActiveMode(tab);
                    if (tab === 'simulate' || tab === 'disaster') {
                      handleFlyToRelease();
                    }
                  }}
                  className={`relative px-3.5 py-1.5 text-xs font-medium transition cursor-pointer ${
                    isActive
                      ? 'text-cyan-300 font-semibold'
                      : 'text-white/60 hover:text-white'
                  }`}
                >
                  {labels[tab]}
                  {isActive && (
                    <span className="absolute bottom-[-10px] left-0 right-0 h-[2px] bg-cyan-400 shadow-sm shadow-cyan-400/50" />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-3">
            <div title={scientificHealth?.compute.gpu_name ?? 'CPU reference runtime'} className="flex items-center gap-1.5 px-2 py-1 rounded-xl bg-white/5 border border-white/10 text-[11px] text-white/70"><Cpu className="w-3.5 h-3.5 text-cyan-400" /><span className="font-mono text-[10px]">{scientificHealth?.compute.cuda ? 'CUDA available' : 'CPU runtime'}</span></div>

            <div className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 font-mono text-[10px] font-bold">
              SOURCE-LABELED
            </div>

            <button
              onClick={() => setIsAboutOpen(true)}
              className="p-1 rounded-lg text-white/60 hover:text-white transition cursor-pointer"
              title="Help & Sources"
            >
              <HelpCircle className="w-4 h-4" />
            </button>

            <button
              onClick={() => setIsSettingsOpen(true)}
              className="p-1 rounded-lg text-white/60 hover:text-white transition cursor-pointer"
              title="Settings"
            >
              <Settings className="w-4 h-4" />
            </button>

            <div className="w-6 h-6 rounded-full bg-slate-800 border border-white/20 flex items-center justify-center text-[10px] font-bold text-white/90">
              U
            </div>
          </div>
        </header>
      )}

      {/* 2. Full OceanLens Simulation Mode (Matches media_1788721623703.jpg) */}
      {activeMode === 'simulate' && (
        <ScientificSimulation
          releaseLatitude={simulationConfig.releaseLat}
          releaseLongitude={simulationConfig.releaseLon}
          isPickingCoordinates={isPickingCoordinates}
          onPickingChange={setIsPickingCoordinates}
          onReleaseChange={(latitude, longitude) => setSimulationConfig((previous) => ({ ...previous, releaseLat: latitude, releaseLon: longitude }))}
          onVisualConfigChange={(particleCount, releaseRadiusKm, particleSize) => setSimulationConfig((previous) => ({ ...previous, particles: particleCount, releaseRadiusKm, particleSize }))}
          onDepthChange={(depthM) => setSimulationConfig((previous) => ({ ...previous, selectedDepths: [depthM < 125 ? 0 : depthM < 650 ? 250 : depthM < 1_500 ? 1_000 : 2_000] }))}
          onResultChange={setScientificSimulationResult}
          onPlaybackHourChange={handleSimulationPlaybackHourChange}
          onDurationChange={handleSimulationDurationChange}
          onFlyToRelease={handleFlyToRelease}
          onViewGlobal={handleViewGlobalSimulation}
        />
      )}

      {activeMode === 'disaster' && (
        <ScientificDisaster
          releaseLatitude={simulationConfig.releaseLat}
          releaseLongitude={simulationConfig.releaseLon}
          isPickingCoordinates={isPickingCoordinates}
          onPickingChange={setIsPickingCoordinates}
          onReleaseChange={(latitude, longitude) => setSimulationConfig((previous) => ({ ...previous, releaseLat: latitude, releaseLon: longitude }))}
          onFlyToRelease={handleFlyToRelease}
          onVisualConfigChange={(particleCount, releaseRadiusKm, particleSize) => setSimulationConfig((previous) => ({ ...previous, particles: particleCount, releaseRadiusKm, particleSize, selectedDepths: [0] }))}
          onResultChange={setScientificSimulationResult}
          onPlaybackHourChange={handleSimulationPlaybackHourChange}
          onDurationChange={handleSimulationDurationChange}
        />
      )}

      {/* Full OceanLens observation comparison workspace. */}
      {activeMode === 'compare' && (
        <ScientificCompare initialObservationId={compareObservationId} />
      )}

      {activeMode === 'explore' && <ScientificExplore globeViewerRef={globeViewerRef} basemapId={basemapId} onBasemapChange={setBasemapId} onViewModeChange={setExploreViewMode} onOpenCompare={handleOpenCompare} liveCelestialTime={liveCelestialTime} clockOffsetHours={clockOffsetHours} physicalSurfaceLighting={overlays.sunLighting} />}
      {(activeMode === 'model-lab' || activeMode === 'data') && <ScientificEmptyWorkspace mode={activeMode} />}

      {/* Standard Exploration HUD (Visible when not in simulate or compare mode) */}
      {activeMode !== 'simulate' && activeMode !== 'compare' && (
        <>
          {/* Google Earth Navigation Overlays (Active when 3D cutaway is disabled) */}
          {!cutawayConfig.enabled && activeMode === 'explore' && exploreViewMode === 'globe' && (
            <>
              {/* Google Earth Bottom-Right Navigation & Compass Controls */}
              <ControlsOverlay
                heading={cameraHeading}
                pitch={cameraPitch}
                onResetNorth={handleResetNorth}
                onZoomIn={handleZoomIn}
                onZoomOut={handleZoomOut}
                onTiltToggle={handleTiltToggle}
                onHome={handleHome}
                onLocateUser={handleLocateUser}
                is3D={is3D}
                onToggle2D3D={handleToggle2D3D}
              />

              {/* Bottom Status Bar (Coordinates, Bathymetry Depth, Camera Altitude) */}
              <StatusBar
                coordinates={coordinates}
                oceanSample={oceanSample}
                cameraHeight={cameraHeight}
              />
            </>
          )}
        </>
      )}

      {/* Mooring Buoy Telemetry Modal (Osiris-style tactical intelligence terminal) */}
      <MooringModal
        mooring={selectedMooring}
        onClose={() => setSelectedMooring(null)}
        onFlyTo={handleFlyTo}
      />

      {/* About and declared data sources modal. */}
      <AboutModal
        isOpen={isAboutOpen}
        onClose={() => setIsAboutOpen(false)}
      />
      {isSettingsOpen && <div className="fixed inset-0 z-[70] flex items-start justify-end bg-[#020912]/60 p-5" onClick={() => setIsSettingsOpen(false)}>
        <section role="dialog" aria-modal="true" aria-label="OceanLens settings" className="mt-16 w-[340px] rounded-xl border border-[#31516a] bg-[#0a1b29] p-5 text-[#e9f1f7] shadow-2xl" onClick={(event) => event.stopPropagation()}>
          <div className="flex items-center justify-between"><h2 className="flex items-center gap-2 text-sm font-semibold"><SunMedium size={17} className="text-amber-300"/>Astronomical lighting</h2><button aria-label="Close settings" onClick={() => setIsSettingsOpen(false)} className="rounded p-1 text-[#9db1c2] hover:text-white"><X size={16}/></button></div>
          <p className="mt-2 text-xs leading-5 text-[#8fa8b8]">Set the globe’s sun and moon to the current time or inspect another hour.</p>
          <div className="mt-4 grid grid-cols-2 gap-1 rounded-lg border border-[#294357] p-1"><button onClick={() => setLiveCelestialTime(true)} className={`rounded-md py-2 text-xs ${liveCelestialTime ? 'bg-[#36d9cc] font-semibold text-[#041116]' : 'text-[#9db1c2]'}`}>Real time</button><button onClick={() => setLiveCelestialTime(false)} className={`rounded-md py-2 text-xs ${!liveCelestialTime ? 'bg-[#36d9cc] font-semibold text-[#041116]' : 'text-[#9db1c2]'}`}>Time offset</button></div>
          {!liveCelestialTime && <label className="mt-4 block text-xs text-[#b9c9d5]"><span className="flex justify-between"><span>Hours from now</span><span className="font-mono">{clockOffsetHours > 0 ? '+' : ''}{clockOffsetHours} h</span></span><input aria-label="Astronomical time offset" type="range" min={-24} max={24} step={1} value={clockOffsetHours} onChange={(event) => setClockOffsetHours(Number(event.target.value))} className="mt-2 w-full accent-[#36d9cc]"/></label>}
          <label className="mt-5 flex items-start gap-2 text-xs text-[#b9c9d5]"><input type="checkbox" checked={overlays.sunLighting} onChange={(event) => setOverlays((previous) => ({ ...previous, sunLighting: event.target.checked }))} className="mt-0.5 accent-[#36d9cc]"/><span>Physical day/night shading<span className="mt-1 block text-[10px] leading-4 text-[#7890a2]">Off by default so nighttime ocean data stays readable.</span></span></label>
        </section>
      </div>}
    </div>
  );
}

export default App;
