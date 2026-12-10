import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { mkdir, writeFile } from 'node:fs/promises';

const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1800, height: 1100 });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await mkdir('.codex-runtime/disaster-fields-qa', { recursive: true });
  await page.goto('http://127.0.0.1:5173', { waitUntil: 'domcontentloaded' });
  const rasterChecks = await page.evaluate(async () => {
    const raster = await import('/src/services/plumeRaster.ts');
    const frame = { elapsed_seconds: 0, temperature_c: [28, 25, null, 29], temperature_anomaly_c: [0, -3, null, 1], salinity_pss: [35, 20, null, 36], salinity_anomaly_pss: [0, -15, null, 1], freshwater_fraction: [0, 0.4, null, 0.1], current_speed_m_s: [0.3, 0.5, null, 0.7] };
    const fields = { width: 2, height: 2, bounds: { west: 80, east: 82, south: 15, north: 17 }, frames: [frame] };
    const canvas = raster.createPlumeRaster(fields, 0, 'temperature', 'anomaly', 1);
    const pixels = [...canvas.getContext('2d').getImageData(0, 0, 2, 2).data];
    const unavailable = raster.createPlumeRaster(fields, 0, 'speed', 'anomaly', 1).getContext('2d').getImageData(0, 0, 2, 2).data;
    return { pixels, baseline: raster.plumeValues(frame, 'temperature', 'baseline'), noSpeedResponse: ![...unavailable].some(Boolean), strongest: raster.strongestPlumeCell(fields, 0) };
  });
  assert.equal(rasterChecks.pixels[11], 0, 'unchanged cell must be transparent');
  assert.equal(rasterChecks.pixels[3], 0, 'missing cell must be transparent');
  assert.equal(rasterChecks.pixels[15], 255, 'negative anomaly must be visible');
  assert.ok(rasterChecks.pixels[14] > rasterChecks.pixels[12], 'negative anomaly must be blue');
  assert.deepEqual(rasterChecks.baseline, [28, 28, null, 28]);
  assert.ok(rasterChecks.noSpeedResponse, 'no invented speed response raster');
  assert.equal(rasterChecks.strongest.speed, 0.5);
  const click = async (label) => {
    await page.waitForFunction((value) => [...document.querySelectorAll('button')].some((button) => button.textContent.trim() === value), {}, label);
    await page.evaluate((value) => [...document.querySelectorAll('button')].find((button) => button.textContent.trim() === value).click(), label);
  };
  await click('Disaster Control');
  await page.waitForFunction(() => document.body.innerText.includes('15 real source frames'));
  await page.select('select', '0');
  const responseReady = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/disaster-simulations'), { timeout: 60000 });
  await click('Run screening model');
  const response = await responseReady;
  assert.ok(response.ok());
  await page.waitForFunction(() => document.body.innerText.includes('Saved locally until you delete it.'), { timeout: 60000 });
  await page.waitForFunction(() => document.body.innerText.includes('Strongest freshwater signal'));
  const comparison = await page.evaluate(() => [...document.querySelectorAll('table')][0].innerText);
  assert.ok(comparison.includes('Response not solved'));
  const rasterImages = await page.evaluate(async () => {
    const raster = await import('/src/services/plumeRaster.ts');
    const saved = await new Promise((resolve, reject) => {
      const request = indexedDB.open('oceanlens-local-evidence', 1);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const database = request.result;
        const transaction = database.transaction('disaster-runs', 'readonly');
        const record = transaction.objectStore('disaster-runs').get(document.querySelector('select[aria-label="Saved disaster runs"]').value);
        record.onsuccess = () => resolve(record.result);
        transaction.oncomplete = () => database.close();
      };
    });
    const fields = saved.result.manifest.plume_fields;
    return ['absolute', 'anomaly'].map((view) => raster.createPlumeRaster(fields, 72, 'salinity', view, 1).toDataURL('image/png'));
  });
  await writeFile('.codex-runtime/disaster-fields-qa/raw-absolute.png', Buffer.from(rasterImages[0].split(',')[1], 'base64'));
  await writeFile('.codex-runtime/disaster-fields-qa/raw-anomaly.png', Buffer.from(rasterImages[1].split(',')[1], 'base64'));
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 1800)));
  await page.screenshot({ path: '.codex-runtime/disaster-fields-qa/salinity.png' });
  await page.select('select[aria-label="Plume field comparison"]', 'anomaly');
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 1000)));
  await page.screenshot({ path: '.codex-runtime/disaster-fields-qa/change.png' });
  await click('Current speed');
  assert.equal(await page.$eval('select[aria-label="Plume field comparison"]', (select) => select.value), 'baseline');
  assert.ok(await page.$eval('option[value="anomaly"]', (option) => option.disabled));
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 1000)));
  await page.screenshot({ path: '.codex-runtime/disaster-fields-qa/speed.png' });
  await click('Accuracy & evidence');
  await page.waitForFunction(() => document.querySelector('dialog')?.innerText.includes('0.292'));
  const evidenceText = await page.$eval('dialog', (dialog) => dialog.innerText);
  assert.ok(evidenceText.includes('0.042'));
  assert.ok(evidenceText.includes('Still unmeasured'));
  await page.screenshot({ path: '.codex-runtime/disaster-fields-qa/evidence.png' });
  await page.click('dialog button');
  assert.equal(await page.$('dialog'), null);
  assert.deepEqual(errors, []);
  const report = { rasterChecks, comparison, errors };
  await writeFile('.codex-runtime/disaster-fields-qa/report.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  for (const page of await browser.pages()) {
    if (page.url().includes('5173')) {
      console.error(await page.evaluate(() => document.body.innerText.slice(0, 5000)));
      await page.screenshot({ path: '.codex-runtime/disaster-fields-qa/failure.png' });
    }
  }
  throw error;
} finally {
  await browser.close();
}
