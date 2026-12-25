// รันโหมดพัฒนาด้วยคำสั่งเดียว: API (ค่าเริ่มต้นพอร์ต 8787) + Vite (ค่าเริ่มต้นพอร์ต 5173)
// อ่านค่า DATABASE_URL และค่าอื่น ๆ จากไฟล์ .env ให้อัตโนมัติ (ถ้ามี)
// ถ้ามี API ที่ตอบ /api/health อยู่แล้วที่พอร์ตเดียวกัน จะใช้ตัวเดิมและเปิดแค่ Vite
// ถ้า API ที่สตาร์ตเองตายหรือไม่ตอบ /api/health จะเริ่มใหม่ให้อัตโนมัติ
import { spawn, execSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

function processInfo(pid) {
  try {
    const out = execSync(
      `powershell.exe -NoProfile -Command "$p=Get-CimInstance Win32_Process -Filter 'ProcessId = ${pid}'; if ($p) { $p.Name + '|' + $p.CommandLine }"`,
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    ).trim();
    const splitAt = out.indexOf('|');
    const name = (splitAt >= 0 ? out.slice(0, splitAt) : out).toLowerCase();
    const cmd = (splitAt >= 0 ? out.slice(splitAt + 1) : '').toLowerCase();
    return { name, cmd };
  } catch {
    return { name: '', cmd: '' };
  }
}

function isOwnDevProcess(pid) {
  const { name, cmd } = processInfo(pid);
  if (name !== 'node.exe') return false;
  const normalized = cmd.replace(/\\/g, '/');
  return (
    normalized.includes('hospital-dashboard') ||
    normalized.includes('apps/backend/src/index.mjs') ||
    normalized.includes('vite.js') ||
    normalized.includes('dev.mjs')
  );
}

function killPort(port) {
  if (process.platform !== 'win32') return;
  try {
    const out = execSync('netstat -ano', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const pids = new Set();
    for (const line of out.split(/\r?\n/)) {
      if (!/LISTENING/.test(line)) continue;
      if (!new RegExp(`:${port}\\s`).test(line)) continue;
      const parts = line.trim().split(/\s+/);
      const pid = parts[parts.length - 1];
      if (/^\d+$/.test(pid) && pid !== String(process.pid)) pids.add(pid);
    }
    for (const pid of pids) {
      if (!isOwnDevProcess(pid)) continue; // ข้าม process ของแอปอื่น
      try {
        execSync(`taskkill /PID ${pid} /F`, { stdio: 'ignore' });
      } catch {
        /* ไม่สามารถหยุดได้ ก็ข้าม */
      }
    }
  } catch {
    /* ไม่พบ netstat หรือคำสั่งล้มเหลว */
  }
}

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
if (process.env.NURSING_SKIP_ENV !== '1' && process.env.NODE_ENV !== 'test' && typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile(join(ROOT, '.env'));
  } catch {
    /* ไม่มีไฟล์ .env ก็ใช้ค่าเริ่มต้นได้ */
  }
}

const API_ENTRY = join(ROOT, 'apps', 'backend', 'src', 'index.mjs');
const VITE_BIN = join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
// บางสภาพแวดล้อมตั้ง PORT=0 ไว้เป็นค่าเริ่มต้น — ใช้ 8787 เมื่อค่าไม่ใช่พอร์ตที่ระบุได้
const envPort = Number(process.env.PORT);
const PORT = Number.isInteger(envPort) && envPort > 0 ? envPort : 8787;
const envVitePort = Number(process.env.VITE_PORT);
const VITE_PORT = Number.isInteger(envVitePort) && envVitePort > 0 ? envVitePort : 5173;
const HEALTH_URL = `http://127.0.0.1:${PORT}/api/health`;
const HEALTH_TIMEOUT_MS = 2_000;
const START_WAIT_MS = 15_000;

let apiChild = null;
let viteChild = null;
let apiOwned = false;
let stopping = false;

function log(message) {
  console.log(`[dev] ${message}`);
}

async function readHealth() {
  try {
    const res = await fetch(HEALTH_URL, { signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function apiHealthy() {
  return (await readHealth()) !== null;
}

function startApi() {
  apiChild = spawn(process.execPath, [API_ENTRY], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT) },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  apiChild.on('exit', (code) => {
    apiChild = null;
    if (stopping) return;
    stopping = true;
    stopChild(viteChild);
    setTimeout(() => process.exit(code ?? 0), 600).unref();
  });
  apiChild.on('error', (err) => {
    log(`เริ่ม API ไม่สำเร็จ: ${err.message}`);
    shutdown(1);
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
  stopChild(viteChild);
  stopChild(apiChild);
  // เผื่อมี handle ค้างจาก child process ให้ออกตามรหัสที่กำหนด
  setTimeout(() => process.exit(code), 600).unref();
}

function stopChild(child) {
  if (!child || child.exitCode !== null) return;
  child.kill('SIGTERM');
  setTimeout(() => {
    if (child.exitCode === null) child.kill('SIGKILL');
  }, 3_000).unref();
}

async function main() {
  // หยุด process เก่าที่ค้างบนพอร์ต dev เพื่อไม่ให้ใช้โค้ด/ข้อมูลเก่า
  killPort(PORT);
  killPort(VITE_PORT);
  await new Promise((r) => setTimeout(r, 500));
  if (await apiHealthy()) {
    log(`ใช้ API ที่ทำงานอยู่แล้วที่พอร์ต ${PORT}`);
  } else {
    apiOwned = true;
    startApi();
    const ready = await waitForApiReady(apiChild);
    if (!ready) {
      log(`เริ่ม API ไม่สำเร็จ — ตรวจว่าพอร์ต ${PORT} ว่างและฐานข้อมูลพร้อม`);
      process.exit(1);
    }
  }

  const health = await readHealth();
  if (health) {
    const dbLabel = health.driver === 'postgres' ? 'PostgreSQL' : health.driver === 'sqlite' ? 'SQLite' : 'ฐานข้อมูล';
    const parts = [dbLabel];
    if (health.version) parts.push(`รุ่น ${health.version}`);
    if (health.cells !== undefined) parts.push(`${Number(health.cells).toLocaleString('th-TH')} เซลล์`);
    log(parts.join(' · '));
  }

  const args = [VITE_BIN, ...process.argv.slice(2)];
  const pushIfMissing = (flag, value) => {
    if (!args.includes(flag)) args.push(flag, value);
  };
  // ผูกกับ 127.0.0.1 ให้ URL ใน README ใช้งานได้ตรง และเลี่ยงปัญหา localhost ชี้ไป ::1 บน Windows
  pushIfMissing('--host', '127.0.0.1');
  pushIfMissing('--port', String(VITE_PORT));
  if (!args.includes('--strictPort')) args.push('--strictPort');
  if (!args.includes('--bypass-lock')) args.push('--bypass-lock');
  // ซ่อนข้อความรบกวนจาก Vite ให้เหลือเฉพาะคำเตือน/ข้อผิดพลาด
  if (!args.includes('--logLevel')) args.push('--logLevel', 'warn');
  viteChild = spawn(process.execPath, args, {
    cwd: ROOT,
    env: {
      ...process.env,
      VITE_API_TARGET: process.env.VITE_API_TARGET ?? `http://127.0.0.1:${PORT}`,
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  viteChild.stdout?.setEncoding('utf8');
  viteChild.stdout?.on('data', (chunk) => {
    if (process.env.DEV_VERBOSE === '1') process.stdout.write(chunk);
  });
  viteChild.on('error', (err) => {
    log(`เริ่ม Vite ไม่สำเร็จ: ${err.message}`);
    shutdown(1);
  });
  viteChild.on('exit', (code) => {
    if (stopping) return;
    stopping = true;
    if (apiOwned) stopChild(apiChild);
    setTimeout(() => process.exit(code ?? 0), 800).unref();
  });

  log(`API: http://127.0.0.1:${PORT}`);
  log(`เว็บ: http://127.0.0.1:${VITE_PORT}`);
  log('กด Ctrl+C เพื่อหยุด');
}

process.on('SIGINT', () => {
  shutdown(0);
});
process.on('SIGTERM', () => {
  shutdown(0);
});
process.on('SIGHUP', () => {
  shutdown(0);
});

main().catch((err) => {
  log(`เกิดข้อผิดพลาด: ${err.message}`);
  shutdown(1);
});
