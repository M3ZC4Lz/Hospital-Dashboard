import { readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { gzipSync } from 'node:zlib';

const COMPRESS_MIN_BYTES = 1024;
const gzipCache = new Map();

function acceptsGzip(req) {
  const value = req?.headers?.['accept-encoding'];
  return typeof value === 'string' && /\bgzip\b/.test(value);
}
import { seed } from './db.mjs';
import { openDatabase, resolveDriver } from './database.mjs';
import { handle } from './app.mjs';
import { resolveStatic } from './static.mjs';

const ROOT_DIR = join(dirname(fileURLToPath(import.meta.url)), '../../..');
if (process.env.NURSING_SKIP_ENV !== '1' && process.env.NODE_ENV !== 'test' && typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile(join(ROOT_DIR, '.env'));
  } catch {
    /* ไม่มีไฟล์ .env ก็ใช้ค่าจาก environment ตามเดิม */
  }
}

const PORT = Number(process.env.PORT ?? 8787);
const DB_PATH = process.env.DB_PATH ?? 'server/data/nursing.sqlite';
const DIST_DIR = process.env.DIST_DIR ?? join(ROOT_DIR, 'dist');
// ในโหมดพัฒนาปิด log ต่อคำขอเป็นค่าเริ่มต้นเพื่อให้หน้าจอ CMD สะอาด (เปิดด้วย LOG_REQUESTS=1)
const LOG_REQUESTS =
  process.env.LOG_REQUESTS === '1' ||
  (process.env.LOG_REQUESTS !== '0' && process.env.NODE_ENV === 'production');

let driver;
let db;
let result;
try {
  driver = resolveDriver();
  db = await openDatabase({ driver, dbPath: DB_PATH });
  result = await seed(db);
} catch (err) {
  console.error(
    `เริ่มเซิร์ฟเวอร์ไม่ได้: ฐานข้อมูลไม่พร้อมใช้งาน (${driver ?? process.env.DB_DRIVER ?? 'sqlite'}) — ${err instanceof Error ? err.message : String(err)}`,
  );
  console.error('ตรวจการตั้งค่า DATABASE_URL / DB_DRIVER และสถานะฐานข้อมูล แล้วลองใหม่');
  process.exit(1);
}
console.log(`ฐานข้อมูลพร้อม (${driver}) รุ่น ${result.version} ${result.seeded ? '(นำเข้าใหม่)' : '(ใช้ข้อมูลเดิม)'}`);
if (process.env.NODE_ENV === 'production' && process.env.NURSING_PASSWORDS === undefined) {
  console.warn('คำเตือน: ใช้รหัสผ่านเริ่มต้นสำหรับบัญชีนำร่อง — ตั้ง NURSING_PASSWORDS ก่อนใช้งานจริง');
}
if (driver === 'sqlite' && process.env.NODE_ENV === 'production') {
  console.warn('คำเตือน: production ใช้ SQLite — ตั้ง DB_DRIVER=postgres และ DATABASE_URL เมื่อพร้อม');
}

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'content-security-policy':
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; " +
    "font-src 'self'; script-src 'self'; connect-src 'self'; object-src 'none'; " +
    "frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
};

function clientIp(req) {
  // อย่าเชื่อ x-forwarded-for จากไคลเอนต์โดยตรง — เปิดเมื่ออยู่หลัง reverse proxy ที่เราคุมเอง
  if (process.env.TRUST_PROXY === '1') {
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.length > 0) return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress ?? '';
}

function sendJson(res, out, req) {
  const headers = {
    ...SECURITY_HEADERS,
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...(out.headers ?? {}),
  };
  if (out.status === 304 || out.body === null || out.body === undefined) {
    res.writeHead(out.status, headers);
    res.end();
    return;
  }
  let payload = Buffer.from(JSON.stringify(out.body), 'utf8');
  if (payload.length >= COMPRESS_MIN_BYTES) {
    headers.vary = 'Accept-Encoding';
    if (acceptsGzip(req)) {
      payload = gzipSync(payload, { level: 6 });
      headers['content-encoding'] = 'gzip';
    }
  }
  headers['content-length'] = String(payload.length);
  res.writeHead(out.status, headers);
  res.end(req?.method === 'HEAD' ? undefined : payload);
}

