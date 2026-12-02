#!/usr/bin/env node
/**
 * สำรองฐานข้อมูล SQLite แบบออนไลน์ (VACUUM INTO) + ตรวจว่าเปิดอ่านได้และจำนวนแถวตรง
 * ใช้: node scripts/backup.mjs            (หรือ pnpm run backup)
 * env:
 *   DB_PATH, BACKUP_DIR, BACKUP_KEEP_DAYS
 *   BACKUP_KEY        เข้ารหัส AES-256-GCM (hex 64 ตัว หรือ passphrase)
 *   BACKUP_MIRROR_DIR คัดลอกไฟล์สำรองไปอีกที่หนึ่ง (offsite)
 *   BACKUP_WEBHOOK_URL แจ้งผลสำเร็จ/ล้มเหลวแบบ POST JSON
 */
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const NAME_RE = /^nursing-\d{8}-\d{4}\.sqlite(\.enc)?$/;
const MAGIC = Buffer.from('NBK1');

/** เวลาไทยแบบ YYYYMMDD-HHmm ใช้ตั้งชื่อไฟล์สำรอง */
export function backupStamp(now = new Date()) {
  const bkk = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${bkk.getUTCFullYear()}${p(bkk.getUTCMonth() + 1)}${p(bkk.getUTCDate())}-${p(bkk.getUTCHours())}${p(bkk.getUTCMinutes())}`;
}

export function parseKey(value) {
  if (!value) return null;
  if (/^[0-9a-fA-F]{64}$/.test(value)) return Buffer.from(value, 'hex');
  return scryptSync(value, 'nursing-backup', 32);
}

/** เข้ารหัสไฟล์: magic(4) + iv(12) + tag(16) + ciphertext */
export function encryptBuffer(data, key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), body]);
}

export function decryptBuffer(data, key) {
  if (!data.subarray(0, 4).equals(MAGIC)) throw new Error('ไฟล์สำรองไม่ได้เข้ารหัสด้วยรูปแบบนี้');
  const iv = data.subarray(4, 16);
  const tag = data.subarray(16, 32);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data.subarray(32)), decipher.final()]);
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
  key = parseKey(process.env.BACKUP_KEY),
  mirrorDir = process.env.BACKUP_MIRROR_DIR ?? '',
  now = new Date(),
} = {}) {
  mkdirSync(outDir, { recursive: true });
  const base = join(outDir, `nursing-${backupStamp(now)}.sqlite`);
  const sourceRows = countCells(dbPath);

  const db = new DatabaseSync(dbPath);
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    db.exec(`VACUUM INTO '${base.replace(/'/g, "''")}'`);
  } finally {
    db.close();
  }

  const rows = countCells(base);
  if (rows !== sourceRows) {
    rmSync(base, { force: true });
    throw new Error(`ไฟล์สำรองไม่ครบ: ${rows} แถว แต่ต้นทางมี ${sourceRows} แถว`);
  }

  let file = base;
  if (key) {
    file = `${base}.enc`;
    writeFileSync(file, encryptBuffer(readFileSync(base), key));
    rmSync(base, { force: true });
    const check = join(outDir, `.verify-${process.pid}-${now.getTime()}.sqlite`);
    writeFileSync(check, decryptBuffer(readFileSync(file), key));
    try {
      const decryptedRows = countCells(check);
      if (decryptedRows !== rows) throw new Error('ตรวจไฟล์ที่เข้ารหัสแล้วไม่ตรง');
    } finally {
      rmSync(check, { force: true });
    }
  }

  if (mirrorDir) {
    mkdirSync(mirrorDir, { recursive: true });
    copyFileSync(file, join(mirrorDir, basename(file)));
  }

  const pruned = pruneBackups(outDir, keepDays, now);
  const prunedMirror = mirrorDir ? pruneBackups(mirrorDir, keepDays, now) : [];
  return { file, rows, pruned, prunedMirror, encrypted: Boolean(key), mirrored: mirrorDir || null };
}

async function notify(url, payload) {
  if (!url) return;
  try {
    await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    console.error('แจ้งเตือนสำรองข้อมูลไม่สำเร็จ:', err instanceof Error ? err.message : err);
  }
}

async function main() {
  const url = process.env.BACKUP_WEBHOOK_URL;
  try {
    const result = backupDatabase();
    console.log(`สำรองข้อมูลแล้ว: ${result.file} (${result.rows} แถว${result.encrypted ? ', เข้ารหัส' : ''})`);
    if (result.mirrored) console.log(`คัดลอกไป: ${result.mirrored}`);
    if (result.pruned.length) console.log(`ลบไฟล์เก่า ${result.pruned.length} ไฟล์: ${result.pruned.join(', ')}`);
    await notify(url, { ok: true, ...result, at: new Date().toISOString() });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('สำรองข้อมูลไม่สำเร็จ:', message);
    await notify(url, { ok: false, error: message, at: new Date().toISOString() });
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) void main();
