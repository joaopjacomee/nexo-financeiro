import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import fs from 'node:fs';

const server = spawn('npm', ['run', 'preview', '--', '--host', '127.0.0.1'], { stdio: 'inherit' });
const browser = await chromium.launch({ headless: true });
try {
  let ready = false;
  for (let i = 0; i < 40; i++) {
    try { const response = await fetch('http://127.0.0.1:4173/nexo-financeiro/'); if (response.ok) { ready = true; break; } } catch {}
    await delay(500);
  }
  if (!ready) throw new Error('Vite preview não iniciou.');
  fs.mkdirSync('responsive-shots', { recursive: true });
  for (const viewport of [{ width: 1280, height: 900, name: 'desktop-1280' }, { width: 390, height: 844, name: 'mobile-390' }]) {
    const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, serviceWorkers: 'block' });
    const page = await context.newPage();
    await page.goto('http://127.0.0.1:4173/nexo-financeiro/', { waitUntil: 'networkidle' });
    await page.waitForSelector('.app-shell');
    await page.waitForTimeout(500);
    const metrics = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth, body: document.body.scrollWidth, app: Boolean(document.querySelector('.app-shell .page-content')) }));
    await page.screenshot({ path: 'responsive-shots/' + viewport.name + '.png', fullPage: true });
    console.log(JSON.stringify({ name: viewport.name, ...metrics }));
    if (!metrics.app || metrics.document > metrics.viewport || metrics.body > metrics.viewport) throw new Error('Overflow horizontal: ' + JSON.stringify(metrics));
    await context.close();
  }
} finally { await browser.close(); server.kill('SIGTERM'); }
