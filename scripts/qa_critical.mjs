import puppeteer from 'puppeteer-core';
import { mkdir } from 'node:fs/promises';

const captureDirectory = '.codex-runtime/qa-critical';
await mkdir(captureDirectory, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: true,
  args: ['--enable-webgl', '--ignore-gpu-blocklist', '--disable-extensions'],
});
const page = await browser.newPage();
await page.setViewport({ width: 2048, height: 1152, deviceScaleFactor: 1 });
const errors = [];
const failedApiRequests = [];
page.on('pageerror', (error) => errors.push(error.message));
page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
page.on('response', (response) => { if (response.url().includes('/api/v1/') && !response.ok()) failedApiRequests.push(`${response.status()} ${response.url()}`); });

const clickTab = async (label) => {
  const clicked = await page.evaluate((text) => {
    const button = [...document.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === text);
    button?.click();
    return Boolean(button);
  }, label);
  if (!clicked) throw new Error(`Missing tab: ${label}`);
};

try {
  await page.goto('http://127.0.0.1:5173', { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.waitForFunction(() => document.body.innerText.includes('Explore the global ocean'), { timeout: 60_000 });
  await new Promise((resolve) => setTimeout(resolve, 8_000));
  const explore = await page.evaluate(() => ({
    duplicateSearchRemoved: !document.body.innerText.includes('Search places, oceans, coordinates'),
    timelinePresent: Boolean(document.querySelector('input[aria-label="Ocean analysis time"]')),
    globeCanvas: document.querySelectorAll('.cesium-widget canvas').length,
    surfaceTiles: window.cesiumViewer?.scene.globe._surface?._tilesToRender?.length ?? 0,
  }));
  await page.select('select[aria-label="Ocean region"]', 'indian');
  await page.waitForFunction(() => document.body.innerText.includes('205 source frames'), { timeout: 30_000 });
  const hourlyTimeline = await page.$eval('input[aria-label="Ocean analysis time"]', (element) => ({ disabled: element.disabled, max: element.max, value: element.value }));
  await page.screenshot({ path: `${captureDirectory}/explore.png` });

  await clickTab('Compare');
  await page.waitForFunction(() => document.body.innerText.includes('2000 m') && document.body.innerText.includes('Temperature residual'), { timeout: 60_000 });
  const compare = await page.evaluate(() => ({
    surfaceEvidence: document.body.innerText.includes('Surface') && document.body.innerText.includes('evaluated'),
    deepEvidence: document.body.innerText.includes('1000 m') && document.body.innerText.includes('2000 m') && (document.body.innerText.includes('source 1941.9 m') || document.body.innerText.toLowerCase().includes('not loaded')),
  }));
  await page.screenshot({ path: `${captureDirectory}/compare.png` });

  await clickTab('Simulate');
  await page.waitForFunction(() => document.body.innerText.includes('Release setup'), { timeout: 30_000 });
  await page.waitForFunction(() => ![...document.querySelectorAll('button')].find((button) => button.textContent?.includes('Run calculation'))?.disabled, { timeout: 60_000 });
  await page.evaluate(() => [...document.querySelectorAll('button')].find((button) => button.textContent?.includes('Run calculation'))?.click());
  await page.waitForFunction(() => document.body.innerText.includes('Trajectories are plotted directly on the globe.'), { timeout: 120_000 });
  const simulate = await page.evaluate(() => ({
    runVisible: document.body.innerText.includes('Displaying'),
    trajectoryLines: (window.cesiumViewer?.entities.values ?? []).filter((entity) => entity.polyline).length,
  }));
  await page.screenshot({ path: `${captureDirectory}/simulate.png` });

  await clickTab('Disaster Control');
  await page.waitForFunction(() => document.body.innerText.includes('River plume experiment'), { timeout: 30_000 });
  await page.select('select', '0');
  await page.evaluate(() => {
    const setRange = (labelText, value) => {
      const label = [...document.querySelectorAll('label')].find((candidate) => candidate.textContent?.includes(labelText));
      const input = label?.querySelector('input[type="range"]');
      if (!input) throw new Error(`Missing range: ${labelText}`);
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(input, String(value));
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    setRange('Scenario duration', 24);
    setRange('Particles', 100);
  });
  await page.waitForFunction(() => ![...document.querySelectorAll('button')].find((button) => button.textContent?.includes('Run screening model'))?.disabled, { timeout: 60_000 });
  await page.evaluate(() => [...document.querySelectorAll('button')].find((button) => button.textContent?.includes('Run screening model'))?.click());
  await page.waitForFunction(() => document.body.innerText.includes('Plume salinity') && document.body.innerText.includes('Freshwater budget') && document.body.innerText.includes('Saved locally until you delete it.'), { timeout: 120_000 });
  await new Promise((resolve) => setTimeout(resolve, 10_000));
  const disaster = await page.evaluate(() => ({
    forcingVisible: document.body.innerText.includes('Integrated flood volume'),
    limitationsVisible: document.body.innerText.includes('Decision boundary'),
    salinityHeatmapVisible: document.body.innerText.includes('Plume salinity'),
    heatmapControlsVisible: document.body.innerText.includes('Ocean heatmap') && document.body.innerText.includes('Plume temperature') === false,
    timelinePresent: Boolean(document.querySelector('input[aria-label="Disaster simulation time"]')),
    trajectoriesVisible: (window.cesiumViewer?.entities.values ?? []).filter((entity) => entity.polyline).length,
    primitiveCollections: (window.cesiumViewer?.scene.primitives?._primitives ?? []).map((primitive) => ({ type: primitive.constructor?.name, length: primitive.length ?? null })),
    staleSurfaceEntity: Boolean(window.cesiumViewer?.entities.getById('oceanlens-scientific-surface')),
  }));
  await page.screenshot({ path: `${captureDirectory}/disaster.png` });
  await page.evaluate(() => [...document.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Temp')?.click());
  await page.waitForFunction(() => document.body.innerText.includes('Plume temperature'), { timeout: 10_000 });
  disaster.temperatureToggleWorks = true;
  await page.screenshot({ path: `${captureDirectory}/disaster-temperature.png` });
  await page.evaluate(() => [...document.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Accuracy & evidence')?.click());
  await page.waitForFunction(() => document.querySelector('dialog[open]')?.textContent?.includes('Harvey 2017 flood-plume pilot'), { timeout: 15_000 });
  disaster.harveyEvidenceVisible = await page.$eval('dialog[open]', (dialog) => dialog.textContent.includes('215') && dialog.textContent.includes('does not demonstrate flood-plume skill') && dialog.textContent.includes('In-water salinity during Harvey') && dialog.textContent.includes('Did the source salinity capture the flood?') && dialog.textContent.includes('climatological runoff') && dialog.textContent.includes('Plume over an evolving ocean baseline') && dialog.textContent.includes('42043') && dialog.textContent.includes('42050'));

  console.log(JSON.stringify({ explore, hourlyTimeline, compare, simulate, disaster, errors, failedApiRequests }, null, 2));
  const criticalFailedApiRequests = failedApiRequests.filter((request) => !request.includes('/observations?'));
  const fatalErrors = errors.filter((message) => !message.startsWith('Failed to load resource:'));
  if (fatalErrors.length || criticalFailedApiRequests.length || !explore.duplicateSearchRemoved || !compare.deepEvidence || simulate.trajectoryLines < 1 || disaster.trajectoriesVisible < 1 || !disaster.salinityHeatmapVisible || !disaster.timelinePresent || !disaster.temperatureToggleWorks || !disaster.harveyEvidenceVisible || disaster.staleSurfaceEntity) process.exitCode = 1;
} catch (error) {
  await page.screenshot({ path: `${captureDirectory}/failure.png` }).catch(() => undefined);
  console.error(JSON.stringify({ error: String(error), body: (await page.evaluate(() => document.body.innerText)).slice(0, 5_000), errors, failedApiRequests }, null, 2));
  process.exitCode = 1;
} finally {
  await browser.close();
}
