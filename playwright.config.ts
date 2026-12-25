import { defineConfig, devices } from '@playwright/test';

/**
 * E2E รันกับ API ทดสอบ (DB ในหน่วยความจำ) คนละพอร์ตกับ dev server ปกติ
 * เพื่อไม่ให้เขียนทับข้อมูลจริงใน server/data/nursing.sqlite
 */
const API_PORT = 8788;
const WEB_PORT = 5184;
const API_URL = `http://127.0.0.1:${API_PORT}`;
const WEB_URL = `http://127.0.0.1:${WEB_PORT}`;

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: WEB_URL,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], channel: process.env.PLAYWRIGHT_BROWSER_CHANNEL } }],
  webServer: [
    {
      command: 'node apps/backend/src/index.mjs',
      url: `${API_URL}/api/health`,
      env: { PORT: String(API_PORT), DB_PATH: ':memory:', LOGIN_RATE_LIMIT: '100', NURSING_SKIP_ENV: '1' },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      // --bypass-lock: ให้รัน E2E ได้แม้มี Vite dev server ของผู้ใช้เปิดอยู่ที่พอร์ต 5173
      command: `node node_modules/vite/bin/vite.js --port ${WEB_PORT} --host 127.0.0.1 --bypass-lock`,
      url: WEB_URL,
      env: { VITE_API_TARGET: API_URL },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
