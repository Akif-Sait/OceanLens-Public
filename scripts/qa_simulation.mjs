import puppeteer from 'puppeteer-core';

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: true,
  args: ['--enable-webgl', '--ignore-gpu-blocklist', '--disable-extensions'],
});
const page = await browser.newPage();
await page.setViewport({ width: 2048, height: 1152, deviceScaleFactor: 1 });
const errors = [];
const failedRequests = [];
page.on('pageerror', (error) => errors.push(error.message));
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text());
});
page.on('requestfailed', (request) => failedRequests.push(`${request.method()} ${request.url()} ${request.failure()?.errorText ?? ''}`));

try {
  await page.goto('http://127.0.0.1:5173', { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await new Promise((resolve) => setTimeout(resolve, 10_000));
  await page.evaluate(() => [...document.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Simulate')?.click());
  await page.waitForFunction(() => document.body.innerText.includes('Release setup'), { timeout: 30_000 });
  await page.evaluate(() => [...document.querySelectorAll('button')].find((button) => button.textContent?.includes('Run calculation'))?.click());
  await page.waitForFunction(() => document.body.innerText.includes('Trajectories are plotted directly on the globe.'), { timeout: 120_000 });
  await new Promise((resolve) => setTimeout(resolve, 4_000));

  const completedState = await page.evaluate(() => {
    const viewer = window.cesiumViewer;
    const entities = viewer?.entities.values ?? [];
    const polylines = entities.filter((entity) => entity.polyline);
    const points = entities.filter((entity) => entity.point);
    return {
      cameraHeightM: viewer?.camera.positionCartographic.height,
      entityCount: entities.length,
      trajectoryPolylines: polylines.length,
      pointEntities: points.length,
      statusText: document.body.innerText.match(/Displaying[^.]+\./)?.[0] ?? null,
      activeTextPresent: document.body.innerText.toLowerCase().includes('active') && document.body.innerText.includes('120'),
      supportTextPresent: document.body.innerText.includes('GLO12 + 18 OSMC'),
    };
  });

  await page.screenshot({ path: 'qa-simulation-globe-final.png' });
  await page.click('button[aria-label="Play trajectory playback"]');
  await new Promise((resolve) => setTimeout(resolve, 1_500));
  const playbackState = await page.evaluate(() => ({
    hourText: document.querySelector('input[aria-label="Trajectory playback"]')?.parentElement?.querySelector('span:last-child')?.textContent ?? null,
    trajectoryPolylines: (window.cesiumViewer?.entities.values ?? []).filter((entity) => entity.polyline).length,
  }));

  console.log(JSON.stringify({ completedState, playbackState, errors, failedRequests }, null, 2));
} finally {
  await browser.close();
}
