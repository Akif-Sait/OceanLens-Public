import * as Cesium from 'cesium';
import { advanceFlow, sampleFlow, type FlowGrid } from './flowField';

export function attachCurrentTrails(viewer: Cesium.Viewer, getGrid: () => FlowGrid | null, count: number, acceleration: number) {
  const canvas = document.createElement('canvas');
  canvas.dataset.oceanlensFlow = 'true';
  canvas.setAttribute('aria-label', 'Animated ocean currents, accelerated frozen-field visualization');
  Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '1' });
  viewer.container.appendChild(canvas);
  const context = canvas.getContext('2d');
  if (!context) { canvas.remove(); return () => {}; }
  type Particle = { longitude: number; latitude: number; age: number; screenPosition?: [number, number] };
  let particles: Particle[] = [];
  let lastTime = performance.now();
  let lastMatrix = Cesium.Matrix4.clone(viewer.camera.viewMatrix);
  let drawingFrames = 0;
  const ellipsoid = viewer.scene.globe.ellipsoid;
  const world = new Cesium.Cartesian3();
  const normal = new Cesium.Cartesian3();
  const towardCamera = new Cesium.Cartesian3();
  const screen = new Cesium.Cartesian2();
  const pick = new Cesium.Cartesian2();
  const project = (longitude: number, latitude: number): [number, number] | null => {
    Cesium.Cartesian3.fromDegrees(longitude, latitude, 100, ellipsoid, world);
    ellipsoid.geodeticSurfaceNormal(world, normal);
    Cesium.Cartesian3.subtract(viewer.camera.positionWC, world, towardCamera);
    if (Cesium.Cartesian3.dot(normal, towardCamera) <= 0) return null;
    const position = Cesium.SceneTransforms.worldToWindowCoordinates(viewer.scene, world, screen);
    if (!position || position.x < 0 || position.y < 0 || position.x > canvas.clientWidth || position.y > canvas.clientHeight) return null;
    return [position.x, position.y];
  };
  const seed = (): Particle | null => {
    const grid = getGrid();
    if (!grid) return null;
    for (let attempt = 0; attempt < 12; attempt += 1) {
      pick.x = Math.random() * canvas.clientWidth;
      pick.y = Math.random() * canvas.clientHeight;
      const position = viewer.camera.pickEllipsoid(pick, ellipsoid, world);
      if (!position) continue;
      const location = ellipsoid.cartesianToCartographic(position);
      let longitude = Cesium.Math.toDegrees(location.longitude);
      if (longitude < grid.longitudes[0] && grid.longitudes.at(-1)! > 180) longitude += 360;
      const latitude = Cesium.Math.toDegrees(location.latitude);
      if (sampleFlow(grid, longitude, latitude)) return { longitude, latitude, age: Math.random() * 8 };
    }
    return null;
  };
  const removeRender = viewer.scene.postRender.addEventListener(() => {
    const grid = getGrid();
    if (!grid) return;
    if (canvas.dataset.sourceTime !== grid.time) canvas.dataset.sourceTime = grid.time;
    const now = performance.now();
    if (now - lastTime < 32) return;
    const elapsed = Math.min((now - lastTime) / 1000, 0.06);
    lastTime = now;
    if (document.hidden) return;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.round(canvas.clientWidth * pixelRatio);
    const height = Math.round(canvas.clientHeight * pixelRatio);
    const moved = !Cesium.Matrix4.equalsEpsilon(lastMatrix, viewer.camera.viewMatrix, 1e-6);
    if (canvas.width !== width || canvas.height !== height || moved) {
      canvas.width = width;
      canvas.height = height;
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      particles = [];
      lastMatrix = Cesium.Matrix4.clone(viewer.camera.viewMatrix, lastMatrix);
    }
    context.globalCompositeOperation = 'destination-out';
    context.fillStyle = `rgba(0,0,0,${1 - Math.exp(-elapsed / 0.9)})`;
    context.fillRect(0, 0, canvas.clientWidth, canvas.clientHeight);
    context.globalCompositeOperation = 'source-over';
    context.lineWidth = 0.75;
    context.lineCap = 'round';
    context.strokeStyle = 'rgba(233,255,251,0.52)';
    context.beginPath();
    const survivors: Particle[] = [];
    for (const particle of particles) {
      particle.age += elapsed;
      if (particle.age > 8) continue;
      const start = particle.screenPosition ?? project(particle.longitude, particle.latitude);
      if (!start) continue;
      const next = advanceFlow(grid, particle.longitude, particle.latitude, elapsed * acceleration);
      if (!next) continue;
      const end = project(next[0], next[1]);
      if (!end || Math.hypot(end[0] - start[0], end[1] - start[1]) > 60) continue;
      context.moveTo(start[0], start[1]);
      context.lineTo(end[0], end[1]);
      particle.longitude = next[0]; particle.latitude = next[1];
      particle.screenPosition = end;
      survivors.push(particle);
    }
    context.stroke();
    const births = Math.min(count - survivors.length, 180);
    for (let index = 0; index < births; index += 1) {
      const particle = seed();
      if (particle) survivors.push(particle);
    }
    particles = survivors;
    drawingFrames += 1;
    if (drawingFrames % 30 === 0) { canvas.dataset.particles = String(particles.length); canvas.dataset.frames = String(drawingFrames); }
  });
  return () => { removeRender(); canvas.remove(); particles = []; };
}
