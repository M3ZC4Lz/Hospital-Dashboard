import { createServer } from 'node:http';
import { openDb, seed } from './db.mjs';
import { handle } from './app.mjs';

const PORT = Number(process.env.PORT ?? 8787);
const DB_PATH = process.env.DB_PATH ?? 'server/data/nursing.sqlite';

const db = openDb(DB_PATH);
const result = seed(db);
console.log(`ฐานข้อมูลพร้อม รุ่น ${result.version} ${result.seeded ? '(นำเข้าใหม่)' : '(ใช้ข้อมูลเดิม)'}`);

createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  let raw = '';
  req.on('data', (chunk) => {
    raw += chunk;
    if (raw.length > 1_000_000) req.destroy();
  });
  req.on('end', () => {
    let body;
    try {
      body = raw ? JSON.parse(raw) : undefined;
    } catch {
      res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'รูปแบบ JSON ไม่ถูกต้อง' }));
      return;
    }
    const out = handle(db, {
      method: req.method ?? 'GET',
      path: url.pathname,
      query: url.searchParams,
      headers: req.headers,
      body,
    });
    res.writeHead(out.status, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(out.body));
  });
}).listen(PORT, () => {
  console.log(`API พร้อมที่ http://localhost:${PORT}`);
});
