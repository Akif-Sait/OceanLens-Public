import puppeteer from 'puppeteer-core';

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: true,
  args: ['--enable-webgl', '--ignore-gpu-blocklist', '--disable-extensions'],
});
const page = await browser.newPage();
await page.setViewport({ width: 2048, height: 1152, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (error) => errors.push(error.stack ?? error.message));
page.on('console', async (message) => {
  if (message.type() !== 'error') return;
  const values = await Promise.all(message.args().map((argument) => argument.jsonValue().catch(() => argument.toString())));
  errors.push(values.map(String).join(' '));
});

try {
  await page.goto('http://127.0.0.1:5173', { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.waitForFunction(() => document.body.innerText.includes('Explore the global ocean'), { timeout: 60_000 });
  await page.evaluate(() => [...document.querySelectorAll('button')].find((button) => button.textContent?.trim() === '3D volume')?.click());
  await new Promise((resolve) => setTimeout(resolve, 12_000));
  const state = await page.evaluate(() => ({
    body: document.body.innerText.slice(0, 2_000),
    canvases: document.querySelectorAll('canvas').length,
    volumeCanvas: document.querySelectorAll('canvas').length > 1,
  }));
  await page.screenshot({ path: 'qa-volume-final.png' });
  const sliceClicked = await page.evaluate(() => {
    const button = [...document.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim().toLowerCase() === 'slice');
    button?.click();
    return Boolean(button);
  });
  await new Promise((resolve) => setTimeout(resolve, 2_500));
  const sliceState = await page.evaluate(() => ({
    title: document.body.innerText.includes('Indian Ocean / Potential temperature'),
    depthControl: document.body.innerText.includes('Slice depth'),
    canvases: document.querySelectorAll('canvas').length,
  }));
  await page.screenshot({ path: 'qa-slice-final.png' });
  console.log(JSON.stringify({ state, sliceClicked, sliceState, errors }, null, 2));
} finally {
  await browser.close();
}
