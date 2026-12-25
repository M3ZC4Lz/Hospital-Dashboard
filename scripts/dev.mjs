// รันโหมดพัฒนาด้วยคำสั่งเดียว: API (ค่าเริ่มต้นพอร์ต 8787) + Vite (ค่าเริ่มต้นพอร์ต 5173)
// ถ้ามี API ที่ตอบ /api/health อยู่แล้วที่พอร์ตเดียวกัน จะใช้ตัวเดิมและเปิดแค่ Vite
// ถ้า API ที่สตาร์ตเองตายหรือไม่ตอบ /api/health จะเริ่มใหม่ให้อัตโนมัติ
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const API_ENTRY = join(ROOT, 'server', 'index.mjs');
const VITE_BIN = join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
// บางสภาพแวดล้อมตั้ง PORT=0 ไว้เป็นค่าเริ่มต้น — ใช้ 8787 เมื่อค่าไม่ใช่พอร์ตที่ระบุได้
const envPort = Number(process.env.PORT);
const PORT = Number.isInteger(envPort) && envPort > 0 ? envPort : 8787;
const HEALTH_URL = `http://127.0.0.1:${PORT}/api/health`;
const HEALTH_INTERVAL_MS = 5_000;
const HEALTH_TIMEOUT_MS = 2_000;
const MAX_HEALTH_FAILURES = 3;
const START_WAIT_MS = 15_000;

let apiChild = null;
let viteChild = null;
let apiOwned = false;
let stopping = false;
let restartTimer = null;
let healthTimer = null;
let healthFailures = 0;
let restartCount = 0;

function log(message) {
  console.log(`[dev ${new Date().toISOString()}] ${message}`);
}

async function apiHealthy() {
  try {
    const res = await fetch(HEALTH_URL, { signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) });
    return res.ok;
  } catch {
    return false;
  }
}

function stopTimers() {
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
  if (!apiChild || apiChild.exitCode !== null) return;
  if (await apiHealthy()) {
    healthFailures = 0;
    return;
  }
  if (!apiChild || apiChild.exitCode !== null) return;
  healthFailures += 1;
  log(`ตรวจ /api/health ไม่ผ่าน (${healthFailures}/${MAX_HEALTH_FAILURES})`);
  if (healthFailures >= MAX_HEALTH_FAILURES) {
    healthFailures = 0;
    log('API ไม่ตอบสนอง — ปิดโปรเซสเดิมแล้วเริ่มใหม่');
    apiChild.kill('SIGTERM');
    setTimeout(() => {
      if (apiChild && apiChild.exitCode === null) apiChild.kill('SIGKILL');
    }, 3_000).unref();
  }
}

function startApi() {
  stopTimers();
  healthFailures = 0;
  apiChild = spawn(process.execPath, [API_ENTRY], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT) },
    stdio: 'inherit',
  });
  apiChild.on('spawn', () => {
    healthTimer = setInterval(checkHealth, HEALTH_INTERVAL_MS);
  });
  apiChild.on('exit', (code, signal) => {
    stopTimers();
    apiChild = null;
    if (stopping) return;
    restartCount += 1;
    const delay = Math.min(500 * restartCount, 5_000);
    log(`API หยุด (code=${code}, signal=${signal}) — เริ่มใหม่ใน ${delay} ms (ครั้งที่ ${restartCount})`);
    restartTimer = setTimeout(startApi, delay);
  });
  apiChild.on('error', (err) => {
    log(`เริ่ม API ไม่สำเร็จ: ${err.message}`);
  });
}

async function waitForApiReady(child) {
  const deadline = Date.now() + START_WAIT_MS;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) return false;
    if (await apiHealthy()) return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  stopTimers();
  if (viteChild && viteChild.exitCode === null) viteChild.kill('SIGTERM');
  if (apiChild && apiChild.exitCode === null) apiChild.kill('SIGTERM');
  setTimeout(() => {
    if (viteChild && viteChild.exitCode === null) viteChild.kill('SIGKILL');
    if (apiChild && apiChild.exitCode === null) apiChild.kill('SIGKILL');
    process.exit(code);
  }, 3_000).unref();
  const done = () => {
    if (
      (!viteChild || viteChild.exitCode !== null) &&
      (!apiChild || apiChild.exitCode !== null)
    ) {
      process.exit(code);
    }
  };
  if (viteChild) viteChild.once('exit', done);
  if (apiChild) apiChild.once('exit', done);
  setTimeout(done, 500);
}

async function main() {
  if (await apiHealthy()) {
    log(`พบ API ที่ทำงานอยู่แล้วที่พอร์ต ${PORT} — ใช้ตัวเดิม`);
  } else {
    log(`เริ่ม API ที่พอร์ต ${PORT}`);
    apiOwned = true;
    startApi();
    const ready = await waitForApiReady(apiChild);
    if (!ready) {
      log(`เริ่ม API ไม่สำเร็จภายใน ${START_WAIT_MS / 1000} วินาที — ตรวจว่าพอร์ต ${PORT} ว่างหรือดูข้อความผิดพลาดด้านบน`);
      shutdown(1);
      return;
    }
    log(`API พร้อมที่ http://127.0.0.1:${PORT}`);
  }

  const args = [VITE_BIN, ...process.argv.slice(2)];
  if (process.env.VITE_PORT) args.push('--port', String(process.env.VITE_PORT));
  // ผูกกับ 127.0.0.1 ให้ URL ใน README ใช้งานได้ตรง และเลี่ยงปัญหา localhost ชี้ไป ::1 บน Windows
  if (!args.includes('--host')) args.push('--host', '127.0.0.1');
  log(`เริ่ม Vite (proxy /api -> http://127.0.0.1:${PORT})`);
  viteChild = spawn(process.execPath, args, {
    cwd: ROOT,
    env: {
      ...process.env,
      VITE_API_TARGET: process.env.VITE_API_TARGET ?? `http://127.0.0.1:${PORT}`,
    },
    stdio: 'inherit',
  });
  viteChild.on('error', (err) => {
    log(`เริ่ม Vite ไม่สำเร็จ: ${err.message}`);
    shutdown(1);
  });
  viteChild.on('exit', (code) => {
    if (stopping) return;
    log('Vite หยุด — ปิด API และออก');
    // ถ้า API ไม่ได้เป็นของสคริปต์นี้ (ใช้ตัวเดิม) ไม่ต้องไปปิด
    stopping = true;
    stopTimers();
    if (apiOwned && apiChild && apiChild.exitCode === null) apiChild.kill('SIGTERM');
    setTimeout(() => process.exit(code ?? 0), 800).unref();
  });
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
process.on('SIGHUP', () => shutdown(0));

main().catch((err) => {
  log(`เกิดข้อผิดพลาด: ${err.message}`);
  shutdown(1);
});
