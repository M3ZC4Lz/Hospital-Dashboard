#!/usr/bin/env node
/**
 * สร้าง/เตรียมฐานข้อมูล PostgreSQL สำหรับ production (รันซ้ำได้)
 * ใช้: node scripts/db-setup.mjs
 * env:
 *   DATABASE_URL        URL ฐานข้อมูลที่แอปใช้งาน (ต้องมีอยู่แล้ว หรือสร้างผ่าน ADMIN_DATABASE_URL)
 *   ADMIN_DATABASE_URL  URL ผู้ดูแลระบบสำหรับสร้าง role/database (ไม่บังคับ)
 *   APP_DB_USER, APP_DB_PASSWORD, DB_NAME  ใช้เมื่อมี ADMIN_DATABASE_URL
 */
import pg from 'pg';
import { createPgDb } from '../apps/backend/src/db-pg.mjs';
import { migrate } from '../apps/backend/src/db.mjs';
import { ensureUsers } from '../apps/backend/src/auth.mjs';

const { Client } = pg;
const quoteIdent = (value) => `"${String(value).replace(/"/g, '""')}"`;
const quoteLiteral = (value) => `'${String(value).replace(/'/g, "''")}'`;

function fail(message) {
  console.error(`ตั้งค่าฐานข้อมูลไม่สำเร็จ: ${message}`);
  process.exit(1);
}

function targetUrlFromAdmin(adminUrl, dbName, user, password) {
  const url = new URL(adminUrl);
  url.pathname = `/${dbName}`;
  url.username = user;
  url.password = password;
  return url.toString();
}

async function main() {
  let targetUrl = process.env.DATABASE_URL;
  const adminUrl = process.env.ADMIN_DATABASE_URL;
  if (adminUrl) {
    const appUser = process.env.APP_DB_USER ?? 'nursing_app';
    const password = process.env.APP_DB_PASSWORD;
    const dbName = process.env.DB_NAME ?? 'nursing';
    if (!password || password.length < 12) fail('ต้องตั้ง APP_DB_PASSWORD ยาวอย่างน้อย 12 ตัวอักษร');
    const admin = new Client({ connectionString: adminUrl });
    await admin.connect();
    try {
      const role = await admin.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [appUser]);
      if (!role.rowCount) {
        await admin.query(`CREATE ROLE ${quoteIdent(appUser)} LOGIN PASSWORD ${quoteLiteral(password)}`);
        console.log(`สร้าง role ${appUser}`);
      } else {
        await admin.query(`ALTER ROLE ${quoteIdent(appUser)} WITH LOGIN PASSWORD ${quoteLiteral(password)}`);
        console.log(`อัปเดตรหัส role ${appUser}`);
      }
      const db = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
      if (!db.rowCount) {
        await admin.query(
          `CREATE DATABASE ${quoteIdent(dbName)} OWNER ${quoteIdent(appUser)} ENCODING 'UTF8' TEMPLATE template0`,
        );
        console.log(`สร้างฐานข้อมูล ${dbName}`);
      } else {
        await admin.query(`ALTER DATABASE ${quoteIdent(dbName)} OWNER TO ${quoteIdent(appUser)}`);
        console.log(`ใช้ฐานข้อมูล ${dbName} ที่มีอยู่`);
      }
      await admin.query(`REVOKE ALL ON DATABASE ${quoteIdent(dbName)} FROM PUBLIC`);
      await admin.query(`GRANT CONNECT ON DATABASE ${quoteIdent(dbName)} TO ${quoteIdent(appUser)}`);
    } finally {
      await admin.end();
    }
    targetUrl = targetUrlFromAdmin(adminUrl, dbName, appUser, password);
  }
  if (!targetUrl) fail('ต้องตั้ง DATABASE_URL หรือ ADMIN_DATABASE_URL');

  const db = await createPgDb({ connectionString: targetUrl, schema: true });
  try {
    await migrate(db);
    await ensureUsers(db);
    const versions = await db.prepare('SELECT version FROM schema_migrations ORDER BY version').all();
    const tables = await db
      .prepare(
        `SELECT COUNT(*) AS n FROM information_schema.tables
         WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'`,
      )
      .get();
    console.log(`PostgreSQL พร้อมใช้งาน: ${tables.n} ตาราง, migration ${versions.map((v) => v.version).join(', ')}`);
    console.log('ขั้นตอนถัดไป: ตั้ง NURSING_PASSWORDS แล้วรัน pnpm db:import-sqlite (ถ้ามีข้อมูลเดิม) หรือ pnpm db:verify');
  } finally {
    await db.close();
  }
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)));
