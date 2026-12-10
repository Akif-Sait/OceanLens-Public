import React, { useEffect, useRef } from 'react';
import * as Cesium from 'cesium';
import 'cesium/Build/Cesium/Widgets/widgets.css';
import {
  BasemapId,
  Coordinates,
  OceanSample,
  OverlayOptions,
  OceanCutawayConfig,
  GlobalOceanConfig,
  SimulationConfig,
  SimulationResult,
  HardwareProfile,
  DepthLevel,
} from '../types';
import {
  createBasemapProvider,
  createBordersOverlayProvider,
  createLabelsOverlayProvider,
  createOceanBathymetryReferenceOverlay,
  create3DTerrainProvider,
} from '../services/imageryProviders';
import {
  INCOIS_MOORINGS,
  OceanDevice,
  sampleOceanDepth,
  generateOceanCurrentVectors,
} from '../services/oceanData';
import {
  CUTAWAY_REGIONS,
  CutawayFloat,
  generateOceanHeatmapTexture,
} from '../services/oceanCutawayData';
import type { ScientificSimulationResult } from '../services/scientificApi';
import { createBackgroundRaster, createPlumeRaster, selectPlumeFrame, type PlumeFields, type PlumeView } from '../services/plumeRaster';

(Cesium.Ion as any).defaultAccessToken = '';

// Safe conversion that NEVER throws "radians is required"
function safeToDegrees(val: unknown, fallback: number = 0): number {
  if (typeof val !== 'number' || isNaN(val) || !isFinite(val)) {
    return fallback;
  }
  return (val * 180.0) / Math.PI;
}

interface GlobeViewerProps {
  basemapId: BasemapId;
  gibsDate: string;
  overlays: OverlayOptions;
  onCoordinatesChange: (coords: Coordinates) => void;
  onOceanSampleChange: (sample: OceanSample | null) => void;
  onCameraChange: (heading: number, pitch: number, height: number) => void;
  onSelectMooring: (mooring: OceanDevice | null) => void;
  waterColumnBoxPos: { lat: number; lon: number } | null;
  showCurrents: boolean;
  showMoorings: boolean;
  measureMode: 'none' | 'distance' | 'area';
  measurePoints: Cesium.Cartesian3[];
  onAddMeasurePoint: (point: Cesium.Cartesian3) => void;
  globeRef?: React.MutableRefObject<Cesium.Viewer | null>;
  cutawayConfig?: OceanCutawayConfig;
  onSelectCutawayFloat?: (float: CutawayFloat | null) => void;
  globalOceanConfig?: GlobalOceanConfig;
  simulationConfig?: SimulationConfig;
  simulationResult?: SimulationResult | ScientificSimulationResult | null;
  hardwareProfile?: HardwareProfile;
  isPickingCoordinates?: boolean;
  onPickReleaseCoordinates?: (lat: number, lon: number) => void;
}

