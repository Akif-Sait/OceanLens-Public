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
page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
page.on('response', (response) => { if (response.url().includes('/api/v1/') && !response.ok()) failedApiRequests.push(`${response.status()} ${response.url()}`); });

const clickButton = async (label) => {
  const clicked = await page.evaluate((text) => {
    const button = [...document.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === text);
    button?.click();
    return Boolean(button);
  }, label);
  if (!clicked) throw new Error(`Missing button: ${label}`);
};

try {
  await page.goto('http://127.0.0.1:5173', { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.waitForFunction(() => Boolean(document.querySelector('input[aria-label="Ocean start date and time"]')), { timeout: 60_000 });
  await page.select('select[aria-label="Ocean region"]', 'indian');
  await page.waitForFunction(() => document.body.innerText.includes('205 source frames'), { timeout: 30_000 });
  await page.$eval('input[aria-label="Ocean analysis time"]', (input) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, String(Number(input.max) / 2));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await new Promise((resolve) => setTimeout(resolve, 500));
  const exploreTimeIndex = await page.$eval('input[aria-label="Ocean analysis time"]', (input) => Number(input.value));
  await clickButton('Disaster Control');
  await page.waitForFunction(() => document.body.innerText.includes('15 source frames'), { timeout: 60_000 });
  await clickButton('Accuracy & evidence');
  await page.waitForFunction(() => document.querySelector('dialog[open]')?.innerText.includes('34.1 km'), { timeout: 30_000 });
  const evidence = await page.$eval('dialog[open]', (dialog) => ({
    correctedScore: dialog.innerText.includes('34.1 km') && dialog.innerText.includes('37.4 km'),
    interval: dialog.innerText.includes('95% interval') && dialog.innerText.includes('-13.3'),
    oldFilterRemoved: dialog.innerText.includes('All supported OSMC'),
    satellite: dialog.innerText.includes('Source salinity against satellite measurements') && dialog.innerText.includes('6,885') && dialog.innerText.includes('2.22'),
  }));
  await clickButton('Close');
  const sourceChoices = await page.evaluate(() => [...document.querySelectorAll('button')].filter((button) => button.textContent?.includes('source frame') || button.textContent?.includes('source snapshot')).map((button) => button.textContent?.trim()));
  await page.evaluate(() => {
    const setRange = (labelText, value) => {
      const label = [...document.querySelectorAll('label')].find((candidate) => candidate.textContent?.includes(labelText));
      const input = label?.querySelector('input[type="range"]');
      if (!input) throw new Error(`Missing range: ${labelText}`);
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, String(value));
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    setRange('Scenario duration', 12);
    setRange('Particles', 100);
  });
  await new Promise((resolve) => setTimeout(resolve, 300));
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some((button) => button.textContent?.includes('Run screening model') && !button.disabled), { timeout: 15_000 });
  await page.evaluate(() => [...document.querySelectorAll('button')].find((button) => button.textContent?.includes('Run screening model'))?.click());
  await page.waitForFunction(() => document.body.innerText.includes('Saved locally until you delete it.') && document.body.innerText.includes('Plume salinity'), { timeout: 180_000 });
  const salinity = await page.evaluate(() => ({
    timeline: Boolean(document.querySelector('input[aria-label="Disaster simulation time"]')),
    frameInterval: Boolean(document.querySelector('select[aria-label="Replay frame interval"]')),
    savedRuns: document.querySelectorAll('select[aria-label="Saved disaster runs"] option').length,
    frameButtons: [...document.querySelectorAll('button')].filter((button) => button.title && button.title.includes('2026')).length,
    sourceChoices: document.body.innerText.includes('15 source frames') && document.body.innerText.includes('Time-frozen sensitivity run'),
  }));
  await page.screenshot({ path: 'qa-disaster-salinity-replay.png' });
  await clickButton('Temp');
  await page.waitForFunction(() => document.body.innerText.includes('Plume temperature'), { timeout: 10_000 });
  await page.screenshot({ path: 'qa-disaster-temperature-replay.png' });
  await clickButton('Replay');
  await new Promise((resolve) => setTimeout(resolve, 1_600));
  const replayHour = await page.$eval('input[aria-label="Disaster simulation time"]', (input) => Number(input.value));
  const savedBeforeDelete = await page.$$eval('select[aria-label="Saved disaster runs"] option', (options) => options.length);
  await page.click('button[aria-label="Delete saved disaster run"]');
  await page.waitForFunction((previousCount) => document.querySelectorAll('select[aria-label="Saved disaster runs"] option').length < previousCount || !document.querySelector('select[aria-label="Saved disaster runs"]'), {}, savedBeforeDelete);
  const savedAfterDelete = await page.$$eval('select[aria-label="Saved disaster runs"] option', (options) => options.length).catch(() => 0);
  const outletSelect = await page.evaluate(() => {
    const label = [...document.querySelectorAll('label')].find((candidate) => candidate.textContent?.includes('River outlet'));
    const select = label?.querySelector('select');
    if (!select) return false;
    select.value = '0';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  });
  await page.waitForFunction(() => {
    const source = [...document.querySelectorAll('button')].find((button) => button.textContent?.includes('Godavari shelf water column'));
    return source?.className.includes('border-[#36d9cc]');
  }, { timeout: 10_000 });
  const godavariSource = await page.evaluate(() => {
    const source = [...document.querySelectorAll('button')].find((button) => button.textContent?.includes('Godavari shelf water column'));
    return source?.className.includes('border-[#36d9cc]') && document.body.innerText.includes('13 source frames');
  });
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some((button) => button.textContent?.includes('Run screening model') && !button.disabled), { timeout: 15_000 });
  await page.evaluate(() => [...document.querySelectorAll('button')].find((button) => button.textContent?.includes('Run screening model'))?.click());
  await page.waitForFunction(() => document.body.innerText.includes('Saved locally until you delete it.'), { timeout: 60_000 });
  const godavariRun = await page.evaluate(() => document.body.innerText.includes('Godavari shelf water column') && document.body.innerText.includes('Plume temperature') && document.body.innerText.includes('Water-column response') && document.body.innerText.includes('47.4 m'));
  await page.select('select[aria-label="Plume map depth"]', '1');
  await page.waitForFunction(() => document.body.innerText.includes('Below-surface maps show calculated'), { timeout: 10_000 });
  const depthMap = await page.evaluate(() => document.querySelector('select[aria-label="Plume map depth"]')?.value === '1' && document.body.innerText.includes('Exact depth-specific extrema'));
  await new Promise((resolve) => setTimeout(resolve, 3_000));
  await page.screenshot({ path: 'qa-disaster-water-column.png' });
  for (const [labelText, value] of [['Latitude', '35'], ['Longitude', '-75']]) {
    await page.evaluate((label, coordinate) => {
      const input = [...document.querySelectorAll('label')].find((candidate) => candidate.textContent?.trim() === label)?.querySelector('input[type="number"]');
      if (!input) throw new Error(`Missing ${label} input`);
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, coordinate);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }, labelText, value);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  await page.waitForFunction(() => document.body.innerText.includes('The selected source does not cover this outlet.'), { timeout: 10_000 });
  const beforeGlobalSelection = await page.evaluate(() => ({
    runDisabled: [...document.querySelectorAll('button')].find((button) => button.textContent?.includes('Run screening model'))?.disabled,
    indianSourceVisible: [...document.querySelectorAll('button')].some((button) => button.textContent?.includes('Godavari shelf water column')),
    latitude: [...document.querySelectorAll('label')].find((label) => label.textContent?.trim() === 'Latitude')?.querySelector('input')?.value,
    longitude: [...document.querySelectorAll('label')].find((label) => label.textContent?.trim() === 'Longitude')?.querySelector('input')?.value,
  }));
  await page.evaluate(() => [...document.querySelectorAll('button')].find((button) => button.textContent?.includes('Global hourly surface overview'))?.click());
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some((button) => button.textContent?.includes('Run screening model') && !button.disabled), { timeout: 15_000 });
  const afterGlobalSelection = await page.evaluate(() => ({
    runDisabled: [...document.querySelectorAll('button')].find((button) => button.textContent?.includes('Run screening model'))?.disabled,
    latitude: [...document.querySelectorAll('label')].find((label) => label.textContent?.trim() === 'Latitude')?.querySelector('input')?.value,
    longitude: [...document.querySelectorAll('label')].find((label) => label.textContent?.trim() === 'Longitude')?.querySelector('input')?.value,
  }));
  for (const [labelText, value] of [['Latitude', '40'], ['Longitude', '-100']]) {
    await page.evaluate((label, coordinate) => {
      const input = [...document.querySelectorAll('label')].find((candidate) => candidate.textContent?.trim() === label)?.querySelector('input[type="number"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, coordinate);
      input?.dispatchEvent(new Event('input', { bubbles: true }));
      input?.dispatchEvent(new Event('change', { bubbles: true }));
    }, labelText, value);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  await page.waitForFunction(() => document.body.innerText.includes('No valid wet release:'), { timeout: 15_000 });
  const landReleaseBlocked = await page.evaluate(() => [...document.querySelectorAll('button')].find((button) => button.textContent?.includes('Run screening model'))?.disabled);
  console.log(JSON.stringify({ exploreTimeIndex, sourceChoices, evidence, salinity, replayHour, savedBeforeDelete, savedAfterDelete, outletSelect, godavariSource, godavariRun, depthMap, beforeGlobalSelection, afterGlobalSelection, landReleaseBlocked, errors, failedApiRequests }, null, 2));
  if (exploreTimeIndex <= 0 || exploreTimeIndex >= 204 || sourceChoices.length < 2 || !evidence.correctedScore || !evidence.interval || !evidence.oldFilterRemoved || !evidence.satellite || !salinity.timeline || !salinity.frameInterval || salinity.savedRuns < 1 || salinity.frameButtons < 2 || !salinity.sourceChoices || replayHour <= 0 || savedAfterDelete >= savedBeforeDelete || !outletSelect || !godavariSource || !godavariRun || !depthMap || !beforeGlobalSelection.runDisabled || beforeGlobalSelection.indianSourceVisible || beforeGlobalSelection.latitude !== '35' || beforeGlobalSelection.longitude !== '-75' || afterGlobalSelection.runDisabled || afterGlobalSelection.latitude !== '35' || afterGlobalSelection.longitude !== '-75' || !landReleaseBlocked || errors.length || failedApiRequests.length) process.exitCode = 1;
} catch (error) {
  await page.screenshot({ path: 'qa-disaster-replay-failure.png' });
  console.error(JSON.stringify({ error: String(error), body: (await page.evaluate(() => document.body.innerText)).slice(0, 5_000), errors, failedApiRequests }, null, 2));
  process.exitCode = 1;
} finally {
  await browser.close();
}
