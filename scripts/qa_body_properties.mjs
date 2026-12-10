import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';

const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('http://127.0.0.1:5173', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some((button) => button.textContent.trim() === 'Simulate'));
  await page.evaluate(() => [...document.querySelectorAll('button')].find((button) => button.textContent.trim() === 'Simulate').click());
  await page.waitForFunction(() => document.body.innerText.includes('Equivalent diameter'));
  const labels = await page.locator('body').waitHandle();
  assert.ok(labels);
  await page.evaluate(() => {
    const setInput = (prefix, value) => {
      const input = [...document.querySelectorAll('label')].find((label) => label.textContent.startsWith(prefix)).querySelector('input');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    setInput('Equivalent diameter', '100');
  });
  await page.evaluate(() => {
    const input = [...document.querySelectorAll('label')].find((label) => label.textContent.startsWith('Body density')).querySelector('input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '500');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForFunction(() => document.body.innerText.includes('Buoyancy responds to source temperature'));
  await page.waitForFunction(() => ![...document.querySelectorAll('button')].find((button) => button.textContent.trim() === 'Run calculation').disabled);
  const responseReady = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/simulations'), { timeout: 60000 });
  await page.evaluate(() => [...document.querySelectorAll('button')].find((button) => button.textContent.trim() === 'Run calculation').click());
  const response = await responseReady;
  assert.ok(response.ok(), await response.text());
  const result = await response.json();
  assert.equal(result.manifest.body_assessment.diameter_cm, 100);
  assert.equal(result.manifest.body_assessment.density_kg_m3, 500);
  assert.equal(result.manifest.body_assessment.affects_trajectory, true);
  assert.equal(result.manifest.vertical_motion.water_density_mode, 'source');
  assert.ok(result.manifest.body_assessment.terminal_vertical_velocity_m_s < 0);
  assert.ok(result.trajectories.some((trajectory) => trajectory.points.some((point) => point.depth_m !== result.manifest.depth_m)));
  assert.equal(result.manifest.body_assessment.buoyancy, 'floating tendency');
  assert.equal(result.total_particles, 120);
  const depthSupportReady = page.waitForResponse((response) => response.url().includes('/release-support?') && response.url().includes('depth_m=250'), { timeout: 60000 });
  await page.evaluate(() => {
    const input = [...document.querySelectorAll('label')].find((label) => label.textContent.startsWith('Depth · m')).querySelector('input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '250');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const depthResponse = await depthSupportReady;
  assert.ok(depthResponse.ok());
  assert.equal((await depthResponse.json()).source_depth_m, 250);
  await page.evaluate(() => {
    const input = [...document.querySelectorAll('label')].find((label) => label.textContent.startsWith('Latitude')).querySelector('input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '20');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.evaluate(() => {
    const input = [...document.querySelectorAll('label')].find((label) => label.textContent.startsWith('Longitude')).querySelector('input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '78');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForFunction(() => document.querySelector('p[role="alert"]')?.textContent.includes('No valid wet release'));
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('button')].find((button) => button.textContent.trim() === 'Run calculation').disabled), true);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ body: result.manifest.body_assessment, particles: result.total_particles, errors }, null, 2));
} finally {
  await browser.close();
}
