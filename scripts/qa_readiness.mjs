import puppeteer from 'puppeteer-core';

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
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text());
});
page.on('response', (response) => {
  if (response.url().includes('/api/v1/') && !response.ok()) failedApiRequests.push(`${response.status()} ${response.url()}`);
});

const clickTab = async (label) => {
  const clicked = await page.evaluate((text) => {
    const button = [...document.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === text);
    button?.click();
    return Boolean(button);
  }, label);
  if (!clicked) throw new Error(`Navigation button not found: ${label}`);
};
const bodyIncludes = async (text) => page.evaluate((value) => document.body.innerText.includes(value), text);

try {
  await page.goto('http://127.0.0.1:5173', { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.waitForFunction(() => document.body.innerText.includes('Explore the global ocean'), { timeout: 60_000 });
  await new Promise((resolve) => setTimeout(resolve, 15_000));
  const explore = await page.evaluate(() => ({
    title: document.body.innerText.includes('Explore the global ocean'),
    operationalDataset: document.body.innerText.includes('Indian Ocean operational analysis'),
    instrumentControls: document.body.innerText.includes('Global observing network'),
    cesiumCanvas: document.querySelectorAll('.cesium-widget canvas').length,
    imageryLayers: window.cesiumViewer?.imageryLayers.length ?? 0,
    entities: window.cesiumViewer?.entities.values.length ?? 0,
    surfaceTiles: window.cesiumViewer?.scene.globe._surface?._tilesToRender?.length ?? 0,
    globeSurfaceReady: (window.cesiumViewer?.scene.globe._surface?._tilesToRender?.length ?? 0) > 0,
  }));
  await page.screenshot({ path: 'qa-readiness-explore-final.png' });

  await clickTab('Compare');
  await page.waitForFunction(() => document.body.innerText.includes('Check the model against the ocean'), { timeout: 60_000 });
  await page.waitForFunction(() => document.body.innerText.includes('NOAA OSMC'), { timeout: 60_000 });
  const compare = {
    profiles: await bodyIncludes('Observation profiles'),
    temperature: await bodyIncludes('Potential temperature'),
    salinity: await bodyIncludes('Practical salinity'),
    residualEvidence: await bodyIncludes('Temperature residual') && await bodyIncludes('Salinity residual'),
    export: await bodyIncludes('Export evidence'),
  };
  await page.screenshot({ path: 'qa-readiness-compare-final.png' });

  await clickTab('Model Lab');
  await page.waitForFunction(() => document.body.innerText.includes('Model Lab'), { timeout: 30_000 });
  await page.waitForFunction(() => document.body.innerText.includes('LATEST VERIFIED RUN'), { timeout: 60_000 });
  const modelLab = {
    manifest: await bodyIncludes('masked residual U-Net'),
    heldOut: await bodyIncludes('HELD-OUT PATCHES'),
    loss: await bodyIncludes('VALIDATION LOSS'),
    boundary: await bodyIncludes('Scientific boundary'),
    cuda: await bodyIncludes('CUDA ready'),
  };
  await page.screenshot({ path: 'qa-readiness-model-lab-final.png' });

  await clickTab('Data');
  await page.waitForFunction(() => document.body.innerText.includes('Scientific data catalog'), { timeout: 60_000 });
  await page.waitForFunction(() => document.body.innerText.includes('8,019'), { timeout: 60_000 });
  const data = {
    operational: await bodyIncludes('Copernicus'),
    platforms: await bodyIncludes('8,019'),
    ndbc: await bodyIncludes('NDBC'),
    oceanops: await bodyIncludes('OceanOPS'),
    fixtureDisclosure: await bodyIncludes('SYNTHETIC'),
  };
  await page.screenshot({ path: 'qa-readiness-data-final.png' });

  console.log(JSON.stringify({ explore, compare, modelLab, data, errors, failedApiRequests }, null, 2));
} catch (error) {
  await page.screenshot({ path: 'qa-readiness-failure.png' });
  console.log(JSON.stringify({ error: String(error), body: (await page.evaluate(() => document.body.innerText)).slice(0, 4_000), errors, failedApiRequests }, null, 2));
  process.exitCode = 1;
} finally {
  await browser.close();
}
