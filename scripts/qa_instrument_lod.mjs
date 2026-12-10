import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';

const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist', '--disable-extensions'] });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1600, height: 1000 });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('http://127.0.0.1:5173', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const viewer = window.cesiumViewer;
    return viewer && [...Array(viewer.dataSources.length).keys()].some((index) => viewer.dataSources.get(index).name === 'global-ocean-observing-network' && viewer.dataSources.get(index).entities.values.length > 100);
  }, { timeout: 60_000 });
  const farCount = await page.evaluate(() => {
    const viewer = window.cesiumViewer;
    const source = [...Array(viewer.dataSources.length).keys()].map((index) => viewer.dataSources.get(index)).find((item) => item.name === 'global-ocean-observing-network');
    const group = source.entities.values.find((item) => item.groupLocation && item.groupLocation.longitude > 60 && item.groupLocation.longitude < 110);
    if (!group) throw new Error('No visible Indian Ocean device group');
    viewer.selectedEntity = group;
    return source.entities.values.length;
  });
  await page.waitForFunction(() => window.cesiumViewer.camera.positionCartographic.height < 3_000_000, { timeout: 30_000 });
  await page.waitForFunction(() => {
    const viewer = window.cesiumViewer;
    const source = [...Array(viewer.dataSources.length).keys()].map((index) => viewer.dataSources.get(index)).find((item) => item.name === 'global-ocean-observing-network');
    return source?.entities.values.some((entity) => entity.instrumentData) && !source.entities.values.some((entity) => entity.groupLocation);
  }, { timeout: 30_000 });
  const nearCount = await page.evaluate(() => {
    const viewer = window.cesiumViewer;
    const source = [...Array(viewer.dataSources.length).keys()].map((index) => viewer.dataSources.get(index)).find((item) => item.name === 'global-ocean-observing-network');
    viewer.selectedEntity = source.entities.values.find((entity) => entity.instrumentData);
    return source.entities.values.length;
  });
  await page.waitForFunction(() => document.body.innerText.includes('Latest observation') || document.body.innerText.includes('Catalog ID'), { timeout: 10_000 });
  assert.ok(farCount < 2_000, `far map retained ${farCount} devices`);
  assert.ok(nearCount < farCount, `near map retained ${nearCount} vs ${farCount} distant markers`);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ farCount, nearCount, detailsOpened: true, errors }));
} finally {
  await browser.close();
}
