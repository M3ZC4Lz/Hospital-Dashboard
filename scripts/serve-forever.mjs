// รัน API server ตลอดเวลา: ถ้าโปรเซสลูกตายหรือไม่ตอบ /api/health จะเริ่มใหม่ให้อัตโนมัติ
// ใช้: pnpm server:forever   (ส่ง env PORT, DB_PATH, NURSING_PASSWORDS ต่อให้เซิร์ฟเวอร์เหมือน pnpm server)
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ENTRY = join(ROOT, 'apps', 'backend', 'src', 'index.mjs');
const PORT = Number(process.env.PORT ?? 8787);
const HEALTH_URL = `http://127.0.0.1:${PORT}/api/health`;
const HEALTH_INTERVAL_MS = Number(process.env.HEALTH_INTERVAL_MS ?? 30_000);
const HEALTH_TIMEOUT_MS = 5_000;
const MAX_HEALTH_FAILURES = 3;

let child = null;
let stopping = false;
let restartTimer = null;
let healthTimer = null;
let healthFailures = 0;
let restartCount = 0;

function log(message) {
  console.log(`[serve-forever ${new Date().toISOString()}] ${message}`);
}

function clearTimers() {
  if (restartTimer) {
    clearTimeout(restartTimer);
    restartTimer = null;
  }
  if (healthTimer) {
    clearInterval(healthTimer);
    healthTimer = null;
  }
}

async function checkHealth() {
  if (!child || child.exitCode !== null) return;
  try {
    const res = await fetch(HEALTH_URL, { signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (healthFailures > 0) log('API กลับมาตอบสนองปกติ');
    healthFailures = 0;
  } catch {
    if (!child || child.exitCode !== null) return;
    healthFailures += 1;
    log(`ตรวจ /api/health ไม่ผ่าน (${healthFailures}/${MAX_HEALTH_FAILURES})`);
    if (healthFailures >= MAX_HEALTH_FAILURES) {
      log('API ไม่ตอบสนอง — ปิดโปรเซสเดิมแล้วเริ่มใหม่');
      healthFailures = 0;
      child.kill('SIGTERM');
      // ถ้าไม่ยอมปิดภายใน 5 วินาที ให้บังคับปิด
      setTimeout(() => {
        if (child && child.exitCode === null) child.kill('SIGKILL');
      }, 5_000).unref();
    }
  }
}

function start() {
  clearTimers();
  healthFailures = 0;
  child = spawn(process.execPath, [ENTRY], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT) },
    stdio: 'inherit',
  });
  child.on('spawn', () => {
    log(`เริ่ม API (pid ${child.pid}) ที่พอร์ต ${PORT}`);
    healthTimer = setInterval(checkHealth, HEALTH_INTERVAL_MS);
  });
  child.on('exit', (code, signal) => {
    clearTimers();
    child = null;
    if (stopping) return;
    restartCount += 1;
    const delay = Math.min(1000 * restartCount, 10_000);
    log(`API หยุด (code=${code}, signal=${signal}) — เริ่มใหม่ใน ${delay} ms (ครั้งที่ ${restartCount})`);
    restartTimer = setTimeout(start, delay);
  });
  child.on('error', (err) => {
    log(`เริ่ม API ไม่สำเร็จ: ${err.message}`);
  });
}

function stop(signal) {
  if (stopping) return;
  stopping = true;
  log(`ได้รับ ${signal} — ปิด API และออก`);
  clearTimers();
  if (child && child.exitCode === null) {
    child.kill('SIGTERM');
    setTimeout(() => {
      if (child && child.exitCode === null) child.kill('SIGKILL');
      process.exit(0);
    }, 3_000).unref();
    child.once('exit', () => process.exit(0));
  } else {
    process.exit(0);
  }
}

process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));
start();
