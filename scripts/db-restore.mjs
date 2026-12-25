#!/usr/bin/env node
/**
 * กู้คืน PostgreSQL จากไฟล์สำรอง pg_dump (custom format)
 * ใช้: node scripts/db-restore.mjs backups/nursing-pg-YYYYMMDD-HHmm.dump --force
 * ต้องหยุดแอปก่อนกู้คืน และตั้ง DATABASE_URL
 * ต้องมี --force เพื่อยืนยันว่าจะเขียนทับข้อมูลในฐานข้อมูลปลายทาง
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const args = process.argv.slice(2);
const source = args.find((a) => !a.startsWith('--'));
const force = args.includes('--force');
const url = process.env.DATABASE_URL;
const pgRestore = process.env.PG_RESTORE_BIN ?? 'pg_restore';

function die(message) {
  console.error(`กู้คืนไม่สำเร็จ: ${message}`);
  process.exit(1);
}

if (!source) die('ระบุไฟล์สำรอง เช่น pnpm db:restore -- backups/nursing-pg-YYYYMMDD-HHmm.dump --force');
if (!existsSync(source)) die(`ไม่พบไฟล์ ${source}`);
if (!url) die('ต้องตั้ง DATABASE_URL');
if (!force) die('ต้องใส่ --force เพื่อยืนยันการเขียนทับฐานข้อมูลปลายทาง');

const res = spawnSync(
  pgRestore,
  ['--clean', '--if-exists', '--no-owner', '--no-privileges', '--dbname', url, '--verbose', source],
  { stdio: 'inherit' },
);
if (res.error) die(`เรียก ${pgRestore} ไม่ได้: ${res.error.message}`);
if (res.status !== 0) die(`pg_restore ออกด้วยรหัส ${res.status}`);
console.log(`กู้คืนสำเร็จ: ${source}`);
console.log('เปิดเซิร์ฟเวอร์ใหม่ แล้วรัน pnpm db:verify และตรวจหน้าแดชบอร์ดอีกครั้ง');
