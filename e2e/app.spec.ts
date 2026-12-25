import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { login, passwordFor } from './auth';

test('แดชบอร์ดโหลดได้ และไม่มี accessibility violation ระดับ serious', async ({ page }) => {
  await login(page);
  await page.goto('/?page=dashboard');
  await expect(page.getByText('โรงพยาบาลมิตรภาพสามัคคี')).toBeVisible();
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

  await page.locator('.unit-filter select[aria-label="หน่วยงาน"]').selectOption('ER');
  await expect(page.getByText('ตัวชี้วัดแผนก ER', { exact: true })).toBeVisible();
  await expect(page.locator('.unit-filter select[aria-label="หน่วยงาน"]')).toHaveValue('ER');

  await page.locator('.unit-filter select[aria-label="หน่วยงาน"]').selectOption('HOSP');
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

test('หน้า Records ไม่มีมุมมอง Excel และส่งออก CSV ได้', async ({ page }) => {
  await login(page);
  await page.goto('/?page=records&view=sheet');

  await expect(page.getByRole('tab', { name: 'รายการข้อมูล' })).toBeVisible();
  await expect(page.getByRole('tab', { name: /Excel|ไฟล์ Excel/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'ส่งออก Excel' })).toHaveCount(0);
  const button = page.getByRole('button', { name: 'ส่งออก CSV' });
  await expect(button).toBeEnabled();
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
  expect(download.suggestedFilename()).toMatch(/\.csv$/);
});

test('ผู้บริหารเปิดหน้ากรอกข้อมูลไม่ได้', async ({ page }) => {
  await login(page, 'nurse2');
  await page.goto('/?page=entry');

  await expect(page.getByText('ไม่มีสิทธิ์เข้าถึงการกรอกข้อมูล')).toBeVisible();
  await expect(page.getByRole('button', { name: /กรอกข้อมูล/ })).toHaveCount(0);
});

test('หน้านี้คุณภาพแสดงความครบถ้วนรายหน่วย–เดือน', async ({ page }) => {
  await login(page, 'nurse3');
  await page.goto('/?page=quality');

  await expect(page.getByRole('heading', { name: 'ความครบถ้วนรายหน่วย–เดือน' })).toBeVisible();
  const table = page.locator('.completeness-table');
  await expect(table).toBeVisible();
  await expect(table.locator('tbody tr')).toHaveCount(14);
  await expect(table.getByText('W.5', { exact: true })).toBeVisible();
});

test('รหัสผ่านผิดเข้าสู่ระบบไม่ได้ และส่งหัวข้อสิทธิ์เองไม่ผ่าน', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('ชื่อผู้ใช้').fill('nurse3');
  await page.getByLabel('รหัสผ่าน').fill(`${passwordFor('nurse3')}-wrong`);
  await page.getByRole('button', { name: 'เข้าสู่ระบบ' }).click();
  await expect(page.getByText('เข้าสู่ระบบไม่สำเร็จ')).toBeVisible();
  await expect(page.locator('.app-shell')).toHaveCount(0);

  const forged = await page.request.get('/api/units', { headers: { 'x-pilot-user': 'nurse3' } });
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
  await login(page, 'nurse3');
  await page.goto('/?page=explorer&metric=ward_bed_days&group=unit');
  await expect(page.getByRole('heading', { name: 'ผลลัพธ์' })).toBeVisible();

  const table = page.locator('table.data').first();
  await expect(table.getByRole('columnheader', { name: 'แนวโน้มรายเดือน' })).toBeVisible();
  const sparklines = table.locator('.sparkline');
  await expect(sparklines).toHaveCount(5);
  await expect(sparklines.first()).toHaveAttribute('aria-label', /แนวโน้มรายเดือน/);
});

test('แดชบอร์ดมุมมองเจาะลึกแสดงการเปรียบเทียบและองค์ประกอบวันนอน', async ({ page }) => {
  await login(page, 'nurse3');
  await page.goto('/?page=dashboard&view=deep&from=2026-01&to=2026-10');
  await page.waitForLoadState('networkidle');

  const dumbbell = page.locator('.dumbbell');
  await expect(dumbbell).toBeVisible();
  await expect(dumbbell.locator('[role="button"]')).toHaveCount(20);

  const bedPanel = page.locator('section.panel').filter({ hasText: 'องค์ประกอบวันนอนรายเดือน' });
  await expect(bedPanel.locator('.stacked')).toBeVisible();
  await expect(bedPanel.locator('.stacked [role="button"]').first()).toBeVisible();

  await page.goto('/?page=dashboard&view=risk');
  await expect(page.locator('.panel-title').getByText('คุณภาพ ความปลอดภัย และความพึงพอใจ')).toBeVisible();
});

test('แผงแดชบอร์ดสลับมุมมองกราฟและตารางได้', async ({ page }) => {
  await login(page, 'nurse3');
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

  const bedPanel = page.locator('section.panel').filter({ hasText: 'องค์ประกอบวันนอนรายเดือน' });
  await expect(bedPanel.locator('.stacked')).toBeVisible();
  await bedPanel.getByRole('button', { name: 'ตาราง', exact: true }).click();
  await expect(bedPanel.locator('.stacked')).toHaveCount(0);
  await expect(bedPanel.locator('.alt-table tbody tr')).toHaveCount(10);
});

test('แถบเครื่องมือแดชบอร์ดรวมปุ่มส่งออกในเมนู และเลือกช่วงเวลาได้', async ({ page }) => {
  await login(page, 'nurse3');
  await page.goto('/?page=dashboard');
  await page.waitForLoadState('networkidle');

  await expect(page.getByRole('button', { name: 'พิมพ์ / บันทึก PDF' })).toHaveCount(0);
  const rangeButton = page.locator('.range-btn');
  await rangeButton.click();
  const panel = page.locator('#dash-range-panel');
  await panel.locator('select').nth(0).selectOption('2026-01');
  await panel.locator('select').nth(1).selectOption('2026-03');
  await panel.getByRole('button', { name: 'ใช้ช่วงเวลา' }).click();
  await expect(rangeButton).toContainText('มี.ค.');
  await expect(panel).toHaveCount(0);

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
    await page.waitForLoadState('domcontentloaded');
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

test('Drawer มือถือที่ 390px กักโฟกัส ปิดด้วย Escape และคืนโฟกัสปุ่มเมนู', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, 'nurse3');
  await page.goto('/?page=dashboard');
  await page.waitForLoadState('domcontentloaded');

  const menuButton = page.getByRole('button', { name: 'เปิดเมนู' });
  const drawer = page.getByRole('dialog', { name: 'เมนู' });
  const closeButton = drawer.getByRole('button', { name: 'ปิดเมนู' });

  await expect(menuButton).toBeVisible();
  await expect(menuButton).toHaveAttribute('aria-expanded', 'false');

  await menuButton.click();
  await expect(drawer).toBeVisible();
  await expect(menuButton).toHaveAttribute('aria-expanded', 'true');
  await expect(closeButton).toBeFocused();

  const focusableCount = await drawer.evaluate(
    (el) =>
      Array.from(
        el.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'),
      ).filter((node) => node.offsetParent !== null).length,
  );
  expect(focusableCount).toBeGreaterThan(2);

  // Tab วนครบรอบ: ต้องอยู่ใน Drawer ทุกครั้ง และกลับมาที่ปุ่มปิด
  for (let i = 0; i < focusableCount; i += 1) {
    await page.keyboard.press('Tab');
    await expect.poll(() => drawer.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  }
  await expect(closeButton).toBeFocused();

  // Shift+Tab จากปุ่มแรกต้องวนไปปุ่มสุดท้ายใน Drawer ไม่หลุดออกนอก
  await page.keyboard.press('Shift+Tab');
  await expect.poll(() => drawer.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await expect(closeButton).not.toBeFocused();

  // Escape ปิด Drawer และคืนโฟกัสให้ปุ่มเมนู
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(menuButton).toHaveAttribute('aria-expanded', 'false');
  await expect(menuButton).toBeFocused();
});

test('หน้าหลักไม่มี accessibility violation ระดับ serious', async ({ page }) => {
  await login(page, 'nurse3');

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
    await page.waitForLoadState('domcontentloaded');
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(serious.map((v) => v.id), url).toEqual([]);
  }

  await page.goto('/?page=report');
  await expect(page.getByRole('heading', { name: 'รายงานสรุปฝ่ายการพยาบาล' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'พิมพ์ / บันทึก PDF' })).toBeVisible();
});

test('คลิกส่วนกราฟในแดชบอร์ดเปิดตารางอ้างอิงพร้อมไฮไลต์เซลล์', async ({ page }) => {
  await login(page, 'nurse3');
  await page.goto('/?page=dashboard&view=deep&from=2026-01&to=2026-10');
  await page.waitForLoadState('networkidle');

  const bedPanel = page.locator('section.panel').filter({ hasText: 'องค์ประกอบวันนอนรายเดือน' });
  await bedPanel.locator('.stacked [role="button"][aria-label*="ICU"]').first().click();
  await expect(page.locator('.data-subtitle')).toContainText('ICU');
  await expect(page.locator('.ref-cell-selected button[aria-pressed="true"]')).toBeVisible();
  await page.locator('.modal-head .icon-btn').click();

  const admissionPanel = page.locator('section.panel').filter({ hasText: 'เปรียบเทียบรับใหม่กับจำหน่ายรายหอผู้ป่วย' });
  await admissionPanel.locator('.grouped [role="button"][aria-label*="W.6"][aria-label*="จำหน่าย"]').first().click();
  await expect(page.locator('.modal')).toBeVisible();
  await expect(page.locator('.data-subtitle')).toContainText('จำหน่าย');
  await expect(page.locator('.ref-cell-selected button[aria-pressed="true"]')).toBeVisible();
  await expect(page.locator('.ref-cell-detail')).toContainText('ชีตต้นทาง');
  await page.locator('.modal-head .icon-btn').click();

  await bedPanel.locator('.stacked [role="button"][aria-label*="W.5"]').first().click();
  await expect(page.locator('.data-subtitle')).toContainText('W.5');
  await expect(page.locator('.ref-cell-selected button[aria-pressed="true"]')).toBeVisible();
  await page.locator('.modal-head .icon-btn').click();

  const ipdPanel = page.locator('section.panel').filter({ hasText: 'ผู้ป่วยในและการใช้เตียง' });
  await ipdPanel.locator('.donut-slice').first().click();
  await expect(page.locator('.modal')).toBeVisible();
  await expect(page.locator('.ref-cell-selected button[aria-pressed="true"]')).toBeVisible();
  await page.locator('.modal-head .icon-btn').click();

  await page.goto('/?page=dashboard&view=ops&from=2026-01&to=2026-10');
  await page.waitForLoadState('networkidle');
  const opdPanel = page.locator('section.panel').filter({ hasText: 'ผู้ป่วยนอกและอัตราสำคัญ' });
  await opdPanel.locator('.bar-row').filter({ hasText: 'อายุรกรรมทางเดินอาหาร' }).click();
  await expect(page.locator('.ref-cell-selected button[aria-pressed="true"]')).toBeVisible();
  await page.locator('.modal-head .icon-btn').click();
  await expect(opdPanel.locator('.bar-row.selected')).toHaveCount(1);

  // มุมมองภาพรวม (ค่าเริ่มต้น) แสดงการ์ด KPI
  await page.goto('/?page=dashboard&from=2026-01&to=2026-10');
  await page.waitForLoadState('networkidle');
  await page.locator('.tile').filter({ hasText: 'รับใหม่ในหอผู้ป่วย' }).click();
  const switcher = page.locator('.data-unit-switcher');
  await expect(switcher.getByRole('button')).toHaveCount(3);
  await switcher.getByRole('button', { name: 'W.6', exact: true }).click();
  await expect(switcher.getByRole('button', { name: 'W.6', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.data-subtitle')).toContainText('W.6');
});

test('คลิกองค์ประกอบกราฟใน Builder เปิดตารางอ้างอิงพร้อมไฮไลต์เซลล์', async ({ page }) => {
  await login(page, 'nurse3');
  await page.goto('/?page=builder');
  await page.waitForLoadState('networkidle');

  const addWidget = async (kindValue: string, y: number, metricId?: string) => {
    await page.locator('label.field').filter({ hasText: 'ประเภทองค์ประกอบ' }).locator('select').selectOption(kindValue);
    if (kindValue === 'multiline' && metricId) {
      await page.locator('label.field').filter({ hasText: 'ตัวชี้วัด (เลือกหลายรายการ)' }).locator('select').selectOption([metricId]);
    } else if (metricId) {
      await page.locator('label.field').filter({ hasText: 'ตัวชี้วัด' }).locator('select').selectOption(metricId);
    }
    await page.getByLabel('Y (%)').fill(String(y));
    await page.getByRole('button', { name: 'เพิ่มลงแดชบอร์ด' }).click();
  };

  await addWidget('stacked', 42);
  const stackedWidget = page.locator('.builder-widget').filter({ has: page.locator('.stacked') }).last();
  await stackedWidget.locator('.stacked [role="button"][aria-label*="ICU"]').first().click();
  await expect(page.locator('.data-subtitle')).toContainText('ICU');
  await expect(page.locator('.ref-cell-selected button[aria-pressed="true"]')).toBeVisible();
  await page.locator('.modal-head .icon-btn').click();

  await addWidget('grouped', 58);
  const groupedWidget = page.locator('.builder-widget').filter({ has: page.locator('.grouped') }).last();
  await groupedWidget.locator('.grouped [role="button"][aria-label*="พ.ศ. 2568"]').first().click();
  await expect(page).toHaveURL(/tperiod=2025-/);
  await expect(page.locator('.modal')).toBeVisible();
  await page.locator('.modal-head .icon-btn').click();

  await addWidget('multiline', 74, 'new_admit');
  const multiWidget = page.locator('.builder-widget').filter({ has: page.locator('.trend') }).last();
  await multiWidget.locator('.trend [role="button"]').last().dispatchEvent('click');
  await expect(page.locator('.modal')).toBeVisible();
  await page.locator('.modal-head .icon-btn').click();

  await addWidget('donut', 88, 'new_admit');
  const donutWidget = page.locator('.builder-widget').filter({ has: page.locator('.donut-slice') }).last();
  await donutWidget.locator('.donut-slice').first().dispatchEvent('click');
  await expect(page.locator('.modal')).toBeVisible();
  await expect(donutWidget.locator('.donut-row.selected')).toHaveCount(1);
});

test('Builder ใช้คีย์ลัดคัดลอก วาง ตัด ทำสำเนา และย้อนกลับได้', async ({ page }) => {
  await login(page);
  await page.goto('/?page=builder');
  await page.waitForLoadState('networkidle');

  const widgets = page.locator('.paper.is-active .builder-widget');
  const selected = page.locator('.paper.is-active .builder-widget.selected');
  const initial = await widgets.count();

  const selectFirst = async () => {
    await widgets.last().locator('.widget-head .widget-title').click();
    await expect(selected).toHaveCount(1);
  };

  await selectFirst();
  await page.keyboard.press('ControlOrMeta+C');
  await page.keyboard.press('ControlOrMeta+V');
  await expect(widgets).toHaveCount(initial + 1);
  await expect(selected).toHaveCount(1);

  await page.keyboard.press('ControlOrMeta+D');
  await expect(widgets).toHaveCount(initial + 2);
  await expect(selected).toHaveCount(1);

  await page.keyboard.press('ControlOrMeta+X');
  await expect(widgets).toHaveCount(initial + 1);
  await expect(selected).toHaveCount(0);

  await page.keyboard.press('ControlOrMeta+V');
  await expect(widgets).toHaveCount(initial + 2);
  await expect(selected).toHaveCount(1);

  await page.keyboard.press('ControlOrMeta+Z');
  await expect(widgets).toHaveCount(initial + 1);
  await page.keyboard.press('ControlOrMeta+Shift+Z');
  await expect(widgets).toHaveCount(initial + 2);

  await selectFirst();
  await page.keyboard.press('ControlOrMeta+C');
  await page.getByRole('button', { name: '+ เพิ่มหน้า' }).click();
  await expect(widgets).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+V');
  await expect(widgets).toHaveCount(1);
  await expect(selected).toHaveCount(1);

  await page.keyboard.press('Escape');
  await expect(selected).toHaveCount(0);
});

test('Builder ยกเลิกการเลือกด้วยการคลิกพื้นที่ว่าง Escape และไม่แย่งคีย์ในช่องกรอก', async ({ page }) => {
  await login(page);
  await page.goto('/?page=builder');
  await page.waitForLoadState('networkidle');

  const widgets = page.locator('.paper.is-active .builder-widget');
  const selected = page.locator('.paper.is-active .builder-widget.selected');
  const initial = await widgets.count();

  const titleInput = page
    .locator('.builder-side label.field')
    .filter({ hasText: 'ชื่อที่แสดง (ไม่บังคับ)' })
    .locator('input');
  await titleInput.click();
  await page.keyboard.press('ControlOrMeta+C');
  await expect(widgets).toHaveCount(initial);
  await expect(page.locator('.toast')).toHaveCount(0);

  await widgets.first().locator('.widget-head .widget-title').click();
  await expect(selected).toHaveCount(1);
  const canvas = page.locator('.paper.is-active .paper-canvas');
  const box = await canvas.boundingBox();
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height - 4);
  await expect(selected).toHaveCount(0);

  await widgets.first().locator('.widget-head .widget-title').click();
  await expect(selected).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(selected).toHaveCount(0);

  await widgets.first().locator('.widget-head .widget-title').click();
  await expect(selected).toHaveCount(1);
  await widgets.first().getByRole('button', { name: 'เปิดตารางข้อมูล' }).click();
  await expect(page.locator('.modal')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.modal')).toHaveCount(0);
  await expect(selected).toHaveCount(1);
});

test('บันทึกในหน้า Entry แล้วตารางข้อมูลแสดงค่าใหม่ทันที (ล้างแคชหลังบันทึก)', async ({ page }) => {
  await login(page, 'nurse3');
  // วอร์มแคชตารางข้อมูลก่อน
  await page.goto('/?page=records&year=2026&unit=W5');
  await expect(page.getByRole('heading', { name: 'ตารางข้อมูล' })).toBeVisible();
  const matrix = page.locator('table.matrix-table');
  await expect(matrix).toBeVisible();
  await expect(matrix.getByRole('button', { name: '137', exact: true })).toHaveCount(0);

  // ไปหน้า Entry ผ่านเมนู (ไม่ reload หน้า แคชเดิมจึงยังอยู่)
  await page.getByRole('button', { name: 'บันทึกข้อมูลรายเดือน', exact: true }).click();
  await expect(page.getByLabel('เดือน')).toBeVisible();
  await page.getByLabel('ปีข้อมูล').selectOption('2026');
  await page.getByLabel('เดือน').selectOption('11');
  const input = page.getByLabel('รับใหม่', { exact: true });
  await expect(input).toBeVisible();
  await input.fill('137');
  await page.getByRole('button', { name: /บันทึกและเผยแพร่|ยืนยันและบันทึก/ }).click();
  await expect(page.getByText(/เผยแพร่แล้ว/)).toBeVisible();

  // กลับหน้าตารางข้อมูลผ่านเมนู ต้องเห็นค่าใหม่ทันทีไม่ค้างค่าเก่าใน TTL
  await page.getByRole('button', { name: 'ตารางข้อมูล', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'ตารางข้อมูล' })).toBeVisible();
  await expect(
    page.locator('table.matrix-table').getByRole('button', { name: '137', exact: true }),
  ).toBeVisible();
});

test('ล็อกงวดในหน้า Entry แล้วหน้า Entry ที่เปิดใหม่เห็นสถานะล็อกทันที (ล้างแคชหลังล็อก)', async ({ page }) => {
  await login(page, 'nurse3');
  await page.goto('/?page=entry&period=2026-10&unit=W5');
  await page.waitForLoadState('networkidle');
  await expect(page.getByLabel('เดือน')).toBeVisible();

  await page.getByRole('tab', { name: 'ภาพรวมการกรอก' }).click();
  await page.getByRole('button', { name: 'ล็อกงวด' }).click();
  await expect(page.getByText('ล็อกงวดแล้ว')).toBeVisible();

  // ออกจากหน้าแล้วกลับผ่านเมนูภายใน 60 วินาที (TTL ของ /api/periods)
  await page.getByRole('button', { name: 'แดชบอร์ดภาพรวม', exact: true }).click();
  await expect(page.locator('.main .page')).toBeVisible();
  await page.getByRole('button', { name: 'บันทึกข้อมูลรายเดือน', exact: true }).click();
  await expect(page.getByLabel('เดือน')).toBeVisible();
  await expect(page.getByLabel('เดือน').locator('option[value="10"]')).toContainText('ล็อก');
  await expect(page.getByText('งวดนี้ถูกล็อก')).toBeVisible();
});

test('Records ใช้ตัวกรอง metric และ status จาก URL กับตาราง', async ({ page }) => {
  await login(page, 'nurse1');
  const requestPromise = page.waitForRequest(
    (req) => req.method() === 'GET' && req.url().includes('/api/records?'),
  );
  await page.goto('/?page=records&view=list&unit=W5&year=2026&metric=new_admit&status=ok');
  const req = await requestPromise;
  expect(req.url()).toContain('metric=new_admit');
  expect(req.url()).toContain('status=ok');

  const rows = page.locator('.excel-live-table tbody tr');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('รับใหม่');
});

test('Records คอลัมน์รวมแสดงจำนวนเดือนที่ครอบคลุม', async ({ page }) => {
  await login(page, 'nurse1');
  await page.goto('/?page=records&view=list&unit=W5&year=2026&metric=new_admit');
  const row = page.locator('.excel-live-table tbody tr').filter({ hasText: 'รับใหม่' });
  await expect(row).toHaveCount(1);
  await expect(row.locator('.matrix-total')).toContainText('/12 เดือน');
});

test('Records มุมมองรายการข้อมูลรวมตัวชี้วัดที่เพิ่มผ่านเว็บ', async ({ page }) => {
  await login(page, 'nurse3');
  const saved = await page.request.put('/api/entries', {
    data: {
      period: '2026-10',
      unit: 'W5',
      confirmWarnings: true,
      reason: 'เพิ่มตัวชี้วัดผ่านเว็บ',
      values: [{ metric: 'opd1_surgery', value: 7, flag: 'ok' }],
    },
  });
  expect(saved.status()).toBe(200);

  await page.goto('/?page=records&view=list&unit=W5&year=2026');
  const row = page.locator('.excel-live-table tbody tr').filter({ hasText: 'ศัลยกรรม (OPD 1)' });
  await expect(row).toBeVisible();
  await expect(row).toContainText('7');
});

test('Records modal รายละเอียดแสดงประวัติการแก้ไข', async ({ page }) => {
  await login(page, 'nurse1');
  const beforeRes = await page.request.get('/api/entries?period=2026-11&unit=W5');
  expect(beforeRes.status()).toBe(200);
  const before = (await beforeRes.json()) as { values: { metric: string; value: number | null; version: number }[] };
  const target = before.values.find((v) => v.metric === 'new_admit');
  const saved = await page.request.put('/api/entries', {
    data: {
      period: '2026-11',
      unit: 'W5',
      confirmWarnings: true,
      reason: 'ทดสอบบันทึกประวัติ',
      values: [
        {
          metric: 'new_admit',
          value: (target?.value ?? 10) + 1,
          flag: 'ok',
          ...(target ? { version: target.version } : {}),
        },
      ],
    },
  });
  expect(saved.status()).toBe(200);

  await page.goto('/?page=records&view=matrix&unit=W5&year=2026&metric=new_admit');
  const row = page.locator('.matrix-table tbody tr').filter({ hasText: 'รับใหม่' });
  await row.locator('td.matrix-cell button').nth(10).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('ทดสอบบันทึกประวัติ');
});

test('Records ออฟไลน์ใช้ไฟล์สำรอง แจ้งข้อมูลเว็บ และส่งออก CSV ได้', async ({ page }) => {
  await login(page, 'nurse1');
  await page.route(/\/api\/records(\?|$)/, (route) => route.abort());
  let historyRequests = 0;
  await page.route(/\/api\/entries\/history/, (route) => {
    historyRequests += 1;
    return route.abort();
  });

  await page.goto('/?page=records&view=matrix&unit=W5&year=2026');
  await expect(page.getByText('แสดงข้อมูลจากไฟล์สำรองในเครื่อง')).toBeVisible();

  await page.getByLabel('แหล่งข้อมูล').selectOption('web');
  await expect(page.getByText('ออฟไลน์: ไม่มีข้อมูลที่กรอกในเว็บ', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'ส่งออก CSV' }).click();
  await expect(page.getByText('ออฟไลน์: ไม่มีข้อมูลที่กรอกในเว็บให้ส่งออก', { exact: true })).toBeVisible();

  await page.getByLabel('แหล่งข้อมูล').selectOption('all');
  await expect(page.getByText('แสดงข้อมูลจากไฟล์สำรองในเครื่อง')).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'ส่งออก CSV' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.csv$/);

  const row = page.locator('.matrix-table tbody tr').filter({ hasText: 'รับใหม่' });
  await row.locator('td.matrix-cell button:not([disabled])').first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ จึงดูประวัติไม่ได้');
  expect(historyRequests).toBe(0);
});
