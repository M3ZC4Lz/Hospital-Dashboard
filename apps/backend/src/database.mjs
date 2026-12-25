import { openDb, migrate } from './db.mjs';
import { createPgDb } from './db-pg.mjs';
import { ensureUsers } from './auth.mjs';

export function resolveDriver(explicit) {
  const value = explicit ?? process.env.DB_DRIVER ?? (process.env.DATABASE_URL ? 'postgres' : 'sqlite');
  if (value !== 'sqlite' && value !== 'postgres') {
    throw new Error(`DB_DRIVER ต้องเป็น sqlite หรือ postgres (ได้ ${value})`);
  }
  if (process.env.NODE_ENV === 'production' && value !== 'postgres') {
    throw new Error('โหมด production ใช้ PostgreSQL เท่านั้น — ตั้ง DATABASE_URL และ DB_DRIVER=postgres');
  }
  return value;
}

/**
 * เปิดฐานข้อมูลตาม driver: SQLite (dev/เทสต์) หรือ PostgreSQL (productions)
 * รัน migration และสร้างบัญชีนำร่องให้อัตโนมัติทั้งสองแบบ
 */
export async function openDatabase({ driver, dbPath, connectionString, migrateSchema = true, users = true } = {}) {
  const kind = resolveDriver(driver);
  if (kind === 'postgres') {
    const db = await createPgDb({ connectionString, schema: migrateSchema });
    if (migrateSchema) await migrate(db);
    if (users) await ensureUsers(db);
    return db;
  }
  if (dbPath && dbPath !== ':memory:') {
    // openDb รัน migration และ ensureUsers ให้แล้ว
    return openDb(dbPath);
  }
  return openDb(dbPath ?? ':memory:');
}
