import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('แดชบอร์ดโหลดได้ และไม่มี accessibility violation ระดับ critical', async ({ page }) => {
  await page.goto('/?page=dashboard');
  await expect(page.getByText('รายงานฝ่ายการพยาบาล')).toBeVisible();
  await expect(page.locator('.app-shell')).toBeVisible();

  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  const critical = results.violations.filter((v) => v.impact === 'critical');
  expect(critical.map((v) => v.id)).toEqual([]);
});

test('ตารางข้อมูลแสดงผล และส่งออก CSV ได้', async ({ page }) => {
  await page.goto('/?page=records');
  await expect(page.getByRole('heading', { name: 'ตารางข้อมูล' })).toBeVisible();

  const exportButton = page.getByRole('button', { name: 'ส่งออก CSV' });
  await expect(exportButton).toBeEnabled();

  const [download] = await Promise.all([page.waitForEvent('download'), exportButton.click()]);
  expect(download.suggestedFilename()).toMatch(/\.csv$/);
});

test('ผู้บริหารเปิดหน้ากรอกข้อมูลไม่ได้', async ({ page }) => {
  await page.goto('/?page=dashboard');
  await page.locator('.role-select select').selectOption('exec');
  await page.goto('/?page=entry');

  await expect(page.getByText('ไม่มีสิทธิ์เข้าถึงการกรอกข้อมูล')).toBeVisible();
  await expect(page.getByRole('button', { name: /กรอกข้อมูล/ })).toHaveCount(0);
});
