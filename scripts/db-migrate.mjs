#!/usr/bin/env node
/** รัน migration ของฐานข้อมูลตาม DB_DRIVER (ค่าเริ่มต้น postgres เมื่อมี DATABASE_URL) */
import { openDatabase, resolveDriver } from '../apps/backend/src/database.mjs';

const driver = resolveDriver();
try {
  const db = await openDatabase({
    driver,
    dbPath: process.env.DB_PATH ?? 'server/data/nursing.sqlite',
    users: false,
  });
  const versions = await db.prepare('SELECT version, applied_at FROM schema_migrations ORDER BY version').all();
  console.log(`migration ครบแล้ว (${driver}): ${versions.map((v) => v.version).join(', ')}`);
  await db.close();
} catch (err) {
  console.error('migration ไม่สำเร็จ:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
}
