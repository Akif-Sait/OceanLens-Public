import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';

const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist', '--disable-extensions'] });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('http://127.0.0.1:5173', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('input[aria-label="Ocean start date and time"]', { timeout: 60_000 });
  const loadWindow = async () => {
    for (const [label, value] of [['Ocean start date and time', '2025-06-01T05:30'], ['Ocean end date and time', '2025-06-01T07:30']]) {
      await page.$eval(`input[aria-label="${label}"]`, (input, dateTime) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(input, dateTime);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }, value);
    }
    await page.evaluate(() => [...document.querySelectorAll('button')].find((button) => button.textContent?.includes('Load source hours'))?.click());
    await page.waitForFunction(() => document.body.innerText.includes('3 source frames') && document.querySelector('input[aria-label="Ocean analysis time"]')?.max === '2', { timeout: 60_000 });
    const bounds = await page.$eval('input[aria-label="Ocean analysis time"]', (input) => ({ min: input.min, max: input.max, disabled: input.disabled }));
    assert.deepEqual(bounds, { min: '0', max: '2', disabled: false });
    return bounds;
  };
  const indian = await loadWindow();
  await page.select('select[aria-label="Ocean region"]', 'global');
  await page.waitForFunction(() => document.querySelector('select[aria-label="Ocean region"]')?.value === 'global');
  const global = await loadWindow();
  await new Promise((resolve) => setTimeout(resolve, 8_000));
  await page.screenshot({ path: '.codex-runtime/qa-source-window-global.png' });
  await page.evaluate(() => [...document.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Simulate')?.click());
  await page.waitForSelector('select[aria-label="Simulation ocean source"]', { timeout: 60_000 });
  await page.evaluate(() => [...document.querySelectorAll('button')].find((button) => button.textContent?.includes('Global surface'))?.click());
  await page.waitForFunction(() => [...document.querySelectorAll('select[aria-label="Simulation ocean source"] option')].some((option) => option.value === 'window-global-a68db80b6f5f'), { timeout: 60_000 });
  await page.select('select[aria-label="Simulation ocean source"]', 'window-global-a68db80b6f5f');
  await page.waitForFunction(() => document.querySelector('select[aria-label="Simulation ocean source"]')?.value === 'window-global-a68db80b6f5f');
  assert.equal(await page.$eval('input[aria-label="Enable vertical body physics"]', (input) => input.disabled), true);
  assert.ok((await page.$eval('select[aria-label="Simulation ocean source"]', (input) => input.selectedOptions[0].textContent)).includes('Global sampled 1°'));
  await page.evaluate(() => [...document.querySelectorAll('button')].find((button) => button.textContent?.includes('Regional depth'))?.click());
  await page.waitForFunction(() => [...document.querySelectorAll('select[aria-label="Simulation ocean source"] option')].some((option) => option.value === 'window-indian-cbbaacc6676c'), { timeout: 60_000 });
  await page.select('select[aria-label="Simulation ocean source"]', 'window-indian-cbbaacc6676c');
  assert.equal(await page.$eval('input[aria-label="Enable vertical body physics"]', (input) => input.disabled), true);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ indian, global, errors }));
} finally {
  await browser.close();
}
