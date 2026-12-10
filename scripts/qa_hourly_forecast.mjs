import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: true,
  args: ['--enable-webgl', '--ignore-gpu-blocklist', '--disable-extensions'],
});

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1600, height: 900 });
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.waitForFunction(() => document.body.innerText.includes('205 source frames'), { timeout: 60_000 });
  await page.waitForFunction(() => document.body.innerText.includes('241 × 241 velocity grid'), { timeout: 60_000 });
  await page.evaluate(() => [...document.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Train and predict tomorrow')?.click());
  await page.waitForSelector('input[aria-label="Forecast lead hour"]', { timeout: 60_000 });
  await page.$eval('input[aria-label="Forecast lead hour"]', (input) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '24');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForFunction(() => document.body.innerText.includes('Experimental +24 h') && document.body.innerText.includes('experimental autoregressive current forecast'), { timeout: 30_000 });
  const forecast = await page.evaluate(() => ({
    lead: Number(document.querySelector('input[aria-label="Forecast lead hour"]')?.value),
    hasHeatmap: Boolean(window.cesiumViewer?.entities.getById('oceanlens-scientific-surface')),
    hasValidation: document.body.innerText.includes('MSE skill') && document.body.innerText.includes('persistence'),
    limitationShown: document.body.innerText.includes('not independent measurements'),
  }));
  assert.equal(forecast.lead, 24);
  assert.ok(forecast.hasHeatmap);
  assert.ok(forecast.hasValidation);
  assert.ok(forecast.limitationShown);
  await page.evaluate(() => [...document.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Return to source')?.click());
  await page.waitForFunction(() => !document.body.innerText.includes('Experimental +24 h'), { timeout: 15_000 });
  assert.deepEqual(pageErrors, []);
  console.log(JSON.stringify({ forecast, returnedToSource: true, pageErrors }, null, 2));
} finally {
  await browser.close();
}
