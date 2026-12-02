#!/usr/bin/env node
/**
 * ทดสอบโหลดเบา ๆ: ล็อกอินหนึ่งครั้ง แล้วยิง /api/dataset พร้อมกัน
 * ใช้: pnpm run load:smoke   (API ต้องรันอยู่)
 * env: BASE_URL, LOAD_REQUESTS, LOAD_CONCURRENCY, NURSING_USER, NURSING_PASSWORD
 */
const base = (process.env.BASE_URL ?? 'http://127.0.0.1:8787').replace(/\/$/, '');
const total = Number(process.env.LOAD_REQUESTS ?? 50);
const concurrency = Math.max(1, Number(process.env.LOAD_CONCURRENCY ?? 10));
const user = process.env.NURSING_USER ?? 'pilot-data';
const password = process.env.NURSING_PASSWORD ?? 'data-pilot-2569';

const login = await fetch(`${base}/api/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ user, password }),
});
if (!login.ok) {
  console.error('ล็อกอินไม่สำเร็จ:', login.status);
  process.exit(1);
}
const cookie = login.headers.get('set-cookie').split(';')[0];

const latencies = [];
let failures = 0;
let next = 0;

async function worker() {
  while (next < total) {
    next += 1;
    const started = performance.now();
    try {
      const res = await fetch(`${base}/api/dataset`, { headers: { cookie } });
      if (!res.ok) failures += 1;
      await res.arrayBuffer();
    } catch {
      failures += 1;
    }
    latencies.push(performance.now() - started);
  }
}

const startedAll = performance.now();
await Promise.all(Array.from({ length: concurrency }, worker));
const elapsed = performance.now() - startedAll;
latencies.sort((a, b) => a - b);
const pct = (p) => latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * p))] ?? 0;
const p95 = pct(0.95);

console.log(
  JSON.stringify(
    {
      requests: total,
      concurrency,
      failures,
      elapsedMs: Math.round(elapsed),
      rps: Number((total / (elapsed / 1000)).toFixed(1)),
      p50: Math.round(pct(0.5)),
      p95: Math.round(p95),
      max: Math.round(latencies[latencies.length - 1] ?? 0),
    },
    null,
    2,
  ),
);

if (failures > 0 || p95 > 1000) {
  console.error('ไม่ผ่านเกณฑ์: ต้องไม่มีคำขอล้มเหลว และ p95 ≤ 1000 ms');
  process.exit(1);
}
