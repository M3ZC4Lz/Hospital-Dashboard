#!/usr/bin/env node
/**
 * กู้คืนฐานข้อมูลจากไฟล์สำรอง พร้อมตรวจความสมบูรณ์ก่อนและหลังคัดลอก
 * ใช้: pnpm run restore -- backups/nursing-YYYYMMDD-HHmm.sqlite [--force]
 * ต้องหยุดเซิร์ฟเวอร์ก่อน เพื่อไม่ให้มีตัวเขียนไฟล์ฐานข้อมูลระหว่างกู้คืน
 */
import { copyFileSync, existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { decryptBuffer, parseKey } from './backup.mjs';

const args = process.argv.slice(2);
const source = args.find((a) => !a.startsWith('--'));
const force = args.includes('--force');
const target = process.env.DB_PATH ?? 'server/data/nursing.sqlite';

function die(message) {
  console.error(`กู้คืนไม่สำเร็จ: ${message}`);
  process.exit(1);
}

function inspect(path) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const integrity = db.prepare('PRAGMA integrity_check').get();
    const value = Object.values(integrity)[0];
    if (value !== 'ok') return { ok: false, reason: `integrity_check = ${value}` };
    const cells = db.prepare('SELECT COUNT(*) AS n FROM cells').get().n;
    const version = db.prepare("SELECT value FROM kv WHERE key = 'meta'").get();
    return {
      ok: true,
      cells,
      version: version ? JSON.parse(version.value).dataVersion : null,
      periods: db.prepare('SELECT COUNT(DISTINCT period) AS n FROM cells').get().n,
    };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  } finally {
    db.close();
  }
}

if (!source) die('ระบุไฟล์สำรอง เช่น pnpm run restore -- backups/nursing-20261202-0900.sqlite');
if (!existsSync(source)) die(`ไม่พบไฟล์ ${source}`);

let plain = source;
let tempDir = null;
if (source.endsWith('.enc')) {
  const key = parseKey(process.env.BACKUP_KEY);
  if (!key) die('ไฟล์นี้เข้ารหัสอยู่ — ต้องตั้ง BACKUP_KEY ก่อนกู้คืน');
  tempDir = mkdtempSync(join(tmpdir(), 'nursing-restore-'));
  plain = join(tempDir, 'restore.sqlite');
  try {
    writeFileSync(plain, decryptBuffer(readFileSync(source), key));
  } catch (err) {
    rmSync(tempDir, { recursive: true, force: true });
    die(`ถอดรหัสไม่สำเร็จ (คีย์ผิดหรือไฟล์เสียหาย): ${err instanceof Error ? err.message : String(err)}`);
  }
}

const check = inspect(plain);
if (!check.ok) die(`ไฟล์สำรองเสียหาย (${check.reason})`);
if (!force && existsSync(target)) {
  die(`มีฐานข้อมูลเดิมที่ ${target} อยู่แล้ว — ใส่ --force เพื่อเขียนทับ`);
}

const temp = `${target}.restore-tmp`;
copyFileSync(plain, temp);
const verify = inspect(temp);
if (!verify.ok) {
  rmSync(temp, { force: true });
  if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  die(`ไฟล์ที่คัดลอกตรวจไม่ผ่าน (${verify.reason})`);
}

for (const suffix of ['-wal', '-shm']) rmSync(`${target}${suffix}`, { force: true });
renameSync(temp, target);

const final = inspect(target);
if (!final.ok) die(`ฐานข้อมูลหลังกู้คืนตรวจไม่ผ่าน (${final.reason})`);
if (tempDir) rmSync(tempDir, { recursive: true, force: true });

console.log(`กู้คืนสำเร็จ: ${source} → ${target}`);
console.log(`  ${final.cells} แถว · ${final.periods} งวด · รุ่น ${final.version}`);
console.log('  เปิดเซิร์ฟเวอร์ใหม่ แล้วตรวจหน้าแดชบอร์ดและคุณภาพข้อมูลอีกครั้ง');
