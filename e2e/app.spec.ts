import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import { login, passwordFor } from './auth';

test('แดชบอร์ดโหลดได้ และไม่มี accessibility violation ระดับ serious', async ({ page }) => {
  await login(page);
  await page.goto('/?page=dashboard');
  await expect(page.getByText('รายงานฝ่ายการพยาบาล')).toBeVisible();
  await expect(page.locator('.app-shell')).toBeVisible();

  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(serious.map((v) => v.id)).toEqual([]);
});

test('หน้าเข้าสู่ระบบไม่มี accessibility violation ระดับ serious', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'เข้าสู่ระบบ' })).toBeVisible();
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(serious.map((v) => v.id)).toEqual([]);
});

test('เลือกหน่วยงานแล้วการ์ดตัวชี้วัดและกราฟเปลี่ยนตามแผนก', async ({ page }) => {
  await login(page);
  await page.goto('/?page=dashboard');
  await expect(page.getByText('ภาพรวมตัวชี้วัดโรงพยาบาล', { exact: true })).toBeVisible();

  await page.locator('.unit-filter').getByRole('button', { name: 'ER', exact: true }).click();
  await expect(page.getByText('ตัวชี้วัดแผนก ER', { exact: true })).toBeVisible();
  await expect(page.locator('.unit-filter .chip.active')).toHaveText('ER');
  await expect(page.locator('select[aria-label="หน่วยงาน"]')).toHaveValue('ER');

  await page.locator('.unit-filter').getByRole('button', { name: 'ทุกหน่วยงาน', exact: true }).click();
  await expect(page.getByText('ภาพรวมตัวชี้วัดโรงพยาบาล', { exact: true })).toBeVisible();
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

test('มุมมองตามไฟล์ Excel ส่งออกเป็น .xlsx ได้', async ({ page }) => {
  await login(page);
  await page.goto('/?page=records&view=sheet');

  const button = page.getByRole('button', { name: 'ส่งออก Excel' });
  await expect(button).toBeEnabled();
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
  expect(download.suggestedFilename()).toMatch(/\.xlsx$/);

  const path = await download.path();
  expect(path).toBeTruthy();
  const bytes = readFileSync(path!);
  expect(bytes.subarray(0, 2).toString('latin1')).toBe('PK');
  expect(bytes.length).toBeGreaterThan(10_000);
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

test('บันทึกข้อมูลรายเดือนแล้วคงอยู่หลังโหลดใหม่', async ({ page }) => {
  await login(page);
  await page.goto('/?page=entry&period=2026-11&unit=W5');

  const input = page.getByLabel('รับใหม่', { exact: true });
  await expect(input).toBeVisible();
  await input.fill('98');
  await page.getByRole('button', { name: /บันทึกและเผยแพร่/ }).click();
  await expect(page.getByText(/เผยแพร่แล้ว/)).toBeVisible();

  await page.reload();
  await page.goto('/?page=entry&period=2026-11&unit=W5');
  await expect(page.getByLabel('รับใหม่', { exact: true })).toHaveValue('98');
});

test('Explorer จัดกลุ่มตามหน่วยงานแสดงคอลัมน์แนวโน้มรายเดือน', async ({ page }) => {
  await login(page, 'pilot-data');
  await page.goto('/?page=explorer&metric=ward_bed_days&group=unit');
  await expect(page.getByRole('heading', { name: 'ผลลัพธ์' })).toBeVisible();

  const table = page.locator('table.data').first();
  await expect(table.getByRole('columnheader', { name: 'แนวโน้มรายเดือน' })).toBeVisible();
  const sparklines = table.locator('.sparkline');
  await expect(sparklines).toHaveCount(5);
  await expect(sparklines.first()).toHaveAttribute('aria-label', /แนวโน้มรายเดือน/);
});

test('แดชบอร์ดมุมมองเจาะลึกแสดง Dumbbell และ Waterfall', async ({ page }) => {
  await login(page, 'pilot-data');
  await page.goto('/?page=dashboard&view=deep&from=2026-01&to=2026-10');
  await page.waitForLoadState('networkidle');

  const dumbbell = page.locator('.dumbbell');
  await expect(dumbbell).toBeVisible();
  await expect(dumbbell.locator('[role="button"]')).toHaveCount(10);

  const waterfall = page.locator('.waterfall');
  await expect(waterfall).toBeVisible();
  await expect(page.locator('.waterfall-wrap').locator('xpath=ancestor::section')).toContainText('การเปลี่ยนแปลงวันนอน');
  await expect(waterfall.locator('.wf-value').last()).toHaveText('579');

  await page.goto('/?page=dashboard&view=risk');
  await expect(page.getByText('ขีดดำ = เกณฑ์เป้าหมาย').first()).toBeVisible();
});

test('แผงแดชบอร์ดสลับมุมมองกราฟและตารางได้', async ({ page }) => {
  await login(page, 'pilot-data');
  await page.goto('/?page=dashboard');
  await page.waitForLoadState('networkidle');

  const trendPanel = page.locator('section.panel').filter({ hasText: 'แนวโน้มจำนวนผู้รับบริการ' });
  await expect(trendPanel.locator('.trend')).toBeVisible();
  await trendPanel.getByRole('button', { name: 'ตาราง', exact: true }).click();
  await expect(trendPanel.locator('.trend')).toHaveCount(0);
  await expect(trendPanel.locator('.alt-table')).toBeVisible();
  await expect(trendPanel.getByRole('button', { name: 'ตาราง', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await trendPanel.getByRole('button', { name: 'กราฟ', exact: true }).click();
  await expect(trendPanel.locator('.trend')).toBeVisible();

  await page.goto('/?page=dashboard&view=deep&from=2026-01&to=2026-10');
  await page.waitForLoadState('networkidle');

  const yoyPanel = page.locator('section.panel').filter({ hasText: 'เปรียบเทียบปี 2568 กับ 2569 รายเดือน' });
  await expect(yoyPanel.locator('.dumbbell')).toBeVisible();
  await yoyPanel.getByRole('button', { name: 'ตาราง', exact: true }).click();
  await expect(yoyPanel.locator('.dumbbell')).toHaveCount(0);
  await expect(yoyPanel.locator('.alt-table tbody tr')).toHaveCount(10);

  const waterfallPanel = page.locator('section.panel').filter({ hasText: 'การเปลี่ยนแปลงวันนอน' });
  await expect(waterfallPanel.locator('.waterfall')).toBeVisible();
  await waterfallPanel.getByRole('button', { name: 'ตาราง', exact: true }).click();
  await expect(waterfallPanel.locator('.waterfall')).toHaveCount(0);
  await expect(waterfallPanel.locator('.alt-table')).toBeVisible();
  await expect(waterfallPanel.locator('.alt-table tbody tr').last()).toContainText('579');
});

test('แถบเครื่องมือแดชบอร์ดรวมปุ่มส่งออกในเมนู และเลือกช่วงเวลาได้', async ({ page }) => {
  await login(page, 'pilot-data');
  await page.goto('/?page=dashboard');
  await page.waitForLoadState('networkidle');

  await expect(page.getByRole('button', { name: 'พิมพ์ / บันทึก PDF' })).toHaveCount(0);
  const rangeButton = page.getByRole('button', { name: /ช่วงเวลา/ });
  await rangeButton.click();
  await page.locator('#dash-range-panel select').nth(1).selectOption('2026-03');
  await expect(rangeButton).toContainText('มี.ค.');
  await page.keyboard.press('Escape');
  await expect(page.locator('#dash-range-panel')).toHaveCount(0);

  await page.getByRole('button', { name: 'ส่งออก / แชร์' }).click();
  const menu = page.locator('#dash-actions-menu');
  await expect(menu.getByRole('button', { name: 'คัดลอกลิงก์' })).toBeVisible();
  await expect(menu.getByRole('button', { name: 'พิมพ์ / บันทึก PDF' })).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    menu.getByRole('button', { name: 'ส่งออก CSV' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.csv$/);
  await expect(menu).toHaveCount(0);
});

test('หน้าหลัก หน้ากรอกข้อมูล และรายงานไม่ล้นแนวนอนบนมือถือ', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);

  for (const url of ['/?page=dashboard', '/?page=entry&period=2026-11&unit=W5', '/?page=report']) {
    await page.goto(url);
    await page.waitForLoadState('networkidle');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, url).toBeLessThanOrEqual(1);
  }

  await page.goto('/?page=entry&period=2026-11&unit=W5');
  const save = page.getByRole('button', { name: /บันทึกและเผยแพร่|ยืนยันและบันทึก/ });
  await expect(save).toBeVisible();
  const box = await save.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(36);
});

test('หน้าหลักไม่มี accessibility violation ระดับ serious', async ({ page }) => {
  await login(page, 'pilot-data');

  for (const url of [
    '/?page=dashboard&unit=ER&metric=service_person',
    '/?page=dashboard&view=deep&from=2026-01&to=2026-10',
    '/?page=dashboard&view=risk',
    '/?page=report',
    '/?page=records',
    '/?page=quality',
    '/?page=users',
    '/?page=explorer',
    '/?page=explorer&metric=ward_bed_days&group=unit',
    '/?page=builder',
    '/?page=dictionary',
    '/?page=entry&period=2026-11&unit=W5',
  ]) {
    await page.goto(url);
    await page.waitForLoadState('networkidle');
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(serious.map((v) => v.id), url).toEqual([]);
  }

  await page.goto('/?page=report');
  await expect(page.getByRole('heading', { name: 'รายงานสรุปฝ่ายการพยาบาล' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'พิมพ์ / บันทึก PDF' })).toBeVisible();
});
