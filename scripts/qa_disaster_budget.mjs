import puppeteer from 'puppeteer-core';
import { mkdir, writeFile } from 'node:fs/promises';

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: true,
  args: ['--enable-webgl', '--ignore-gpu-blocklist', '--disable-extensions'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1800, height: 1100 });
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
const click = async (label) => {
  const found = await page.evaluate((text) => {
    const button = [...document.querySelectorAll('button')].find((item) => item.textContent?.trim() === text);
    button?.click();
    return Boolean(button);
  }, label);
  if (!found) throw new Error(`Missing button: ${label}`);
};

try {
  await mkdir('.codex-runtime/disaster-budget-qa', { recursive: true });
  await page.goto('http://127.0.0.1:5173', { waitUntil: 'domcontentloaded' });
  await click('Disaster Control');
  await page.waitForFunction(() => document.body.innerText.includes('15 real source frames'));
  await page.select('select', '0');
  await click('5d');
  const responseReady = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/disaster-simulations'), { timeout: 60_000 });
  const started = Date.now();
  await click('Run screening model');
  const response = await responseReady;
  if (!response.ok()) throw new Error(await response.text());
  await page.waitForFunction(() => document.body.innerText.includes('Saved locally until you delete it.'), { timeout: 60_000 });
  const completeSeconds = (Date.now() - started) / 1000;
  const result = await page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('oceanlens-local-evidence', 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      const transaction = database.transaction('disaster-runs', 'readonly');
      const record = transaction.objectStore('disaster-runs').get(document.querySelector('select[aria-label="Saved disaster runs"]').value);
      record.onerror = () => reject(record.error);
      record.onsuccess = () => {
        const simulation = record.result.result;
        const fields = simulation.manifest.plume_fields;
        resolve({ solverSeconds: simulation.runtime_ms / 1000, frames: fields.frames.length, model: simulation.manifest.disaster_model_version, maximumBudgetError: Math.max(...fields.frames.map((frame) => Math.abs(frame.budget.balance_error_m3))), finalBudget: fields.frames.at(-1).budget });
      };
      transaction.oncomplete = () => database.close();
    };
  }));
  await page.waitForFunction(() => document.body.innerText.includes('Freshwater budget'));
  await page.select('select[aria-label="Plume field comparison"]', 'anomaly');
  await page.screenshot({ path: '.codex-runtime/disaster-budget-qa/change.png' });
  await page.select('select[aria-label="Plume field comparison"]', 'baseline');
  await page.screenshot({ path: '.codex-runtime/disaster-budget-qa/baseline.png' });
  await page.select('select[aria-label="Plume field comparison"]', 'absolute');
  await click('Temp');
  await page.waitForFunction(() => document.body.innerText.includes('Plume temperature'));
  await page.screenshot({ path: '.codex-runtime/disaster-budget-qa/temperature.png' });
  if (result.frames !== 121) throw new Error('Missing hourly five-day field frames');
  if (result.maximumBudgetError > 0.01) throw new Error('Water budget does not close');
  if (errors.length) throw new Error(errors.join('\n'));
  const report = { completeSeconds, ...result, errors };
  await writeFile('.codex-runtime/disaster-budget-qa/report.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser.close();
}
