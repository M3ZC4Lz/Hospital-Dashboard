import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': 'http://localhost:8787' },
  },
  // server/*.test.mjs ใช้ node:test ไม่ใช่ vitest จึงไม่ควรถูก vitest เก็บไปรัน
  test: {
    exclude: ['**/node_modules/**', '**/dist/**', 'server/**'],
  },
});