export const GlobeViewer: React.FC<GlobeViewerProps> = ({
  basemapId,
  gibsDate,
  overlays,
  onCoordinatesChange,
  onOceanSampleChange,
  onCameraChange,
  onSelectMooring,
  showCurrents,
  showMoorings,
  measureMode,
  measurePoints,
  onAddMeasurePoint,
  globeRef,
  cutawayConfig,
  onSelectCutawayFloat,
  globalOceanConfig,
  simulationConfig,
  simulationResult,
  hardwareProfile = 'eco',
  isPickingCoordinates = false,
  onPickReleaseCoordinates,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<Cesium.Viewer | null>(null);
  const bathyLayerRef = useRef<Cesium.ImageryLayer | null>(null);
  const polarFallbackLayerRef = useRef<Cesium.ImageryLayer[]>([]);
  const basemapUpdatingRef = useRef(false);
  const activeBasemapKeyRef = useRef<string | null>(null);
  const mainLayerRef = useRef<Cesium.ImageryLayer | null>(null);
  const oceanRefLayerRef = useRef<Cesium.ImageryLayer | null>(null);
  const labelsLayerRef = useRef<Cesium.ImageryLayer | null>(null);
  const bordersLayerRef = useRef<Cesium.ImageryLayer | null>(null);
  const currentPrimitivesRef = useRef<Cesium.PrimitiveCollection | null>(null);
  const cutawayEntitiesRef = useRef<Cesium.Entity[]>([]);
  const simEntitiesRef = useRef<Cesium.Entity[]>([]);
  const simPrimitivesRef = useRef<Cesium.PrimitiveCollection | null>(null);
  const simPlumeLayerRef = useRef<Cesium.ImageryLayer | null>(null);
  const simBackgroundLayerRef = useRef<Cesium.ImageryLayer | null>(null);
  const measureEntitiesRef = useRef<Cesium.Entity[]>([]);
  const coordinatePickingRef = useRef(isPickingCoordinates);
  const releaseCoordinateCallbackRef = useRef(onPickReleaseCoordinates);
  const lastFramedSimulationRunRef = useRef<string | null>(null);

  useEffect(() => {
    coordinatePickingRef.current = isPickingCoordinates;
    releaseCoordinateCallbackRef.current = onPickReleaseCoordinates;
  }, [isPickingCoordinates, onPickReleaseCoordinates]);

  // 1. Initialize Cesium Globe with Google Earth styling & HDRI starfield
  useEffect(() => {
    if (!containerRef.current) return;

    const viewer = new Cesium.Viewer(containerRef.current, {
      baseLayer: new Cesium.ImageryLayer(createBasemapProvider(basemapId, gibsDate)),
      animation: false,
      timeline: false,
      baseLayerPicker: false,
      geocoder: false,
      homeButton: false,
      infoBox: false,
      navigationHelpButton: false,
      sceneModePicker: false,
      fullscreenButton: false,
      selectionIndicator: false,
      skyAtmosphere: new Cesium.SkyAtmosphere(),
      skyBox: new Cesium.SkyBox({
        sources: {
          positiveX: 'https://cesium.com/downloads/cesiumjs/releases/1.100/Build/Cesium/Assets/Textures/SkyBox/tycho2t3_80_px.jpg',
          negativeX: 'https://cesium.com/downloads/cesiumjs/releases/1.100/Build/Cesium/Assets/Textures/SkyBox/tycho2t3_80_mx.jpg',
          positiveY: 'https://cesium.com/downloads/cesiumjs/releases/1.100/Build/Cesium/Assets/Textures/SkyBox/tycho2t3_80_py.jpg',
          negativeY: 'https://cesium.com/downloads/cesiumjs/releases/1.100/Build/Cesium/Assets/Textures/SkyBox/tycho2t3_80_my.jpg',
          positiveZ: 'https://cesium.com/downloads/cesiumjs/releases/1.100/Build/Cesium/Assets/Textures/SkyBox/tycho2t3_80_pz.jpg',
          negativeZ: 'https://cesium.com/downloads/cesiumjs/releases/1.100/Build/Cesium/Assets/Textures/SkyBox/tycho2t3_80_mz.jpg',
        },
      }),
      contextOptions: {
        webgl: {
          alpha: false,
          preserveDrawingBuffer: true,
        },
      },
    });

    viewerRef.current = viewer;
    mainLayerRef.current = viewer.imageryLayers.get(0);
    activeBasemapKeyRef.current = `${basemapId}:${gibsDate}`;
    if (overlays.borders) {
      bordersLayerRef.current = viewer.imageryLayers.addImageryProvider(createBordersOverlayProvider());
    }
    if (overlays.labels) {
      labelsLayerRef.current = viewer.imageryLayers.addImageryProvider(createLabelsOverlayProvider());
    }
    if (globeRef) globeRef.current = viewer;
    (window as any).cesiumViewer = viewer;
    (window as any).Cesium = Cesium;

    const scene = viewer.scene;
    const globe = scene.globe;

    // 1. Enable continuous live WebGL 60 FPS rendering
    scene.requestRenderMode = false;

    // Render continuously while camera is moving, then sleep at 0% GPU when stationary
    let removeFlightRender: (() => void) | null = null;
    viewer.camera.moveStart.addEventListener(() => {
      if (!removeFlightRender) {
        removeFlightRender = viewer.scene.postRender.addEventListener(() => {
          viewer.scene.requestRender();
        });
      }
    });
    viewer.camera.moveEnd.addEventListener(() => {
      if (removeFlightRender) {
        removeFlightRender();
        removeFlightRender = null;
      }
      viewer.scene.requestRender();
    });

    // Automatically render during camera tweens / flights
    scene.preUpdate.addEventListener(() => {
      const tweens = (scene as any).tweens;
      if (tweens && tweens.length > 0) {
        scene.requestRender();
      }
    });

    // In requestRenderMode, trigger render whenever new imagery/terrain tiles arrive
    const removeTileLoadListener = globe.tileLoadProgressEvent.addEventListener(() => {
      scene.requestRender();
    });

    // Short render pump on startup to ensure all initial tiles draw immediately
    const initPump = window.setInterval(() => {
      scene.requestRender();
    }, 120);
    const stopPumpTimeout = window.setTimeout(() => {
      clearInterval(initPump);
    }, 4000);

    // 2. Hardware profile adaptive resolution and screen space error
    const isEco = hardwareProfile === 'eco';
    const isUltra = hardwareProfile === 'ultra';
    viewer.useBrowserRecommendedResolution = false;
    viewer.resolutionScale = isEco ? 0.9 : isUltra ? Math.min(1.5, Math.max(1.25, window.devicePixelRatio || 1)) : 1.0;
    globe.maximumScreenSpaceError = isEco ? 2.0 : isUltra ? 1.0 : 1.5;
    globe.tileCacheSize = isUltra ? 1800 : 1200;
    globe.loadingDescendantLimit = isUltra ? 4 : 2;
    globe.preloadAncestors = true;
    globe.preloadSiblings = false;
    globe.backFaceCulling = true;

    // Deep ocean base color matches satellite water tones perfectly
    globe.baseColor = Cesium.Color.fromCssColorString('#071a33');
    globe.enableLighting = false;
    globe.showGroundAtmosphere = true;
    globe.depthTestAgainstTerrain = true;
    scene.highDynamicRange = !isEco;
    if (scene.sun) {
      scene.sun.show = true;
      scene.sun.glowFactor = isUltra ? 2.0 : 1.45;
    }
    if (scene.moon) scene.moon.show = true;

    // Atmosphere color grading
    if (scene.skyAtmosphere) {
      scene.skyAtmosphere.saturationShift = 0.15;
      scene.skyAtmosphere.brightnessShift = 0.05;
    }
    globe.atmosphereSaturationShift = 0.15;
    globe.atmosphereBrightnessShift = 0.05;

    // Anti-Aliasing (FXAA)
    scene.postProcessStages.fxaa.enabled = !isEco;

    // HDR Atmospheric Bloom enabled ONLY on Ultra (RTX) to preserve iGPU frame rates!
    const bloom = scene.postProcessStages.bloom;
    bloom.enabled = isUltra;
    if (isUltra) {
      bloom.uniforms.contrast = 122.0;
      bloom.uniforms.brightness = -0.32;
      bloom.uniforms.glowOnly = false;
      bloom.uniforms.delta = 1.0;
      bloom.uniforms.sigma = 2.0;
    }

    // Smooth cinematic initial flight into the 3D Volumetric Cutaway (Image 3)
    if (cutawayConfig && cutawayConfig.enabled) {
      const region = CUTAWAY_REGIONS[cutawayConfig.region] || CUTAWAY_REGIONS['indian-ocean'];
      viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(region.camera.lon, region.camera.lat, region.camera.height),
        orientation: {
          heading: Cesium.Math.toRadians(region.camera.heading),
          pitch: Cesium.Math.toRadians(region.camera.pitch),
          roll: 0.0,
        },
        duration: 1.5,
      });
    } else {
      const applyInitialGlobeView = () => {
        if (viewer.isDestroyed()) return;
        viewer.resize();
        viewer.camera.setView({
          destination: Cesium.Cartesian3.fromDegrees(82.0, 15.0, 12000000.0),
          orientation: {
            heading: Cesium.Math.toRadians(0.0),
            pitch: Cesium.Math.toRadians(-90.0),
            roll: 0.0,
          },
        });
        viewer.scene.requestRender();
      };
      applyInitialGlobeView();
    }

    // POLAR SINGULARITY FIX:
    // Web Mercator terminates at 85.0511° latitude (~550km radius circle from 90°).
    // Solid color ellipses centered at 90°N and -90°S seamlessly seal the polar void
    // without black holes or 2D texture distortion/swirl pinches.
    // Camera listener
    const removeCameraListener = viewer.camera.changed.addEventListener(() => {
      try {
        const headingDeg = safeToDegrees(viewer.camera.heading, 0);
        const pitchDeg = safeToDegrees(viewer.camera.pitch, -80);
        const pos = viewer.camera.positionCartographic;
        const height = pos && typeof pos.height === 'number' && !isNaN(pos.height) ? pos.height : 9500000;
        onCameraChange(headingDeg, pitchDeg, height);
        viewer.scene.requestRender();
      } catch (err) {
        console.warn('Camera read warning:', err);
      }
    });

    // Screen-space event handler for mouse move & clicks
    const handler = new Cesium.ScreenSpaceEventHandler(scene.canvas);

    handler.setInputAction((movement: any) => {
      try {
        const ray = viewer.camera.getPickRay(movement.endPosition);
        if (!ray) return;
        const cartesian = globe.pick(ray, scene);
        if (cartesian) {
          const cartographic = Cesium.Cartographic.fromCartesian(cartesian);
          if (cartographic) {
            const lat = safeToDegrees(cartographic.latitude, 0);
            const lon = safeToDegrees(cartographic.longitude, 0);

            onCoordinatesChange({
              latitude: lat,
              longitude: lon,
              altitude: cartographic.height,
            });

            const sample = sampleOceanDepth(lat, lon);
            onOceanSampleChange(sample);
          }
        } else {
          onOceanSampleChange(null);
        }
      } catch (e) {
        // Suppress transient picking exceptions
      }
    }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);

    // Left click listener (handles moorings and cutaway Argo floats)
    handler.setInputAction((click: any) => {
      const pickedObject = scene.pick(click.position);
      if (Cesium.defined(pickedObject) && pickedObject.id) {
        if (Array.isArray(pickedObject.id)) {
          void viewer.flyTo(pickedObject.id, { duration: 0.8 });
          return;
        }
        if (pickedObject.id.instrumentData) {
          viewer.selectedEntity = pickedObject.id;
          return;
        }
        if (pickedObject.id.mooringData) {
          onSelectMooring(pickedObject.id.mooringData);
          return;
        }
        if (pickedObject.id.cutawayFloatData && onSelectCutawayFloat) {
          onSelectCutawayFloat(pickedObject.id.cutawayFloatData);
          return;
        }
      }

      const ray = viewer.camera.getPickRay(click.position);
      if (ray) {
        const cartesian = globe.pick(ray, scene);
        if (cartesian) {
          const cartographic = Cesium.Cartographic.fromCartesian(cartesian);
          if (cartographic) {
            const lat = safeToDegrees(cartographic.latitude, 0);
            const lon = safeToDegrees(cartographic.longitude, 0);
            if (coordinatePickingRef.current && releaseCoordinateCallbackRef.current) {
              releaseCoordinateCallbackRef.current(lat, lon);
              return;
            }
          }
          onAddMeasurePoint(cartesian);
        }
      }
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

    // Collection for currents & simulation
    const currentPrimitives = new Cesium.PrimitiveCollection();
    scene.primitives.add(currentPrimitives);
    currentPrimitivesRef.current = currentPrimitives;

    const simPrimitives = new Cesium.PrimitiveCollection();
    scene.primitives.add(simPrimitives);
    simPrimitivesRef.current = simPrimitives;

    return () => {
      removeTileLoadListener();
      clearInterval(initPump);
      clearTimeout(stopPumpTimeout);
      removeCameraListener();
      handler.destroy();
      viewer.destroy();
      viewerRef.current = null;
      if (globeRef) globeRef.current = null;
    };
  }, []);

  // 2. Manage Basemap & Drained Ocean / Water Translucency Blending
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;

    let isMounted = true;

    async function updateBasemap() {
      if (!isMounted || !viewer || viewer.isDestroyed()) return;

      const basemapKey = `${basemapId}:${gibsDate}`;
      if (activeBasemapKeyRef.current === basemapKey && mainLayerRef.current) return;

      const imageryLayers = viewer.imageryLayers;
      if (!imageryLayers) return;
      imageryLayers.removeAll();
      basemapUpdatingRef.current = true;
      bathyLayerRef.current = null;
      polarFallbackLayerRef.current = [];
      mainLayerRef.current = null;
      oceanRefLayerRef.current = null;
      labelsLayerRef.current = null;
      bordersLayerRef.current = null;

      const isDraining = globalOceanConfig && globalOceanConfig.waterTranslucency < 0.99;

      // When draining ocean or selecting GEBCO: add high-definition GEBCO bedrock bathymetry
      if (isDraining || basemapId === 'gebco-bathymetry') {
        const bathyProvider = await createBasemapProvider('gebco-bathymetry');
        if (!isMounted || !viewer || viewer.isDestroyed()) return;
        const bathyLayer = imageryLayers.addImageryProvider(bathyProvider);
        bathyLayerRef.current = bathyLayer;
      }

      // Add main satellite/map provider on top
      if (basemapId !== 'gebco-bathymetry') {
        const mainProvider = await createBasemapProvider(basemapId, gibsDate);
        if (!isMounted || !viewer || viewer.isDestroyed()) return;
        const mainLayer = imageryLayers.addImageryProvider(mainProvider);
        mainLayerRef.current = mainLayer;

        // Apply water translucency: 1.0 = solid satellite, 0.0 = completely drained to seafloor
        if (globalOceanConfig) {
          mainLayer.alpha = globalOceanConfig.waterTranslucency;
        }

      }

      if (!isMounted || !viewer || viewer.isDestroyed()) return;

      // If bathymetry is visible (drained sea or GEBCO basemap), add underwater sounding annotations
      if (basemapId === 'gebco-bathymetry' || (globalOceanConfig && globalOceanConfig.waterTranslucency < 0.6)) {
        oceanRefLayerRef.current = imageryLayers.addImageryProvider(createOceanBathymetryReferenceOverlay());
      }

      if (overlays.borders) {
        bordersLayerRef.current = imageryLayers.addImageryProvider(createBordersOverlayProvider());
      }
      if (overlays.labels) {
        labelsLayerRef.current = imageryLayers.addImageryProvider(createLabelsOverlayProvider());
      }
      activeBasemapKeyRef.current = basemapKey;
      basemapUpdatingRef.current = false;

      try {
        if (!viewer.isDestroyed()) {
          viewer.resize();
          const position = viewer.camera.positionCartographic;
          viewer.camera.setView({
            destination: Cesium.Cartesian3.fromRadians(position.longitude, position.latitude, position.height + 0.02),
            orientation: {
              heading: viewer.camera.heading,
              pitch: viewer.camera.pitch,
              roll: viewer.camera.roll,
            },
          });
          viewer.scene.requestRender();
        }
      } catch (_) {}
    }

    updateBasemap();

    return () => {
      isMounted = false;
      basemapUpdatingRef.current = false;
    };
  }, [basemapId, gibsDate]);

  // 3. Manage Dynamic Ocean Draining Slider (0.0 to 1.0)
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;

    // Never enable globe.translucency to prevent the entire planet turning dark into space!
    viewer.scene.globe.translucency.enabled = false;

    const alpha = globalOceanConfig ? globalOceanConfig.waterTranslucency : 1.0;

    // Update main layer transparency
    if (mainLayerRef.current) {
      mainLayerRef.current.alpha = alpha;
    }

    // Add bathymetry bedrock underlay dynamically if slider drops below 1.0
    if (alpha < 0.99 && !bathyLayerRef.current && basemapId !== 'gebco-bathymetry') {
      const bathyProvider = createBasemapProvider('gebco-bathymetry');
      if (viewer && !viewer.isDestroyed() && !bathyLayerRef.current) {
        const layer = viewer.imageryLayers.addImageryProvider(bathyProvider, 0);
        bathyLayerRef.current = layer;
      }
    } else if (alpha >= 0.99 && bathyLayerRef.current && basemapId !== 'gebco-bathymetry') {
      viewer.imageryLayers.remove(bathyLayerRef.current);
      bathyLayerRef.current = null;
    }
  }, [globalOceanConfig?.waterTranslucency, basemapId]);

  // 4. Manage 3D Terrain Heightmaps
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;

    async function updateTerrain() {
      if (!viewer || viewer.isDestroyed()) return;
      if (overlays.terrain3D) {
        const terrainProvider = await create3DTerrainProvider();
        if (viewer && !viewer.isDestroyed()) {
          if (!(viewer.terrainProvider instanceof Cesium.EllipsoidTerrainProvider && terrainProvider instanceof Cesium.EllipsoidTerrainProvider)) {
            viewer.terrainProvider = terrainProvider;
          }
          viewer.scene.globe.depthTestAgainstTerrain = true;
          viewer.scene.requestRender();
        }
      } else {
        if (!(viewer.terrainProvider instanceof Cesium.EllipsoidTerrainProvider)) {
          viewer.terrainProvider = new Cesium.EllipsoidTerrainProvider();
        }
        viewer.scene.globe.depthTestAgainstTerrain = false;
        viewer.scene.requestRender();
      }
    }

    updateTerrain();
  }, [overlays.terrain3D]);

  // 5. Manage Atmosphere, Lighting & Overlays
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;

    const imageryLayers = viewer.imageryLayers;

    if (basemapUpdatingRef.current) return;

    viewer.scene.globe.showGroundAtmosphere = overlays.atmosphere;
    viewer.scene.globe.enableLighting = overlays.sunLighting;

    if (overlays.labels) {
      if (!labelsLayerRef.current) {
        const provider = createLabelsOverlayProvider();
        labelsLayerRef.current = imageryLayers.addImageryProvider(provider);
      }
    } else {
      if (labelsLayerRef.current) {
        imageryLayers.remove(labelsLayerRef.current);
        labelsLayerRef.current = null;
      }
    }

    if (overlays.borders) {
      if (!bordersLayerRef.current) {
        const provider = createBordersOverlayProvider();
        bordersLayerRef.current = imageryLayers.addImageryProvider(provider);
      }
    } else {
      if (bordersLayerRef.current) {
        imageryLayers.remove(bordersLayerRef.current);
        bordersLayerRef.current = null;
      }
    }
  }, [overlays]);

  // 6. Manage Global Ocean Observation Network (Argo, Moorings, DART, Gliders)
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;

    const existingMoorings = viewer.entities.values.filter(
      (e) => (e as any).isMooringMarker
    );
    existingMoorings.forEach((e) => viewer.entities.remove(e));

    if (!showMoorings) return;

    INCOIS_MOORINGS.forEach((device) => {
      let pointColor = Cesium.Color.fromCssColorString('#00e5ff');
      let pixelSize = 8;

      if (device.category === 'mooring') {
        pointColor = Cesium.Color.fromCssColorString('#f59e0b');
        pixelSize = 10;
      } else if (device.category === 'dart') {
        pointColor = Cesium.Color.fromCssColorString('#ef4444');
        pixelSize = 10;
      } else if (device.category === 'glider') {
        pointColor = Cesium.Color.fromCssColorString('#a855f7');
        pixelSize = 9;
      }

      const entity = viewer.entities.add({
        position: Cesium.Cartesian3.fromDegrees(device.lon, device.lat, 350),
        point: {
          pixelSize: pixelSize,
          color: pointColor,
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 2,
          scaleByDistance: new Cesium.NearFarScalar(1.0e3, 1.25, 8.0e6, 0.7),
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0.0, 7500000.0),
        },
        label: {
          text: device.id,
          font: 'bold 11px "Plus Jakarta Sans", sans-serif',
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          fillColor: Cesium.Color.WHITE,
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 3,
          verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
          pixelOffset: new Cesium.Cartesian2(0, -10),
          scaleByDistance: new Cesium.NearFarScalar(1.0e3, 1.0, 2.5e6, 0.65),
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0.0, 2000000.0),
        },
      });

      (entity as any).isMooringMarker = true;
      (entity as any).mooringData = device;
    });
  }, [showMoorings]);

  // 7. Manage Ocean Surface Current Streamlines
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || !currentPrimitivesRef.current) return;

    currentPrimitivesRef.current.removeAll();

    if (!showCurrents) return;

    const vectors = generateOceanCurrentVectors();
    const polylines = new Cesium.PolylineCollection();

    vectors.forEach((v) => {
      const lengthScale = 0.5;
      const endLat = v.lat + v.v * lengthScale;
      const endLon = v.lon + v.u * lengthScale;

      const color = v.speed > 0.8
        ? Cesium.Color.fromCssColorString('rgba(255, 69, 0, 0.85)')
        : v.speed > 0.5
        ? Cesium.Color.fromCssColorString('rgba(255, 215, 0, 0.8)')
        : Cesium.Color.fromCssColorString('rgba(0, 229, 255, 0.7)');

      polylines.add({
        positions: Cesium.Cartesian3.fromDegreesArray([v.lon, v.lat, endLon, endLat]),
        width: Math.max(2.0, v.speed * 4.0),
        material: Cesium.Material.fromType('Color', {
          color: color,
        }),
      });
    });

    currentPrimitivesRef.current.add(polylines);
  }, [showCurrents]);

  // 8. Manage OceanLens 3D Volumetric Ocean Cutaway
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;

    cutawayEntitiesRef.current.forEach((e) => viewer.entities.remove(e));
    cutawayEntitiesRef.current = [];

    if (!cutawayConfig || !cutawayConfig.enabled) return;

    const region = CUTAWAY_REGIONS[cutawayConfig.region] || CUTAWAY_REGIONS['indian-ocean'];
    const [west, south, east, north] = region.bounds;
    const maxDepthM = region.maxDepthM;
    const exag = Math.max(1, cutawayConfig.verticalExaggeration);
    const opacity = cutawayConfig.volumeOpacity;

    // Center camera view on volumetric cutaway volume
    viewer.camera.setView({
      destination: Cesium.Cartesian3.fromDegrees(region.camera.lon, region.camera.lat, region.camera.height),
      orientation: {
        heading: Cesium.Math.toRadians(region.camera.heading),
        pitch: Cesium.Math.toRadians(region.camera.pitch),
        roll: 0.0,
      },
    });

    // Volumetric 3D Cutaway Dimension Calculations
    // To match media_1788707324774.jpg, the 3D cutaway block rests atop the seafloor (H_bottom = 2,500m)
    // and vertically exaggerates up to the ocean surface (H_top = H_bottom + H_total),
    // fully visible above the globe's crust without being occluded by solid Earth terrain.
    const H_bottom = 2500.0;
    const H_total = Math.max(120000.0, maxDepthM * exag * 0.7);
    const H_top = H_bottom + H_total;

    const getAlt = (depthM: number) => {
      const frac = Math.min(1.0, Math.max(0.0, depthM / maxDepthM));
      return H_top - frac * H_total;
    };

    // A. Dynamic Heatmap Surface Rectangle (SST or Salinity)
    const heatmapCanvas = generateOceanHeatmapTexture(
      cutawayConfig.variable,
      cutawayConfig.region,
      512,
      512
    );

    const surfaceEntity = viewer.entities.add({
      rectangle: {
        coordinates: Cesium.Rectangle.fromDegrees(west, south, east, north),
        height: H_top,
        material: new Cesium.ImageMaterialProperty({
          image: heatmapCanvas as any,
          transparent: false,
        }),
        outline: true,
        outlineColor: Cesium.Color.fromCssColorString('#00e5ff'),
        outlineWidth: 2,
      },
    });
    cutawayEntitiesRef.current.push(surfaceEntity);

    // B. Stratified Translucent Water Column Walls
    const wallPositions = Cesium.Cartesian3.fromDegreesArray([
      west, south,
      east, south,
      east, north,
      west, north,
      west, south,
    ]);
    const wallCount = 5;

    // Epipelagic (0 to 200m)
    const epiAlt = getAlt(200);
    const epiWall = viewer.entities.add({
      wall: {
        positions: wallPositions,
        maximumHeights: Array(wallCount).fill(H_top),
        minimumHeights: Array(wallCount).fill(epiAlt),
        material: Cesium.Color.fromCssColorString('#06b6d4').withAlpha(0.40 * opacity),
        outline: true,
        outlineColor: Cesium.Color.fromCssColorString('#00e5ff').withAlpha(0.8),
      },
    });
    cutawayEntitiesRef.current.push(epiWall);

    // Mesopelagic (200m to 1000m)
    const mesoAlt = getAlt(1000);
    const mesoWall = viewer.entities.add({
      wall: {
        positions: wallPositions,
        maximumHeights: Array(wallCount).fill(epiAlt),
        minimumHeights: Array(wallCount).fill(mesoAlt),
        material: Cesium.Color.fromCssColorString('#1d4ed8').withAlpha(0.55 * opacity),
        outline: true,
        outlineColor: Cesium.Color.fromCssColorString('#3b82f6').withAlpha(0.8),
      },
    });
    cutawayEntitiesRef.current.push(mesoWall);

    // Bathypelagic & Abyssal (1000m to Seafloor)
    const bathyWall = viewer.entities.add({
      wall: {
        positions: wallPositions,
        maximumHeights: Array(wallCount).fill(mesoAlt),
        minimumHeights: Array(wallCount).fill(H_bottom),
        material: Cesium.Color.fromCssColorString('#020617').withAlpha(0.75 * opacity),
        outline: true,
        outlineColor: Cesium.Color.fromCssColorString('#1e293b').withAlpha(0.9),
      },
    });
    cutawayEntitiesRef.current.push(bathyWall);

    // C. Depth Contour Tick Lines & Labels (0m, 250m, 500m, 1000m, Seafloor)
    const depthLevels = [0, 250, 500, 1000, maxDepthM];
    depthLevels.forEach((d) => {
      const depthAlt = getAlt(d);

      const ringEntity = viewer.entities.add({
        polyline: {
          positions: Cesium.Cartesian3.fromDegreesArrayHeights([
            west, south, depthAlt,
            east, south, depthAlt,
            east, north, depthAlt,
            west, north, depthAlt,
            west, south, depthAlt,
          ]),
          width: d === 0 ? 3 : 1.5,
          material: new Cesium.PolylineDashMaterialProperty({
            color: d === 0
              ? Cesium.Color.fromCssColorString('#00e5ff')
              : Cesium.Color.fromCssColorString('rgba(0, 229, 255, 0.5)'),
            dashLength: d === 0 ? 0 : 12.0,
          }),
        },
      });
      cutawayEntitiesRef.current.push(ringEntity);

      const labelEntity = viewer.entities.add({
        position: Cesium.Cartesian3.fromDegrees(west, south, depthAlt),
        label: {
          text: d === 0 ? '0 m' : d === maxDepthM ? `Seafloor (-${d.toLocaleString()} m)` : `-${d.toLocaleString()} m`,
          font: 'bold 11px "JetBrains Mono", monospace',
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          fillColor: Cesium.Color.fromCssColorString('#00e5ff'),
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 3,
          verticalOrigin: Cesium.VerticalOrigin.CENTER,
          horizontalOrigin: Cesium.HorizontalOrigin.RIGHT,
          pixelOffset: new Cesium.Cartesian2(-15, 0),
        },
      });
      cutawayEntitiesRef.current.push(labelEntity);
    });

    // D. Rugged 3D Bathymetric Seafloor Bedrock Mesh (when Bathymetry is enabled)
    if (cutawayConfig.showBathymetry) {
      const seafloorBase = viewer.entities.add({
        rectangle: {
          coordinates: Cesium.Rectangle.fromDegrees(west, south, east, north),
          height: H_bottom,
          material: Cesium.Color.fromCssColorString('#090d16'),
          outline: true,
          outlineColor: Cesium.Color.fromCssColorString('#38bdf8'),
        },
      });
      cutawayEntitiesRef.current.push(seafloorBase);

      const ridgeSteps = 6;
      for (let r = 1; r < ridgeSteps; r++) {
        const rLat = south + ((north - south) / ridgeSteps) * r;
        const ridgeLine = viewer.entities.add({
          polyline: {
            positions: Cesium.Cartesian3.fromDegreesArrayHeights([
              west, rLat, H_bottom,
              (west + east) / 2, rLat + 1.2, H_bottom + 16000,
              east, rLat, H_bottom,
            ]),
            width: 2.5,
            material: Cesium.Color.fromCssColorString('rgba(56, 189, 248, 0.6)'),
          },
        });
        cutawayEntitiesRef.current.push(ridgeLine);
      }
    }

    // E. In-situ Argo Vertical Profiling Floats (when Argo is enabled)
    if (cutawayConfig.showArgo && region.floats) {
      region.floats.forEach((flt) => {
        const beacon = viewer.entities.add({
          position: Cesium.Cartesian3.fromDegrees(flt.lon, flt.lat, H_top + 3000),
          point: {
            pixelSize: 12,
            color: Cesium.Color.fromCssColorString('#f59e0b'),
            outlineColor: Cesium.Color.BLACK,
            outlineWidth: 2,
          },
          label: {
            text: flt.name,
            font: 'bold 11px "JetBrains Mono", monospace',
            style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            fillColor: Cesium.Color.WHITE,
            outlineColor: Cesium.Color.BLACK,
            outlineWidth: 3,
            pixelOffset: new Cesium.Cartesian2(0, -18),
            verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
          },
        });
        (beacon as any).cutawayFloatData = flt;
        cutawayEntitiesRef.current.push(beacon);

        const floatBottomAlt = getAlt(flt.maxDepthM);
        const diveTrack = viewer.entities.add({
          polyline: {
            positions: Cesium.Cartesian3.fromDegreesArrayHeights([
              flt.lon, flt.lat, H_top,
              flt.lon, flt.lat, floatBottomAlt,
            ]),
            width: 2.5,
            material: new Cesium.PolylineDashMaterialProperty({
              color: Cesium.Color.fromCssColorString('#f59e0b'),
              dashLength: 10.0,
            }),
          },
        });
        (diveTrack as any).cutawayFloatData = flt;
        cutawayEntitiesRef.current.push(diveTrack);

        const sliceAlt = getAlt(Math.min(cutawayConfig.depthSliceM, flt.maxDepthM));
        const probeNode = viewer.entities.add({
          position: Cesium.Cartesian3.fromDegrees(flt.lon, flt.lat, sliceAlt),
          point: {
            pixelSize: 9,
            color: Cesium.Color.fromCssColorString('#00e5ff'),
            outlineColor: Cesium.Color.BLACK,
            outlineWidth: 2,
          },
        });
        (probeNode as any).cutawayFloatData = flt;
        cutawayEntitiesRef.current.push(probeNode);
      });
    }

    viewer.scene.requestRender();
  }, [cutawayConfig]);

  // 9. Manage Measurement Entities
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;

    measureEntitiesRef.current.forEach((e) => viewer.entities.remove(e));
    measureEntitiesRef.current = [];

    if (measureMode === 'none' || measurePoints.length === 0) return;

    measurePoints.forEach((pt, i) => {
      const ptEntity = viewer.entities.add({
        position: pt,
        point: {
          pixelSize: 8,
          color: Cesium.Color.YELLOW,
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 2,
        },
        label: {
          text: `P${i + 1}`,
          font: '11px "Plus Jakarta Sans", sans-serif',
          pixelOffset: new Cesium.Cartesian2(0, -12),
          fillColor: Cesium.Color.YELLOW,
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 2,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        },
      });
      measureEntitiesRef.current.push(ptEntity);
    });

    if (measureMode === 'distance' && measurePoints.length >= 2) {
      const lineEntity = viewer.entities.add({
        polyline: {
          positions: measurePoints,
          width: 3,
          material: new Cesium.PolylineDashMaterialProperty({
            color: Cesium.Color.YELLOW,
            dashLength: 16.0,
          }),
        },
      });
      measureEntitiesRef.current.push(lineEntity);
    }

    if (measureMode === 'area' && measurePoints.length >= 3) {
      const polyEntity = viewer.entities.add({
        polygon: {
          hierarchy: new Cesium.PolygonHierarchy(measurePoints),
          material: Cesium.Color.YELLOW.withAlpha(0.25),
          outline: true,
          outlineColor: Cesium.Color.YELLOW,
        },
      });
      measureEntitiesRef.current.push(polyEntity);
    }
  }, [measureMode, measurePoints]);

  // 10. Manage Passive Particle Advection & Directional Flow Arrows
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;

    // Clear previous simulation entities
    simEntitiesRef.current.forEach((e) => viewer.entities.remove(e));
    simEntitiesRef.current = [];

    if (simPrimitivesRef.current) {
      simPrimitivesRef.current.removeAll();
    }
    if (simPlumeLayerRef.current) {
      viewer.imageryLayers.remove(simPlumeLayerRef.current, true);
      simPlumeLayerRef.current = null;
    }
    if (simBackgroundLayerRef.current) {
      viewer.imageryLayers.remove(simBackgroundLayerRef.current, true);
      simBackgroundLayerRef.current = null;
    }

    if (!simulationConfig || !simulationConfig.enabled) {
      viewer.scene.requestRender();
      return;
    }

    const { releaseLat, releaseLon, currentTimeHour, selectedDepths, searchRadiusKm } = simulationConfig;

    // A. Release Point Beacon & Pulsing Node
    const releaseBeacon = viewer.entities.add({
      position: Cesium.Cartesian3.fromDegrees(releaseLon, releaseLat, 8_000),
      point: {
        pixelSize: 13,
        color: Cesium.Color.fromCssColorString('#f59e0b'),
        outlineColor: Cesium.Color.BLACK,
        outlineWidth: 2.5,
      },
      label: {
        text: `Release ${releaseLat.toFixed(3)}° N, ${releaseLon.toFixed(3)}° E`,
        font: 'bold 11px "JetBrains Mono", monospace',
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        fillColor: Cesium.Color.fromCssColorString('#f59e0b'),
        outlineColor: Cesium.Color.BLACK,
        outlineWidth: 3,
        pixelOffset: new Cesium.Cartesian2(0, -18),
        verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
      },
    });
    simEntitiesRef.current.push(releaseBeacon);

    // Release radius ring
    const releaseRing = viewer.entities.add({
      position: Cesium.Cartesian3.fromDegrees(releaseLon, releaseLat, 100),
      ellipse: {
        semiMajorAxis: simulationConfig.releaseRadiusKm * 1000.0,
        semiMinorAxis: simulationConfig.releaseRadiusKm * 1000.0,
        material: Cesium.Color.fromCssColorString('#f59e0b').withAlpha(0.18),
        outline: true,
        outlineColor: Cesium.Color.fromCssColorString('#f59e0b').withAlpha(0.85),
        outlineWidth: 2,
      },
    });
    simEntitiesRef.current.push(releaseRing);

    if (!simulationResult) {
      viewer.scene.requestRender();
      return;
    }

    const isScientificResult = 'run_id' in simulationResult;
    const isDisasterResult = isScientificResult && simulationResult.manifest.scenario_type === 'river-flood-plume-screening';
    const computedFields = isDisasterResult ? simulationResult.manifest.plume_fields as PlumeFields | undefined : undefined;
    const selectedPlumeFrame = computedFields?.frames.length ? selectPlumeFrame(computedFields, currentTimeHour) : undefined;
    const disasterShowVectors = isDisasterResult && (simulationResult.manifest.disaster_overlay as { showVectors?: boolean } | undefined)?.showVectors === true;

    // B. Legacy search radius context; scientific runs use the measured release footprint only.
    if (!isScientificResult) {
      const radiusRing = viewer.entities.add({
        position: Cesium.Cartesian3.fromDegrees(releaseLon, releaseLat, 50),
        ellipse: {
          semiMajorAxis: (searchRadiusKm || 5000.0) * 1000.0,
          semiMinorAxis: (searchRadiusKm || 5000.0) * 1000.0,
          material: Cesium.Color.fromCssColorString('#00e5ff').withAlpha(0.03),
          outline: true,
          outlineColor: Cesium.Color.fromCssColorString('#00e5ff').withAlpha(0.4),
          outlineWidth: 1.5,
        },
      });
      simEntitiesRef.current.push(radiusRing);
    }

    // C. Depth Colors Map (matches user specifications)
    const depthColors: Record<number, { hex: string; color: Cesium.Color }> = {
      0: { hex: '#00e5ff', color: Cesium.Color.fromCssColorString('#00e5ff') },     // Cyan
      250: { hex: '#06b6d4', color: Cesium.Color.fromCssColorString('#06b6d4') },   // Teal
      500: { hex: '#2563eb', color: Cesium.Color.fromCssColorString('#2563eb') },   // Dark Blue
      1000: { hex: '#8b5cf6', color: Cesium.Color.fromCssColorString('#8b5cf6') }, // Deep Purple
      2000: { hex: '#ef4444', color: Cesium.Color.fromCssColorString('#ef4444') }, // Red
    };

    // D. Directional Vector Arrows (Batched into simPrimitives for 60+ FPS on iGPUs)
    const scientificVectors = isScientificResult
      ? selectedPlumeFrame?.current_vectors ?? (simulationResult.manifest.current_vectors as Array<{ latitude: number; longitude: number; u: number; v: number; speed: number; depth_m: number }> | undefined) ?? []
      : [];
    const isGlobalScientificResult = isScientificResult && simulationResult.manifest.global_longitude_wrap === true;
    const vectorArrows = isScientificResult
      ? scientificVectors.map((vector) => ({
          lat: vector.latitude,
          lon: vector.longitude,
          depthM: (vector.depth_m < 125 ? 0 : vector.depth_m < 375 ? 250 : vector.depth_m < 750 ? 500 : vector.depth_m < 1_500 ? 1_000 : 2_000) as DepthLevel,
          speedMs: vector.speed,
          headingDeg: Math.atan2(vector.u, vector.v) * 180 / Math.PI,
        }))
      : simulationResult.vectorArrows;
    if (simPrimitivesRef.current && vectorArrows.length && (!isDisasterResult || disasterShowVectors)) {
      const polylines = new Cesium.PolylineCollection();
      const degToRad = Math.PI / 180.0;

      vectorArrows.forEach((vec) => {
        if (!selectedDepths.includes(vec.depthM)) return;
        const colorConfig = depthColors[vec.depthM] || depthColors[0];
        const arrowColor = colorConfig.color.withAlpha(0.7);

        const lenDeg = selectedPlumeFrame?.current_vectors
          ? Math.min(0.08, Math.max(0.018, vec.speedMs * 0.15))
          : isGlobalScientificResult
          ? Math.min(2.2, Math.max(0.55, (vec.speedMs * 120.0) / 111.0))
          : Math.min(0.55, Math.max(0.12, (vec.speedMs * 35.0) / 111.0));
        const rad = vec.headingDeg * degToRad;

        const endLat = vec.lat + lenDeg * Math.cos(rad);
        const cosL = Math.max(0.1, Math.cos(vec.lat * degToRad));
        const endLon = vec.lon + (lenDeg * Math.sin(rad)) / cosL;

        // Shaft
        polylines.add({
          positions: Cesium.Cartesian3.fromDegreesArrayHeights([vec.lon, vec.lat, 250, endLon, endLat, 250]),
          width: 2.2,
          material: Cesium.Material.fromType('Color', { color: arrowColor }),
        });

        // Arrowhead barbs
        const barbLen = lenDeg * 0.35;
        const barbAngle = 0.45; // ~26 deg
        const b1Lat = endLat - barbLen * Math.cos(rad - barbAngle);
        const b1Lon = endLon - (barbLen * Math.sin(rad - barbAngle)) / cosL;
        const b2Lat = endLat - barbLen * Math.cos(rad + barbAngle);
        const b2Lon = endLon - (barbLen * Math.sin(rad + barbAngle)) / cosL;

        polylines.add({
          positions: Cesium.Cartesian3.fromDegreesArrayHeights([b1Lon, b1Lat, 250, endLon, endLat, 250, b2Lon, b2Lat, 250]),
          width: 1.8,
          material: Cesium.Material.fromType('Color', { color: arrowColor }),
        });
      });

      simPrimitivesRef.current.add(polylines);
    }

    // E. Simulated Particle Drifters & Streamlines
    const maxVisibleTrails = 42;
    const scientificDepth = isScientificResult ? Number(simulationResult.manifest.depth_m ?? 0) : 0;
    const trajectories = isScientificResult
      ? simulationResult.trajectories.map((trajectory) => ({
          id: trajectory.particle_id,
          depthM: Number(trajectory.points.at(-1)?.depth_m ?? scientificDepth),
          status: trajectory.status,
          terminalHour: trajectory.terminal_elapsed_seconds == null ? Infinity : trajectory.terminal_elapsed_seconds / 3600,
          points: trajectory.points.map((point) => ({
            lat: point.latitude,
            lon: point.longitude,
            depthM: Number(point.depth_m ?? scientificDepth),
            timeHour: point.elapsed_seconds / 3600,
            speedMs: 0,
          })),
        }))
      : simulationResult.trajectories;
    const trailStride = Math.max(1, Math.ceil(trajectories.length / maxVisibleTrails));
    const disasterOverlay = isDisasterResult
      ? simulationResult.manifest.disaster_overlay as { variable?: 'temperature' | 'salinity' | 'speed' | 'off'; opacity?: number; view?: PlumeView; showParticles?: boolean; depthMapIndex?: number } | undefined
      : undefined;
    const plumeVariable = disasterOverlay?.variable ?? 'salinity';

    if (computedFields?.frames.length && plumeVariable !== 'off') {
      const depthMapIndex = disasterOverlay?.depthMapIndex ?? -1;
      const background = depthMapIndex < 0 ? createBackgroundRaster(computedFields, currentTimeHour, plumeVariable, Math.min(0.68, disasterOverlay?.opacity ?? 0.82)) : null;
      if (background && computedFields.background) {
        const bounds = computedFields.background.bounds;
        simBackgroundLayerRef.current = viewer.imageryLayers.addImageryProvider(new Cesium.SingleTileImageryProvider({
          url: background.toDataURL('image/png'), tileWidth: background.width, tileHeight: background.height,
          rectangle: Cesium.Rectangle.fromDegrees(bounds.west, bounds.south, bounds.east, bounds.north),
        }));
      }
      const canvas = createPlumeRaster(computedFields, currentTimeHour, plumeVariable, disasterOverlay?.view ?? 'absolute', disasterOverlay?.opacity ?? 0.82, depthMapIndex);
      const { west, east, south, north } = computedFields.bounds;
      const wrappedWest = ((west + 180) % 360 + 360) % 360 - 180;
      const wrappedEast = ((east + 180) % 360 + 360) % 360 - 180;
      simPlumeLayerRef.current = viewer.imageryLayers.addImageryProvider(new Cesium.SingleTileImageryProvider({
        url: canvas.toDataURL('image/png'), tileWidth: canvas.width, tileHeight: canvas.height,
        rectangle: Cesium.Rectangle.fromDegrees(wrappedWest, south, wrappedEast, north),
      }));
    }

    if (isDisasterResult && !computedFields && plumeVariable !== 'off' && plumeVariable !== 'speed') {
      const checkpoints = simulationResult.manifest.plume_checkpoints as Array<{
        elapsed_seconds: number;
        temperature_anomaly_c: number;
        salinity_anomaly_pss: number;
      }> | undefined;
      const preview = simulationResult.manifest.ambient_surface_preview as {
        latitudes?: number[];
        longitudes?: number[];
        temperature_c?: Array<Array<number | null>>;
        salinity_pss?: Array<Array<number | null>>;
      } | undefined;

      if (checkpoints?.length && preview?.latitudes?.length && preview.longitudes?.length) {
        const anomalyAt = (elapsedHours: number) => {
          const checkpoint = checkpoints.reduce((nearest, candidate) => Math.abs(candidate.elapsed_seconds / 3_600 - elapsedHours) < Math.abs(nearest.elapsed_seconds / 3_600 - elapsedHours) ? candidate : nearest, checkpoints[0]);
          return plumeVariable === 'temperature' ? checkpoint.temperature_anomaly_c : checkpoint.salinity_anomaly_pss;
        };
        const riverValue = Number(simulationResult.manifest[plumeVariable === 'temperature' ? 'river_temperature_c' : 'river_salinity_pss']);
        const palette = plumeVariable === 'temperature'
          ? [[0.10, 0.28, 0.95], [0.05, 0.80, 0.95], [0.80, 0.94, 0.58], [1.00, 0.58, 0.10], [0.92, 0.16, 0.12]]
          : [[0.08, 0.22, 0.78], [0.00, 0.70, 0.92], [0.18, 0.88, 0.72], [0.84, 0.91, 0.32], [1.00, 0.54, 0.05]];
        const paletteColor = (normalized: number) => {
          const scaled = Math.min(0.999, Math.max(0, normalized)) * (palette.length - 1);
          const lowerIndex = Math.floor(scaled);
          const fraction = scaled - lowerIndex;
          const lower = palette[lowerIndex];
          const upper = palette[Math.min(palette.length - 1, lowerIndex + 1)];
          return lower.map((channel, index) => channel + (upper[index] - channel) * fraction);
        };
        const sourceValues = plumeVariable === 'temperature' ? preview.temperature_c : preview.salinity_pss;
        const allPoints = trajectories.flatMap((trajectory) => trajectory.points);
        const longitudeExtent = Math.max(0.5, Math.max(...allPoints.map((point) => point.lon)) - Math.min(...allPoints.map((point) => point.lon)));
        const latitudeExtent = Math.max(0.5, Math.max(...allPoints.map((point) => point.lat)) - Math.min(...allPoints.map((point) => point.lat)));
        const longitudePadding = Math.max(1.25, longitudeExtent * 0.45);
        const latitudePadding = Math.max(1.0, latitudeExtent * 0.45);
        const west = Math.max(preview.longitudes[0], Math.min(...allPoints.map((point) => point.lon)) - longitudePadding);
        const east = Math.min(preview.longitudes.at(-1)!, Math.max(...allPoints.map((point) => point.lon)) + longitudePadding);
        const south = Math.max(preview.latitudes[0], Math.min(...allPoints.map((point) => point.lat)) - latitudePadding);
        const north = Math.min(preview.latitudes.at(-1)!, Math.max(...allPoints.map((point) => point.lat)) + latitudePadding);
        const rasterWidth = 256;
        const rasterHeight = 256;
        const density = new Float32Array(rasterWidth * rasterHeight);
        const currentHeads = trajectories.map((trajectory) => {
          const activePoints = trajectory.points.filter((point) => point.timeHour <= currentTimeHour);
          return activePoints.at(-1);
        }).filter((point): point is NonNullable<typeof point> => Boolean(point));
        const elapsedSeconds = currentTimeHour * 3_600;
        const releaseRadiusM = Number(simulationResult.manifest.release_radius_m ?? 8_000);
        const diffusivity = Number(simulationResult.manifest.diffusivity_m2_s ?? 25);
        const kernelRadiusM = releaseRadiusM + 2.5 * Math.sqrt(Math.max(0, 2 * diffusivity * elapsedSeconds));
        const meanLatitude = (south + north) / 2;
        const metresPerPixelX = Math.max(1, (east - west) * 111_320 * Math.cos(meanLatitude * Math.PI / 180) / rasterWidth);
        const metresPerPixelY = Math.max(1, (north - south) * 111_320 / rasterHeight);
        const sigmaPixels = Math.max(2.2, Math.min(18, kernelRadiusM / Math.max(metresPerPixelX, metresPerPixelY)));
        const splatRadius = Math.ceil(sigmaPixels * 3);
        currentHeads.forEach((point) => {
          const centerX = (point.lon - west) / Math.max(1e-6, east - west) * (rasterWidth - 1);
          const centerY = (north - point.lat) / Math.max(1e-6, north - south) * (rasterHeight - 1);
          const minX = Math.max(0, Math.floor(centerX - splatRadius));
          const maxX = Math.min(rasterWidth - 1, Math.ceil(centerX + splatRadius));
          const minY = Math.max(0, Math.floor(centerY - splatRadius));
          const maxY = Math.min(rasterHeight - 1, Math.ceil(centerY + splatRadius));
          for (let y = minY; y <= maxY; y += 1) {
            for (let x = minX; x <= maxX; x += 1) {
              const distanceSquared = (x - centerX) ** 2 + (y - centerY) ** 2;
              density[y * rasterWidth + x] += Math.exp(-distanceSquared / (2 * sigmaPixels * sigmaPixels));
            }
          }
        });

        const validSourceValues = (sourceValues ?? []).flat().filter((value): value is number => Number.isFinite(value));
        const fieldMinimum = Math.min(riverValue, ...validSourceValues);
        const fieldMaximum = Math.max(riverValue, ...validSourceValues);
        const fieldRange = Math.max(0.001, fieldMaximum - fieldMinimum);
        const opacity = Math.min(1, Math.max(0.15, disasterOverlay?.opacity ?? 0.72));
        const anomaly = anomalyAt(currentTimeHour);
        const canvas = document.createElement('canvas');
        canvas.width = rasterWidth;
        canvas.height = rasterHeight;
        const context = canvas.getContext('2d');
        if (context && sourceValues?.length) {
          const image = context.createImageData(rasterWidth, rasterHeight);
          for (let y = 0; y < rasterHeight; y += 1) {
            const latitude = north - y / (rasterHeight - 1) * (north - south);
            const sourceY = Math.max(0, Math.min(preview.latitudes.length - 1, Math.round((latitude - preview.latitudes[0]) / Math.max(1e-6, preview.latitudes.at(-1)! - preview.latitudes[0]) * (preview.latitudes.length - 1))));
            for (let x = 0; x < rasterWidth; x += 1) {
              const longitude = west + x / (rasterWidth - 1) * (east - west);
              const sourceX = Math.max(0, Math.min(preview.longitudes.length - 1, Math.round((longitude - preview.longitudes[0]) / Math.max(1e-6, preview.longitudes.at(-1)! - preview.longitudes[0]) * (preview.longitudes.length - 1))));
              const ambientValue = sourceValues[sourceY]?.[sourceX];
              const outputIndex = (y * rasterWidth + x) * 4;
              if (!Number.isFinite(ambientValue)) {
                image.data[outputIndex + 3] = 0;
                continue;
              }
              const plumeMix = 1 - Math.exp(-density[y * rasterWidth + x] * 0.42);
              const reconstructedValue = Number(ambientValue) + anomaly * plumeMix;
              const rgb = paletteColor((reconstructedValue - fieldMinimum) / fieldRange);
              image.data[outputIndex] = Math.round(rgb[0] * 255);
              image.data[outputIndex + 1] = Math.round(rgb[1] * 255);
              image.data[outputIndex + 2] = Math.round(rgb[2] * 255);
              image.data[outputIndex + 3] = Math.round(255 * opacity * (0.24 + plumeMix * 0.66));
            }
          }
          context.putImageData(image, 0, 0);
          const provider = new Cesium.SingleTileImageryProvider({
            url: canvas.toDataURL('image/png'),
            tileWidth: rasterWidth,
            tileHeight: rasterHeight,
            rectangle: Cesium.Rectangle.fromDegrees(west, south, east, north),
          });
          simPlumeLayerRef.current = viewer.imageryLayers.addImageryProvider(provider);
        }
      }
    }

    trajectories.forEach((traj, idx) => {
      if (!isScientificResult && !selectedDepths.map(Number).includes(traj.depthM)) return;

      const activePts = traj.points.filter((pt) => pt.timeHour <= currentTimeHour);
      if (activePts.length === 0 || (isDisasterResult && disasterOverlay?.showParticles === false)) return;

      const headPt = activePts[activePts.length - 1];
      const visualDepth = headPt.depthM < 125 ? 0 : headPt.depthM < 650 ? 250 : headPt.depthM < 1_500 ? 1000 : 2000;
      const colorConfig = depthColors[visualDepth];
      const isTerminal = !('terminalHour' in traj) || currentTimeHour >= Number(traj.terminalHour);
      const statusColor = traj.status === 'beached' && isTerminal ? Cesium.Color.fromCssColorString('#fb7185') : colorConfig.color;
      const trailColor = statusColor.withAlpha(isDisasterResult && plumeVariable !== 'off' ? 0.16 : 0.58);

      if (activePts.length >= 2 && idx % trailStride === 0) {
        const coords: number[] = [];
        activePts.forEach((pt) => coords.push(pt.lon, pt.lat, 6_000));

        const trailEntity = viewer.entities.add({
          polyline: {
            positions: Cesium.Cartesian3.fromDegreesArrayHeights(coords),
            width: isDisasterResult && plumeVariable !== 'off' ? 1.25 : Math.max(2.2, simulationConfig.particleSize * 0.8),
            material: trailColor,
          },
        });
        simEntitiesRef.current.push(trailEntity);
      }

      // Current particle position head
      const headEntity = viewer.entities.add({
        position: Cesium.Cartesian3.fromDegrees(headPt.lon, headPt.lat, 7_000),
        point: {
          pixelSize: simulationConfig.particleSize * (isDisasterResult && plumeVariable !== 'off' ? 0.65 : 2.5),
          color: statusColor.withAlpha(isDisasterResult && plumeVariable !== 'off' ? 0.7 : 1),
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: isDisasterResult && plumeVariable !== 'off' ? 0 : 1.5,
        },
      });
      simEntitiesRef.current.push(headEntity);
    });

    if (isScientificResult && !isGlobalScientificResult && lastFramedSimulationRunRef.current !== simulationResult.run_id) {
      lastFramedSimulationRunRef.current = simulationResult.run_id;
      const allPoints = trajectories.flatMap((trajectory) => trajectory.points);
      const minimumLongitude = Math.min(...allPoints.map((point) => point.lon), releaseLon);
      const maximumLongitude = Math.max(...allPoints.map((point) => point.lon), releaseLon);
      const minimumLatitude = Math.min(...allPoints.map((point) => point.lat), releaseLat);
      const maximumLatitude = Math.max(...allPoints.map((point) => point.lat), releaseLat);
      const longitudePadding = Math.max(1.35, (maximumLongitude - minimumLongitude) * 2.5);
      const latitudePadding = Math.max(1.05, (maximumLatitude - minimumLatitude) * 2.5);
      viewer.camera.flyTo({
        destination: computedFields ? Cesium.Rectangle.fromDegrees(
          ((computedFields.bounds.west - 0.35 + 180) % 360 + 360) % 360 - 180,
          computedFields.bounds.south - 0.35,
          ((computedFields.bounds.east + 0.35 + 180) % 360 + 360) % 360 - 180,
          computedFields.bounds.north + 0.35,
        ) : Cesium.Rectangle.fromDegrees(
          minimumLongitude - longitudePadding,
          minimumLatitude - latitudePadding,
          maximumLongitude + longitudePadding,
          maximumLatitude + latitudePadding,
        ),
        duration: 1.2,
      });
    }

    viewer.scene.requestRender();
  }, [
    simulationConfig?.enabled,
    simulationConfig?.currentTimeHour,
    simulationConfig?.selectedDepths,
    simulationConfig?.releaseLat,
    simulationConfig?.releaseLon,
    simulationConfig?.releaseRadiusKm,
    simulationConfig?.particleSize,
    simulationResult,
  ]);

  return (
    <div
      ref={containerRef}
      className="absolute inset-0 w-full h-full cursor-crosshair overflow-hidden select-none"
      style={{ background: '#020617' }}
    />
  );
};
