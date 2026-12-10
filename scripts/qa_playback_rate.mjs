import puppeteer from 'puppeteer-core';

const targetFrames = Number(process.argv.find((argument) => argument.startsWith('--frames='))?.split('=')[1] ?? 24);
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist', '--disable-extensions'] });
try {
  const page = await browser.newPage();
  const pendingRequests = new Map();
  const flowDurations = [];
  page.on('request', (request) => { if (request.url().includes('/flow-grid?')) pendingRequests.set(request, Date.now()); });
  page.on('requestfinished', (request) => {
    const started = pendingRequests.get(request);
    if (started != null) { flowDurations.push(Date.now() - started); pendingRequests.delete(request); }
  });
  await page.goto('http://127.0.0.1:5173', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('input[aria-label="Ocean analysis time"]', { timeout: 60_000 });
  if (process.argv.includes('--global')) {
    await page.select('select[aria-label="Ocean region"]', 'global');
    await page.waitForFunction(() => document.querySelector('select[aria-label="Ocean region"]')?.value === 'global' && Number(document.querySelector('input[aria-label="Ocean analysis time"]')?.max) >= 24, { timeout: 30_000 });
  }
  if (process.argv.includes('--no-currents')) await page.click('input[aria-label="Show ocean currents"]');
  if (process.argv.includes('--no-heatmap')) await page.evaluate(() => document.querySelector('input[type="checkbox"]')?.click());
  if (process.argv.includes('--no-instruments')) await page.evaluate(() => [...document.querySelectorAll('label')].find((label) => label.textContent?.includes('Global observing network'))?.querySelector('input')?.click());
  if (process.argv.includes('--no-observations')) await page.evaluate(() => [...document.querySelectorAll('label')].find((label) => label.textContent?.includes('Observation markers'))?.querySelector('input')?.click());
  if (!process.argv.includes('--no-heatmap')) {
    await page.waitForFunction(() => Boolean(window.cesiumViewer?.entities.getById('oceanlens-scientific-surface')), { timeout: 30_000 });
    await page.evaluate(() => {
      window.__playbackSurface = window.cesiumViewer.entities.getById('oceanlens-scientific-surface');
      window.__playbackImage = window.__playbackSurface.rectangle.material.image.getValue();
    });
  }
  await page.click('button[aria-label="Play source timeline"]');
  await page.waitForSelector('button[aria-label="Pause source timeline"]', { timeout: 60_000 });
  await page.evaluate(() => {
    const displayedImages = new Set();
    const displayedTimes = new Set();
    const displayedFieldTimes = new Map();
    const displayedFlowTimes = new Set();
    const bufferedFlowTimes = new Set();
    const viewer = window.cesiumViewer;
    const record = () => {
      const image = viewer.entities.getById('oceanlens-scientific-surface')?.rectangle.material.image.getValue();
      if (image) {
        displayedImages.add(image);
        const sourceTime = image.dataset?.sourceTime;
        if (sourceTime && !displayedFieldTimes.has(sourceTime)) displayedFieldTimes.set(sourceTime, performance.now());
      }
      const slider = document.querySelector('input[aria-label="Ocean analysis time"]');
      if (slider) displayedTimes.add(Number(slider.value));
      const flowTime = document.querySelector('canvas[data-oceanlens-flow]')?.dataset.sourceTime;
      if (flowTime) displayedFlowTimes.add(flowTime);
      const bufferedFlowTime = document.querySelector('canvas[data-oceanlens-flow]')?.dataset.bufferedFlowTime;
      if (bufferedFlowTime) bufferedFlowTimes.add(bufferedFlowTime);
    };
    viewer.scene.postRender.addEventListener(record);
    window.__playbackMonitor = { displayedImages, displayedTimes, displayedFieldTimes, displayedFlowTimes, bufferedFlowTimes, record };
  });
  const startFrame = await page.$eval('input[aria-label="Ocean analysis time"]', (input) => Number(input.value));
  const started = Date.now();
  await page.waitForFunction((target) => Number(document.querySelector('input[aria-label="Ocean analysis time"]')?.value) >= target, { timeout: 120_000 }, startFrame + targetFrames);
  const elapsedSeconds = (Date.now() - started) / 1000;
  await page.click('button[aria-label="Pause source timeline"]');
  await new Promise((resolve) => setTimeout(resolve, 150));
  const paused = await page.evaluate(() => {
    const mapTime = window.cesiumViewer.entities.getById('oceanlens-scientific-surface')?.rectangle.material.image.getValue()?.dataset?.sourceTime;
    return { slider: Number(document.querySelector('input[aria-label="Ocean analysis time"]')?.value), mapTime, flowTime: document.querySelector('canvas[data-oceanlens-flow]')?.dataset.sourceTime, label: document.querySelector('[data-testid="ocean-playback-time"]')?.textContent };
  });
  if (paused.mapTime && paused.label !== await page.evaluate((sourceTime) => new Date(sourceTime).toLocaleString(), paused.mapTime)) throw new Error(`Paused time label did not match the displayed source field: ${JSON.stringify(paused)}`);
  if (paused.mapTime && paused.flowTime && new Date(paused.mapTime).getTime() !== new Date(paused.flowTime).getTime()) throw new Error(`Paused currents did not match the displayed heatmap time: ${JSON.stringify(paused)}`);
  const displayed = await page.evaluate(() => {
    const monitor = window.__playbackMonitor;
    window.cesiumViewer.scene.postRender.removeEventListener(monitor.record);
    const times = [...monitor.displayedTimes].sort((left, right) => left - right);
    const imageTimes = [...monitor.displayedImages].map((image) => image.dataset?.sourceTime).filter(Boolean).map((time) => new Date(time).getTime()).sort((left, right) => left - right);
    const uniqueImageTimes = [...new Set(imageTimes)];
    const uniqueFlowTimes = [...monitor.displayedFlowTimes].map((time) => new Date(time).getTime()).sort((left, right) => left - right);
    const fieldPresentationTimes = [...monitor.displayedFieldTimes.values()];
    const first24FieldSeconds = fieldPresentationTimes.length > 24 ? (fieldPresentationTimes[24] - fieldPresentationTimes[0]) / 1000 : null;
    return { sourceTimes: times.length, surfaceImages: monitor.displayedImages.size, fieldTimes: uniqueImageTimes.length, flowTimes: uniqueFlowTimes.length, bufferedFlowTimes: monitor.bufferedFlowTimes.size, firstTimeIndex: times[0], lastTimeIndex: times.at(-1), missingTimeIndices: times.slice(1).reduce((count, value, index) => count + Math.max(0, value - times[index] - 1), 0), missingFieldTimes: uniqueImageTimes.slice(1).reduce((count, value, index) => count + Math.max(0, Math.round((value - uniqueImageTimes[index]) / 3_600_000) - 1), 0), missingFlowTimes: uniqueFlowTimes.slice(1).reduce((count, value, index) => count + Math.max(0, Math.round((value - uniqueFlowTimes[index]) / 3_600_000) - 1), 0), first24FieldSeconds };
  });
  const instrumentState = await page.evaluate(() => {
    const viewer = window.cesiumViewer;
    const sources = [];
    for (let index = 0; index < viewer.dataSources.length; index += 1) {
      const source = viewer.dataSources.get(index);
      sources.push({ name: source.name, entities: source.entities.values.length });
    }
    return { sources, altitude: Math.round(viewer.camera.positionCartographic.height), region: document.querySelector('select[aria-label="Ocean region"]')?.value, networkEnabled: [...document.querySelectorAll('label')].find((label) => label.textContent?.includes('Global observing network'))?.querySelector('input')?.checked };
  });
  const surface = process.argv.includes('--no-heatmap') ? null : await page.evaluate(() => {
    const entity = window.cesiumViewer.entities.getById('oceanlens-scientific-surface');
    return { stable: entity === window.__playbackSurface, imageUpdated: entity?.rectangle.material.image.getValue() !== window.__playbackImage };
  });
  if (surface && (!surface.stable || !surface.imageUpdated)) throw new Error(`Surface did not update in place: ${JSON.stringify(surface)}`);
  if (!surface && displayed.missingTimeIndices) throw new Error(`Playback skipped source times: ${JSON.stringify(displayed)}`);
  if (surface && displayed.missingFieldTimes) throw new Error(`Playback skipped heatmap fields: ${JSON.stringify(displayed)}`);
  if (!process.argv.includes('--no-currents') && (displayed.flowTimes < 2 || displayed.bufferedFlowTimes < 2)) throw new Error(`Current trails did not follow source time: ${JSON.stringify(displayed)}`);
  if (!process.argv.includes('--no-currents') && displayed.missingFlowTimes) throw new Error(`Playback skipped current fields: ${JSON.stringify(displayed)}`);
  const trails = await page.evaluate(() => ({ selectedDensity: document.querySelector('input[aria-label="Trail density"]')?.value, particles: document.querySelector('canvas[data-oceanlens-flow]')?.dataset.particles, drawnFrames: document.querySelector('canvas[data-oceanlens-flow]')?.dataset.frames, preloadedGrids: document.querySelector('canvas[data-oceanlens-flow]')?.dataset.preloadedGrids, preloadConditions: document.querySelector('canvas[data-oceanlens-flow]')?.dataset.preloadConditions }));
  console.log(JSON.stringify({ region: process.argv.includes('--global') ? 'global' : 'indian', currents: !process.argv.includes('--no-currents'), heatmap: !process.argv.includes('--no-heatmap'), instruments: !process.argv.includes('--no-instruments'), observations: !process.argv.includes('--no-observations'), instrumentState, surface, paused, displayed, trails, flowRequests: flowDurations.length, meanFlowMs: Math.round(flowDurations.reduce((sum, duration) => sum + duration, 0) / (flowDurations.length || 1)), frames: targetFrames, elapsedSeconds, measuredFps: Number((targetFrames / elapsedSeconds).toFixed(1)) }));
} finally {
  await browser.close();
}
