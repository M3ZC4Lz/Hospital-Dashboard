#!/usr/bin/env node
/**
 * เผยแพร่ข้อมูลประจำเดือน: แยกจาก Excel → นำเข้า SQLite → ตรวจว่า dataset กับฐานข้อมูลตรงกัน
 * ใช้: pnpm run publish   (ตั้ง PYTHON_BIN หากคำสั่ง python ต่างจากระบบ)
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { openDatabase, resolveDriver } from '../apps/backend/src/database.mjs';

const DB_PATH = process.env.DB_PATH ?? 'server/data/nursing.sqlite';
const DRIVER = resolveDriver();
const PYTHON = process.env.PYTHON_BIN ?? (process.platform === 'win32' ? 'python' : 'python3');

function run(command, args, label) {
  console.log(`\n[${label}] ${command} ${args.join(' ')}`);
  const res = spawnSync(command, args, {
    stdio: 'inherit',
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
  });
  if (res.error) throw new Error(`${label}: ${res.error.message}`);
  if (res.status !== 0) throw new Error(`${label}: exit code ${res.status}`);
}

function fail(message) {
  console.error(`\nตรวจไม่ผ่าน: ${message}`);
  process.exit(1);
}

try {
  run(PYTHON, ['scripts/extract.py', ...process.argv.slice(2)], '1/2 extract');
  run(process.execPath, ['scripts/import_all.mjs'], '2/2 import');

  const dataset = JSON.parse(readFileSync('apps/web/src/data/dataset.json', 'utf8'));
  const db = await openDatabase({ driver: DRIVER, dbPath: DB_PATH, users: false });
  try {
    const seeded = Number((await db.prepare("SELECT COUNT(*) AS n FROM cells WHERE origin = 'seed'").get()).n);
    const total = Number((await db.prepare('SELECT COUNT(*) AS n FROM cells').get()).n);
    const metaRow = await db.prepare("SELECT value FROM kv WHERE key = 'meta'").get();
    const version = metaRow ? JSON.parse(metaRow.value).dataVersion : null;
    const web = total - seeded;

    const checks = [
      ['จำนวนแถวในฐานข้อมูลตรงกับ dataset.json', seeded === dataset.rows.length, `${seeded} / ${dataset.rows.length}`],
      ['รุ่นข้อมูลตรงกับ meta', version === dataset.meta.dataVersion, `${version} / ${dataset.meta.dataVersion}`],
      ['ฐานข้อมูลมีข้อมูล', total > 0, `${total} แถว`],
    ];
    for (const [label, pass, detail] of checks) {
      console.log(`${pass ? 'PASS' : 'FAIL'}  ${label} (${detail})`);
    }
    console.log(`\nสรุป: ${seeded} แถวจากไฟล์ + ${web} แถวที่กรอกในเว็บ = ${total} แถว · รุ่น ${version}`);
    if (checks.some(([, pass]) => !pass)) process.exitCode = 1;
    else console.log('เผยแพร่สำเร็จ — เซิร์ฟเวอร์ที่เปิดอยู่เห็นข้อมูลใหม่ทันที ไม่ต้องรีสตาร์ต');
  } finally {
    await db.close();
  }
} catch (err) {
  fail(err instanceof Error ? err.message : String(err));
}
