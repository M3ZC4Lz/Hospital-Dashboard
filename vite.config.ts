import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // ปลายทาง API เปลี่ยนได้ด้วย env เพื่อให้ E2E ชี้ไปเซิร์ฟเวอร์ทดสอบแยกพอร์ต
    // ใช้ 127.0.0.1 ไม่ใช่ localhost: บน Windows localhost อาจถูกแปลงเป็น ::1
    // แต่เซิร์ฟเวอร์ API ผูกกับ IPv4 ทำให้ proxy ต่อไม่ติดแล้วตอบ index.html กลับไป
    proxy: { '/api': process.env.VITE_API_TARGET ?? 'http://127.0.0.1:8787' },
  },
  // server/*.test.mjs ใช้ node:test ไม่ใช่ vitest จึงไม่ควรถูก vitest เก็บไปรัน
  test: {
    // server = node:test, e2e = Playwright จึงไม่ควรถูก vitest เก็บไปรัน
    exclude: ['**/node_modules/**', '**/dist/**', 'server/**', 'e2e/**'],
  },
});
