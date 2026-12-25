// Capture the guide from the local Vite sample mode at http://localhost:5199.
// Run with: node scripts/capture-user-guide.mjs
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'vite';

const output = 'docs/user-guide/images';
await mkdir(output, { recursive: true });
const server = await createServer({ mode: 'sample', server: { host: '127.0.0.1', port: 5198, strictPort: true } });
await server.listen();
let browser;
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await context.addInitScript(() => localStorage.setItem('nursing.dataSource', 'file'));
  const page = await context.newPage();
  const base = 'http://127.0.0.1:5198/';
  if (!process.argv.includes('--pdf-only') && !process.argv.includes('--preview')) {
  for (const [route, file] of [
    ['dashboard', 'dashboard'], ['report', 'report'], ['entry', 'entry-form'],
    ['records', 'records-matrix'], ['explorer', 'explorer'], ['quality', 'quality'],
    ['dictionary', 'dictionary'], ['builder', 'builder'],
  ]) {
    await page.goto(`${base}?page=${route}`, { waitUntil: 'networkidle' });
    await page.locator('.page').first().waitFor();
    await page.screenshot({ path: `${output}/${file}.png` });
  }
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.locator('.range-btn').click();
  await page.locator('.range-panel').screenshot({ path: `${output}/dashboard-toolbar-range.png` });
  await page.locator('.range-btn').click();
  await page.locator('.tile.clickable').first().click();
  await page.locator('.data-modal').screenshot({ path: `${output}/data-table-modal.png` });
  for (const [route, label, file] of [
    ['records', 'รายการข้อมูล', 'records-list'],
    ['entry', 'ภาพรวมการกรอก', 'entry-status'],
  ]) {
    await page.goto(`${base}?page=${route}`, { waitUntil: 'networkidle' });
    const tab = page.getByRole('tab', { name: label });
    if (await tab.count()) {
      await tab.first().click();
      await page.screenshot({ path: `${output}/${file}.png` });
    }
  }
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
  await mobile.addInitScript(() => localStorage.setItem('nursing.dataSource', 'file'));
  const mobilePage = await mobile.newPage();
  await mobilePage.goto(base, { waitUntil: 'networkidle' });
  await mobilePage.screenshot({ path: `${output}/mobile-dashboard.png` });
  await mobile.close();
  }
  await page.goto(`${base}user-guide/index.html`, { waitUntil: 'networkidle' });
  if (process.argv.includes('--preview')) {
    await page.screenshot({ path: '.guide-preview.png' });
    console.log('Missing guide images:', await page.locator('img').evaluateAll(imgs =>
      imgs.filter(img => img.hasAttribute('src') && (!img.complete || img.naturalWidth === 0)).map(img => img.src)));
  } else {
    await page.pdf({ path: 'docs/user-guide/manual.pdf', format: 'A4', printBackground: true,
      margin: { top: '14mm', bottom: '14mm', left: '14mm', right: '14mm' } });
  }
  await context.close();
} finally {
  await browser?.close();
  await server.close();
}
