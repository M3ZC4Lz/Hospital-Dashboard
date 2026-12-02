#!/usr/bin/env node
/**
 * สำรองฐานข้อมูล SQLite แบบออนไลน์ (VACUUM INTO) + ตรวจว่าเปิดอ่านได้และจำนวนแถวตรง
 * ใช้: node scripts/backup.mjs            (หรือ pnpm run backup)
 * env: DB_PATH, BACKUP_DIR, BACKUP_KEEP_DAYS
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const NAME_RE = /^nursing-\d{8}-\d{4}\.sqlite$/;

/** เวลาไทยแบบ YYYYMMDD-HHmm ใช้ตั้งชื่อไฟล์สำรอง */
export function backupStamp(now = new Date()) {
  const bkk = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${bkk.getUTCFullYear()}${p(bkk.getUTCMonth() + 1)}${p(bkk.getUTCDate())}-${p(bkk.getUTCHours())}${p(bkk.getUTCMinutes())}`;
}

function countCells(path) {
  const db = new DatabaseSync(path);
  try {
    return db.prepare('SELECT COUNT(*) AS n FROM cells').get().n;
  } finally {
    db.close();
  }
}

/** ลบไฟล์สำรองที่เก่ากว่า keepDays (นับจาก mtime) คืนรายชื่อที่ลบ */
export function pruneBackups(outDir, keepDays, now = new Date()) {
  const cutoff = now.getTime() - keepDays * 24 * 60 * 60 * 1000;
  const removed = [];
  for (const name of readdirSync(outDir)) {
    if (!NAME_RE.test(name)) continue;
    const file = join(outDir, name);
    if (statSync(file).mtimeMs < cutoff) {
      rmSync(file, { force: true });
      removed.push(name);
    }
  }
  return removed;
}

/** สำรองฐานข้อมูลและตรวจผลลัพธ์ — โยน error ถ้าจำนวนแถวไม่ตรง */
export function backupDatabase({
  dbPath = process.env.DB_PATH ?? 'server/data/nursing.sqlite',
  outDir = process.env.BACKUP_DIR ?? 'backups',
  keepDays = Number(process.env.BACKUP_KEEP_DAYS ?? 14),
  now = new Date(),
} = {}) {
  mkdirSync(outDir, { recursive: true });
  const file = join(outDir, `nursing-${backupStamp(now)}.sqlite`);
  const sourceRows = countCells(dbPath);

  const db = new DatabaseSync(dbPath);
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  } finally {
    db.close();
  }

  const rows = countCells(file);
  if (rows !== sourceRows) {
    throw new Error(`ไฟล์สำรองไม่ครบ: ${rows} แถว แต่ต้นทางมี ${sourceRows} แถว`);
  }
  const pruned = pruneBackups(outDir, keepDays, now);
  return { file, rows, pruned };
}

function main() {
  const result = backupDatabase();
  console.log(`สำรองข้อมูลแล้ว: ${result.file} (${result.rows} แถว)`);
  if (result.pruned.length) console.log(`ลบไฟล์เก่า ${result.pruned.length} ไฟล์: ${result.pruned.join(', ')}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
