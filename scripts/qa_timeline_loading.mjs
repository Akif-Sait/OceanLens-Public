import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';

const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist', '--disable-extensions'] });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('http://127.0.0.1:5173', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('input[aria-label="Ocean analysis time"]', { timeout: 60_000 });
  const responseReady = page.waitForResponse((response) => response.url().includes('/field-json') && response.url().includes('time_offset_hours=13'), { timeout: 60_000 });
  await page.$eval('input[aria-label="Ocean analysis time"]', (input) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '13');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const response = await responseReady;
  assert.ok(response.ok(), await response.text());
  const field = await response.json();
  assert.equal(field.time_interpolation.lower_index, 13);
  assert.equal(field.time_interpolation.upper_index, 14);
  assert.equal(field.time_interpolation.weight, 0);
  const selectedRange = await page.$eval('input[aria-label="Ocean start date and time"]', (input) => ({ value: input.value, min: input.min }));
  assert.equal(selectedRange.min, '');
  const beforePlay = Number(await page.$eval('input[aria-label="Ocean analysis time"]', (input) => input.value));
  await page.click('button[aria-label="Play source timeline"]');
  await page.waitForSelector('button[aria-label="Pause source timeline"]', { timeout: 60_000 });
  await page.waitForFunction((before) => Number(document.querySelector('input[aria-label="Ocean analysis time"]').value) > before, {}, beforePlay);
  await page.click('button[aria-label="Pause source timeline"]');

  await page.select('select[aria-label="Ocean region"]', 'global');
  await page.waitForFunction(() => Number(document.querySelector('input[aria-label="Ocean analysis time"]')?.max) >= 200, { timeout: 60_000 });
  const globalTimeline = await page.$eval('input[aria-label="Ocean analysis time"]', (input) => ({ max: Number(input.max), disabled: input.disabled }));
  assert.equal(globalTimeline.max, 204);
  assert.equal(globalTimeline.disabled, false);
  await page.click('button[aria-label="Play source timeline"]');
  await page.waitForSelector('button[aria-label="Pause source timeline"]', { timeout: 60_000 });
  await page.waitForFunction(() => Number(document.querySelector('input[aria-label="Ocean analysis time"]')?.value) >= 1, { timeout: 60_000 });
  await page.click('button[aria-label="Pause source timeline"]');
  const globalFrame = await page.$eval('input[aria-label="Ocean analysis time"]', (input) => Number(input.value));
  assert.ok(globalFrame >= 1 && globalFrame < 204);
  await page.waitForFunction(() => document.querySelector('[data-testid="ocean-heatmap-legend"]')?.title.includes('25°'), { timeout: 60_000 });
  const readLegendSpan = () => page.$eval('[data-testid="ocean-heatmap-legend"]', (legend) => {
    const [minimum, maximum] = [...legend.querySelectorAll('span')].map((item) => Number.parseFloat(item.textContent));
    return maximum - minimum;
  });
  const localSpan = await readLegendSpan();
  assert.ok(localSpan > 0 && localSpan < 15, `local global-source contrast span: ${localSpan}`);
  await page.select('select[aria-label="Global heatmap color scale"]', 'global');
  await page.waitForFunction(() => document.querySelector('[data-testid="ocean-heatmap-legend"]')?.title.includes('all local source times'));
  const globalSpan = await readLegendSpan();
  assert.ok(globalSpan > localSpan + 10, `fixed global-source span: ${globalSpan}`);
  const opacity = await page.$eval('input[aria-label="Field opacity"]', (input) => ({ min: input.min, max: input.max }));
  assert.deepEqual(opacity, { min: '0', max: '1' });
  await page.$eval('input[aria-label="Field opacity"]', (input) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '0');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForFunction(() => document.querySelector('input[aria-label="Field opacity"]')?.parentElement?.innerText.includes('0.00'));

  const clickNav = async (label) => {
    await page.evaluate((text) => [...document.querySelectorAll('button')].find((button) => button.textContent.trim() === text)?.click(), label);
  };
  await clickNav('Data');
  await page.waitForFunction(() => document.body.innerText.includes('Scientific data catalog'), { timeout: 60_000 });
  await page.waitForFunction(() => !document.body.innerText.includes('Loading catalog and network metadata'), { timeout: 60_000 });
  await clickNav('Model Lab');
  await page.waitForFunction(() => document.body.innerText.toLowerCase().includes('latest recorded run') || document.body.innerText.includes('No experiment manifest'), { timeout: 60_000 });
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ selectedRange, interpolation: field.time_interpolation, globalTimeline, globalFrame, localSpan, globalSpan, opacity, dataLoaded: true, modelLabLoaded: true, errors }));
} finally {
  await browser.close();
}
