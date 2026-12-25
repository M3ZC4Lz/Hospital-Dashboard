import { cpSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const userGuideDir = fileURLToPath(new URL('./docs/user-guide', import.meta.url));

const GUIDE_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.css': 'text/css; charset=utf-8',
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

// เสิร์ฟคู่มือจาก docs/user-guide ที่ /user-guide/ ทั้งในโหมด dev และ build
function userGuidePlugin() {
  return {
    name: 'serve-user-guide',
    configureServer(server: { middlewares: { use: (path: string, fn: (req: { url?: string }, res: { setHeader: (k: string, v: string) => void; end: (b: Buffer) => void }, next: () => void) => void) => void } }) {
      server.middlewares.use('/user-guide', (req, res, next) => {
        const raw = (req.url ?? '/').split('?')[0];
        let rel: string;
        try {
          rel = decodeURIComponent(raw).replace(/^\/+/, '');
        } catch {
          next();
          return;
        }
        const file = resolve(join(userGuideDir, rel || 'index.html'));
        if ((file !== userGuideDir && !file.startsWith(userGuideDir + sep)) || !existsSync(file)) {
          next();
          return;
        }
        res.setHeader('Content-Type', GUIDE_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream');
        res.end(readFileSync(file));
      });
    },
    closeBundle() {
      // คัดลอกเฉพาะไฟล์ที่คู่มือ HTML ใช้: index.html และ images/
      const out = resolve(fileURLToPath(new URL('./dist', import.meta.url)), 'user-guide');
      mkdirSync(out, { recursive: true });
      cpSync(join(userGuideDir, 'index.html'), join(out, 'index.html'));
      cpSync(join(userGuideDir, 'images'), join(out, 'images'), { recursive: true });
      if (existsSync(join(userGuideDir, 'manual.pdf'))) {
        cpSync(join(userGuideDir, 'manual.pdf'), join(out, 'manual.pdf'));
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), userGuidePlugin()],
  build: { target: 'es2022' },
  server: {
    port: 5173,
    // ปลายทาง API เปลี่ยนได้ด้วย env เพื่อให้ E2E ชี้ไปเซิร์ฟเวอร์ทดสอบแยกพอร์ต
    // ใช้ 127.0.0.1 ไม่ใช่ localhost: บน Windows localhost อาจถูกแปลงเป็น ::1
    // แต่เซิร์ฟเวอร์ API ผูกกับ IPv4 ทำให้ proxy ต่อไม่ติดแล้วตอบ index.html กลับไป
    proxy: { '/api': process.env.VITE_API_TARGET ?? 'http://127.0.0.1:8787' },
  },
  // apps/backend/src/*.test.mjs ใช้ node:test ไม่ใช่ vitest จึงไม่ควรถูก vitest เก็บไปรัน
  test: {
    // server = node:test, e2e = Playwright จึงไม่ควรถูก vitest เก็บไปรัน
    exclude: ['**/node_modules/**', '**/dist/**', 'apps/backend/**', 'e2e/**'],
  },
});