function sendStatic(req, res, pathname) {
  const found = resolveStatic(DIST_DIR, pathname);
  if (found === null) {
    res.writeHead(503, { ...SECURITY_HEADERS, 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'ยังไม่มีไฟล์ build — รัน pnpm build ก่อนเปิดโหมด production' }));
    return;
  }
  if (!found.file) {
    res.writeHead(found.status, { ...SECURITY_HEADERS, 'content-type': 'text/plain; charset=utf-8' });
    res.end(found.status === 403 ? 'Forbidden' : 'Not found');
    return;
  }
  const headers = {
    ...SECURITY_HEADERS,
    'content-type': found.type,
    'cache-control': found.cache,
  };
  let body = readFileSync(found.file);
  const compressible = /^(text\/|application\/(json|javascript)|image\/svg)/.test(found.type);
  if (compressible && body.length >= COMPRESS_MIN_BYTES) {
    headers.vary = 'Accept-Encoding';
    if (acceptsGzip(req)) {
      const stat = statSync(found.file);
      const key = `${found.file}|${stat.mtimeMs}|${stat.size}`;
      let gz = gzipCache.get(key);
      if (!gz) {
        gz = gzipSync(body, { level: 6 });
        if (gzipCache.size > 200) gzipCache.clear();
        gzipCache.set(key, gz);
      }
      body = gz;
      headers['content-encoding'] = 'gzip';
    }
  }
  headers['content-length'] = String(body.length);
  res.writeHead(200, headers);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  res.end(body);
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const path = url.pathname;
  const started = process.hrtime.bigint();
  res.on('finish', () => {
    if (!LOG_REQUESTS || path === '/api/health') return;
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    console.log(`${req.method ?? 'GET'} ${path} ${res.statusCode} ${ms.toFixed(1)}ms`);
  });

  if (!path.startsWith('/api/') && (req.method === 'GET' || req.method === 'HEAD')) {
    sendStatic(req, res, path);
    return;
  }

  const chunks = [];
  let totalBytes = 0;
  let tooLarge = false;
  req.on('data', (chunk) => {
    totalBytes += chunk.length;
    if (totalBytes > 1_000_000) {
      if (!tooLarge) {
        tooLarge = true;
        sendJson(res, { status: 413, body: { error: 'ข้อมูลมีขนาดใหญ่เกินกำหนด' } }, req);
      }
      req.destroy();
      return;
    }
    chunks.push(chunk);
  });
  req.on('end', async () => {
    if (tooLarge) return;
    const raw = Buffer.concat(chunks).toString('utf8');
    let body;
    try {
      body = raw ? JSON.parse(raw) : undefined;
    } catch {
      sendJson(res, { status: 400, body: { error: 'รูปแบบ JSON ไม่ถูกต้อง' } }, req);
      return;
    }
    try {
      const out = await handle(db, {
        method: req.method ?? 'GET',
        path,
        query: url.searchParams,
        headers: req.headers,
        body,
        ip: clientIp(req),
      });
      sendJson(res, out, req);
    } catch (err) {
      console.error('ข้อผิดพลาดของเซิร์ฟเวอร์:', err);
      if (!res.headersSent) {
        sendJson(res, { status: 500, body: { error: 'เกิดข้อผิดพลาดของเซิร์ฟเวอร์' } }, req);
      }
    }
  });
});

// กันไคลเอนต์เชื่อมค้าง/ส่งหัวข้อช้า (ควรตั้งค่าเดียวกันที่ reverse proxy ด้วย)
server.requestTimeout = Number(process.env.REQUEST_TIMEOUT_MS ?? 30_000);
server.headersTimeout = Number(process.env.HEADERS_TIMEOUT_MS ?? 15_000);
server.keepAliveTimeout = Number(process.env.KEEP_ALIVE_TIMEOUT_MS ?? 5_000);
server.maxHeadersCount = 100;
server.on('clientError', (err, socket) => {
  if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
  else socket.destroy();
  if (!/ECONNRESET/.test(err.message)) console.error('clientError:', err.message);
});

server.listen(PORT, () => {
  console.log(`API พร้อมที่ http://localhost:${PORT}`);
});

let closing = false;
function shutdown(signal) {
  if (closing) return;
  closing = true;
  console.log(`ปิดเซิร์ฟเวอร์ (${signal}) — เก็บข้อมูลและปิดฐานข้อมูล`);
  server.close(async () => {
    try {
      if (db.dialect === 'sqlite') db.raw.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      await db.close();
    } catch (err) {
      console.error('ปิดฐานข้อมูลไม่สมบูรณ์:', err);
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
