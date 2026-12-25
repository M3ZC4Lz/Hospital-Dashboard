#!/usr/bin/env node
/**
 * สำรอง PostgreSQL ด้วย pg_dump (custom format) และลบไฟล์เก่าตามอายุ
 * ใช้: node scripts/db-backup.mjs
 * ต้องมีคำสั่ง pg_dump ในเครื่อง และตั้ง DATABASE_URL
 * env: BACKUP_DIR (backups), BACKUP_KEEP_DAYS (14), BACKUP_MIRROR_DIR, PG_DUMP_BIN
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { backupStamp } from './backup.mjs';

const NAME_RE = /^nursing-pg-\d{8}-\d{4}\.dump$/;
const url = process.env.DATABASE_URL;
if (!url) {
  console.error('ต้องตั้ง DATABASE_URL');
  process.exit(1);
}
const outDir = process.env.BACKUP_DIR ?? 'backups';
const keepDays = Number(process.env.BACKUP_KEEP_DAYS ?? 14);
const mirrorDir = process.env.BACKUP_MIRROR_DIR ?? '';
const pgDump = process.env.PG_DUMP_BIN ?? 'pg_dump';

function prune(dir, now) {
  const cutoff = now.getTime() - keepDays * 24 * 60 * 60 * 1000;
  const removed = [];
  for (const name of readdirSync(dir)) {
    if (!NAME_RE.test(name)) continue;
    const file = join(dir, name);
    if (statSync(file).mtimeMs < cutoff) {
      rmSync(file, { force: true });
      removed.push(name);
    }
  }
  return removed;
}

try {
  mkdirSync(outDir, { recursive: true });
  const now = new Date();
  const file = join(outDir, `nursing-pg-${backupStamp(now)}.dump`);
  const res = spawnSync(
    pgDump,
    ['--format=custom', '--no-owner', '--no-privileges', '--file', file, '--dbname', url],
    { stdio: 'inherit' },
  );
  if (res.error) throw new Error(`เรียก ${pgDump} ไม่ได้: ${res.error.message}`);
  if (res.status !== 0) throw new Error(`pg_dump ออกด้วยรหัส ${res.status}`);
  console.log(`สำรอง PostgreSQL แล้ว: ${file}`);
  if (mirrorDir) {
    mkdirSync(mirrorDir, { recursive: true });
    copyFileSync(file, join(mirrorDir, basename(file)));
    console.log(`คัดลอกไป: ${mirrorDir}`);
  }
  const removed = prune(outDir, now);
  if (removed.length) console.log(`ลบไฟล์เก่า ${removed.length} ไฟล์`);
} catch (err) {
  console.error('สำรองข้อมูลไม่สำเร็จ:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
}
