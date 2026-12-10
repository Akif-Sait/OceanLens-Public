import puppeteer from 'puppeteer-core';

const output = process.argv[2] ?? 'qa-current.png';
const url = process.argv[3] ?? 'http://127.0.0.1:5173';
const clickX = Number(process.argv[4]);
const clickY = Number(process.argv[5]);
const cameraLongitude = Number(process.argv[6]);
const cameraLatitude = Number(process.argv[7]);
const cameraHeight = Number(process.argv[8]);
const fixedTime = process.argv[9];
const toggleLabels = (process.argv[10] ?? '').split(',').filter(Boolean);
const useSwiftShader = process.env.QA_SWIFTSHADER !== '0';
const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: true,
  args: [...(useSwiftShader ? ['--use-angle=swiftshader'] : []), '--enable-webgl', '--ignore-gpu-blocklist', '--disable-extensions'],
});
const page = await browser.newPage();
await page.setViewport({ width: 2048, height: 1152, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text());
});
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
await new Promise((resolve) => setTimeout(resolve, 18_000));
if (Number.isFinite(cameraLongitude) && Number.isFinite(cameraLatitude) && Number.isFinite(cameraHeight)) {
  await page.evaluate(({ longitude, latitude, height }) => {
    const viewer = window.cesiumViewer;
    const Cesium = window.Cesium;
    viewer.camera.setView({
      destination: Cesium.Cartesian3.fromDegrees(longitude, latitude, height),
      orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 },
    });
    viewer.scene.requestRender();
  }, { longitude: cameraLongitude, latitude: cameraLatitude, height: cameraHeight });
  await new Promise((resolve) => setTimeout(resolve, 15_000));
}
if (fixedTime) {
  await page.evaluate((isoTime) => {
    const viewer = window.cesiumViewer;
    const Cesium = window.Cesium;
    viewer.clock.currentTime = Cesium.JulianDate.fromIso8601(isoTime);
    viewer.scene.requestRender();
  }, fixedTime);
}
for (const labelText of toggleLabels) {
  await page.evaluate((text) => {
    const label = [...document.querySelectorAll('label')].find((candidate) => candidate.textContent?.includes(text));
    label?.querySelector('input')?.click();
  }, labelText);
}
if (fixedTime || toggleLabels.length) await new Promise((resolve) => setTimeout(resolve, 5_000));
if (Number.isFinite(clickX) && Number.isFinite(clickY)) {
  await page.mouse.click(clickX, clickY);
  await new Promise((resolve) => setTimeout(resolve, 3_000));
}
await page.screenshot({ path: output });
const cesiumState = await page.evaluate(() => {
  const viewer = window.cesiumViewer;
  const entities = viewer?.entities.values ?? [];
  const rectangle = viewer?.camera.computeViewRectangle();
  const Cesium = window.Cesium;
  const toEarth = viewer && Cesium ? Cesium.Cartesian3.normalize(Cesium.Cartesian3.negate(viewer.camera.positionWC, new Cesium.Cartesian3()), new Cesium.Cartesian3()) : null;
  return {
    camera_height_m: viewer?.camera.positionCartographic.height,
    camera_heading_deg: Cesium ? Cesium.Math.toDegrees(viewer?.camera.heading ?? 0) : null,
    camera_pitch_deg: Cesium ? Cesium.Math.toDegrees(viewer?.camera.pitch ?? 0) : null,
    camera_earth_alignment: viewer && Cesium && toEarth ? Cesium.Cartesian3.dot(viewer.camera.directionWC, toEarth) : null,
    view_rectangle_deg: rectangle && Cesium ? [rectangle.west, rectangle.south, rectangle.east, rectangle.north].map(Cesium.Math.toDegrees) : null,
    globe_show: viewer?.scene.globe.show,
    globe_lighting: viewer?.scene.globe.enableLighting,
    tile_load_progress: viewer?.scene.globe.tilesLoaded,
    surface_tiles_to_render: viewer?.scene.globe._surface?._tilesToRender?.length ?? null,
    imagery_layers: viewer ? Array.from({ length: viewer.imageryLayers.length }, (_, index) => {
      const layer = viewer.imageryLayers.get(index);
      return { show: layer.show, alpha: layer.alpha, ready: layer.ready, provider: layer.imageryProvider?.constructor?.name };
    }) : [],
    entity_count: entities.length,
    current_entity_count: entities.filter((entity) => String(entity.id).startsWith('oceanlens-current-')).length,
    field_overlay_count: entities.filter((entity) => entity.id === 'oceanlens-scientific-surface').length,
  };
});
console.log(JSON.stringify({ output, title: await page.title(), errors, cesiumState }, null, 2));
await browser.close();
