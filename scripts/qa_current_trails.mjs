import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { mkdir, writeFile } from 'node:fs/promises';

const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewport({ width: 1600, height: 1000 });
  await page.goto('http://127.0.0.1:5173', { waitUntil: 'domcontentloaded' });
  const physics = await page.evaluate(async () => {
    const { sampleFlow, advanceFlow } = await import('/src/services/flowField.ts');
    const axis = [0, 1, 2, 3];
    const grid = { longitudes: axis, latitudes: axis, eastward: new Float32Array(16).fill(1), northward: new Float32Array(16), wetCells: new Uint8Array(9).fill(1) };
    const point = advanceFlow(grid, 0.5, 0.5, 3600);
    const double = advanceFlow({ ...grid, eastward: new Float32Array(16).fill(2) }, 0.5, 0.5, 3600);
    const calm = advanceFlow({ ...grid, eastward: new Float32Array(16) }, 0.5, 0.5, 3600);
    const barrier = { ...grid, wetCells: new Uint8Array([1, 0, 1, 1, 0, 1, 1, 0, 1]) };
    const dry = advanceFlow(barrier, 0.9, 0.5, 30000);
    const bilinear = sampleFlow({ ...grid, eastward: Float32Array.from({ length: 16 }, (_, index) => index % 4), northward: Float32Array.from({ length: 16 }, (_, index) => Math.floor(index / 4)) }, 0.25, 0.75);
    const periodic = { ...grid, periodic_longitude: true, longitudes: [-179, -178, 179, 181] };
    const seamWest = sampleFlow(periodic, -180, 0.5);
    const seamEast = sampleFlow(periodic, 180, 0.5);
    const seamCrossing = advanceFlow(periodic, 180.99, 0.5, 3600);
    return { point, double, calm, dry, bilinear, seamWest, seamEast, seamCrossing, outside: sampleFlow(grid, 4, 0.5) };
  });
  assert.ok(Math.abs(physics.point[0] - (0.5 + 3600 / (6371000 * Math.PI / 180 * Math.cos(0.5 * Math.PI / 180)))) < 1e-9);
  assert.ok(Math.abs((physics.double[0] - 0.5) / (physics.point[0] - 0.5) - 2) < 1e-9);
  assert.deepEqual(physics.calm, [0.5, 0.5]);
  assert.equal(physics.dry, null);
  assert.equal(physics.outside, null);
  assert.deepEqual(physics.bilinear, [0.25, 0.75]);
  assert.deepEqual(physics.seamWest, [1, 0]);
  assert.deepEqual(physics.seamEast, [1, 0]);
  assert.ok(physics.seamCrossing[0] > 180.99);
  await page.waitForFunction(() => Number(document.querySelector('[data-oceanlens-flow]')?.dataset.frames) >= 60, { timeout: 120000 });
  const snapshot = () => page.evaluate(() => {
    const canvas = document.querySelector('[data-oceanlens-flow]');
    return { particles: Number(canvas.dataset.particles), frames: Number(canvas.dataset.frames), pixels: canvas.toDataURL() };
  });
  const first = await snapshot();
  await page.waitForFunction((frame) => Number(document.querySelector('[data-oceanlens-flow]')?.dataset.frames) > frame + 30, {}, first.frames);
  const second = await snapshot();
  assert.ok(second.particles > 100);
  assert.notEqual(first.pixels, second.pixels);
  await page.evaluate(() => { window.__oceanlensFlowCanvas = document.querySelector('[data-oceanlens-flow]'); });
  await page.click('button[aria-label="Play source timeline"]');
  await page.waitForSelector('button[aria-label="Pause source timeline"]', { timeout: 60_000 });
  await page.waitForFunction(() => Number(document.querySelector('input[aria-label="Ocean analysis time"]')?.value) >= 2, { timeout: 60_000 });
  assert.equal(await page.evaluate(() => window.__oceanlensFlowCanvas === document.querySelector('[data-oceanlens-flow]')), true, 'hourly fields must not reset the current-trail canvas');
  await page.click('button[aria-label="Pause source timeline"]');
  await mkdir('.codex-runtime/current-trails-qa', { recursive: true });
  await page.screenshot({ path: '.codex-runtime/current-trails-qa/explore.png' });
  await page.evaluate(() => window.cesiumViewer.camera.setView({ destination: window.Cesium.Cartesian3.fromDegrees(80, 10, 5500000), orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 } }));
  await page.waitForFunction(() => Number(document.querySelector('[data-oceanlens-flow]')?.dataset.particles) > 1000);
  const nearFrame = (await snapshot()).frames;
  await page.waitForFunction((frame) => Number(document.querySelector('[data-oceanlens-flow]')?.dataset.frames) > frame + 150, {}, nearFrame);
  await page.screenshot({ path: '.codex-runtime/current-trails-qa/indian-ocean.png' });
  await page.evaluate(() => window.cesiumViewer.camera.setView({ destination: window.Cesium.Cartesian3.fromDegrees(-100, 40, 5500000), orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 } }));
  await page.waitForFunction(() => Number(document.querySelector('[data-oceanlens-flow]')?.dataset.particles) === 0);
  assert.equal(await page.evaluate(() => {
    const canvas = document.querySelector('[data-oceanlens-flow]');
    return canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.some(Boolean);
  }), false, 'regional currents must not leak onto the opposite hemisphere');
  const checkbox = await page.$('input[aria-label="Show ocean currents"]');
  await checkbox.click();
  await page.waitForFunction(() => !document.querySelector('[data-oceanlens-flow]'));
  await checkbox.click();
  await page.waitForFunction(() => document.querySelectorAll('[data-oceanlens-flow]').length === 1);
  assert.deepEqual(errors, []);
  await writeFile('.codex-runtime/current-trails-qa/report.json', JSON.stringify({ physics, particles: second.particles, frames: second.frames, errors }, null, 2));
  console.log(JSON.stringify({ physics, particles: second.particles, frames: second.frames, errors }));
} finally {
  await browser.close();
}
