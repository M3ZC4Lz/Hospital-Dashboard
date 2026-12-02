import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { login, passwordFor } from './auth';

test('แดชบอร์ดโหลดได้ และไม่มี accessibility violation ระดับ critical', async ({ page }) => {
  await login(page);
  await page.goto('/?page=dashboard');
  await expect(page.getByText('รายงานฝ่ายการพยาบาล')).toBeVisible();
  await expect(page.locator('.app-shell')).toBeVisible();

  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  const critical = results.violations.filter((v) => v.impact === 'critical');
  expect(critical.map((v) => v.id)).toEqual([]);
});

test('ตารางข้อมูลแสดงผล และส่งออก CSV ได้', async ({ page }) => {
  await login(page);
  await page.goto('/?page=records');
  await expect(page.getByRole('heading', { name: 'ตารางข้อมูล' })).toBeVisible();

  const exportButton = page.getByRole('button', { name: 'ส่งออก CSV' });
  await expect(exportButton).toBeEnabled();

  const [download] = await Promise.all([page.waitForEvent('download'), exportButton.click()]);
  expect(download.suggestedFilename()).toMatch(/\.csv$/);
});

test('ผู้บริหารเปิดหน้ากรอกข้อมูลไม่ได้', async ({ page }) => {
  await login(page, 'pilot-exec');
  await page.goto('/?page=entry');

  await expect(page.getByText('ไม่มีสิทธิ์เข้าถึงการกรอกข้อมูล')).toBeVisible();
  await expect(page.getByRole('button', { name: /กรอกข้อมูล/ })).toHaveCount(0);
});

test('หน้านี้คุณภาพแสดงความครบถ้วนรายหน่วย–เดือน', async ({ page }) => {
  await login(page, 'pilot-data');
  await page.goto('/?page=quality');

  await expect(page.getByRole('heading', { name: 'ความครบถ้วนรายหน่วย–เดือน' })).toBeVisible();
  const table = page.locator('.completeness-table');
  await expect(table).toBeVisible();
  await expect(table.locator('tbody tr')).toHaveCount(14);
  await expect(table.getByText('W.5', { exact: true })).toBeVisible();
});

test('รหัสผ่านผิดเข้าสู่ระบบไม่ได้ และส่งหัวข้อสิทธิ์เองไม่ผ่าน', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('ชื่อผู้ใช้').fill('pilot-data');
  await page.getByLabel('รหัสผ่าน').fill(`${passwordFor('pilot-data')}-wrong`);
  await page.getByRole('button', { name: 'เข้าสู่ระบบ' }).click();
  await expect(page.getByText('เข้าสู่ระบบไม่สำเร็จ')).toBeVisible();
  await expect(page.locator('.app-shell')).toHaveCount(0);

  const forged = await page.request.get('/api/units', { headers: { 'x-pilot-user': 'pilot-data' } });
  expect(forged.status()).toBe(401);
});
