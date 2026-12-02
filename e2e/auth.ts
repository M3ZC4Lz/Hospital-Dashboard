import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';

export type PilotUser = 'pilot-nurse' | 'pilot-exec' | 'pilot-data';

const DEV_PASSWORDS: Record<PilotUser, string> = {
  'pilot-nurse': 'nurse-pilot-2569',
  'pilot-exec': 'exec-pilot-2569',
  'pilot-data': 'data-pilot-2569',
};

function envPassword(user: PilotUser): string | undefined {
  try {
    const parsed = JSON.parse(process.env.NURSING_PASSWORDS ?? '{}') as Record<string, unknown>;
    return typeof parsed[user] === 'string' ? parsed[user] : undefined;
  } catch {
    return undefined;
  }
}

export function passwordFor(user: PilotUser): string {
  return envPassword(user) ?? DEV_PASSWORDS[user];
}

export async function login(page: Page, user: PilotUser = 'pilot-nurse'): Promise<void> {
  await page.goto('/');
  await page.getByLabel('ชื่อผู้ใช้').fill(user);
  await page.getByLabel('รหัสผ่าน').fill(passwordFor(user));
  await page.getByRole('button', { name: 'เข้าสู่ระบบ' }).click();
  await expect(page.locator('.app-shell')).toBeVisible();
}
