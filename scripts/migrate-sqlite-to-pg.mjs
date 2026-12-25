#!/usr/bin/env node
/**
 * ย้ายข้อมูลจาก SQLite เดิมไป PostgreSQL โดยไม่อ่าน/แก้ไฟล์ SQLite (อ่านอย่างเดียว)
 * ใช้: node scripts/migrate-sqlite-to-pg.mjs [--dry-run]
 * env:
 *   SQLITE_PATH   ค่าเริ่มต้น server/data/nursing.sqlite
 *   DATABASE_URL  ฐานข้อมูล PostgreSQL ปลายทาง
 * ไม่เขียนทับข้อมูลที่มีอยู่แล้วใน PostgreSQL (ON CONFLICT DO NOTHING)
 */
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createPgDb } from '../apps/backend/src/db-pg.mjs';
import { migrate } from '../apps/backend/src/db.mjs';

const quoteIdent = (value) => `"${String(value).replace(/"/g, '""')}"`; 

const dryRun = process.argv.includes('--dry-run');
const sqlitePath = process.env.SQLITE_PATH ?? process.env.DB_PATH ?? 'server/data/nursing.sqlite';
const pgUrl = process.env.DATABASE_URL;
if (!existsSync(sqlitePath)) {
  console.error(`ไม่พบไฟล์ SQLite: ${sqlitePath}`);
  process.exit(1);
}
if (!dryRun && !pgUrl) {
  console.error('ต้องตั้ง DATABASE_URL หรือใช้ --dry-run');
  process.exit(1);
}

/** ตารางที่จะย้าย: ชื่อ, คอลัมน์, คีย์สำหรับ ON CONFLICT */
const TABLES = [
  { name: 'users', cols: ['user', 'role', 'password_hash', 'active', 'created_at', 'updated_at', 'failed_count', 'locked_until'], key: ['user'] },
  { name: 'unit_members', cols: ['user', 'unit'], key: ['user', 'unit'] },
  { name: 'sessions', cols: ['token_hash', 'user', 'role', 'created_at', 'expires_at'], key: ['token_hash'] },
  { name: 'units', cols: ['id', 'data'], key: ['id'] },
  { name: 'metrics', cols: ['id', 'category', 'data'], key: ['id'] },
  { name: 'sources', cols: ['idx', 'sheet', 'role', 'note'], key: ['idx'] },
  {
    name: 'cells',
    cols: ['period', 'unit', 'metric', 'value', 'status', 'source_idx', 'origin', 'flag', 'note', 'updated_by', 'updated_at', 'version'],
    key: ['period', 'unit', 'metric'],
  },
  {
    name: 'entry_history',
    cols: ['period', 'unit', 'metric', 'old_value', 'new_value', 'old_flag', 'new_flag', 'reason', 'note', 'changed_by', 'changed_at'],
    key: null,
  },
  { name: 'periods', cols: ['period', 'locked', 'locked_by', 'locked_at'], key: ['period'] },
  { name: 'conflicts', cols: ['key', 'check_id', 'check_title', 'severity', 'unit', 'metric', 'period', 'cells'], key: ['key'] },
  { name: 'decisions', cols: ['key', 'status', 'reviewer', 'reason', 'decided_at'], key: ['key'] },
  { name: 'conflict_tasks', cols: ['key', 'owner', 'due_at', 'note', 'assigned_by', 'assigned_at', 'updated_at'], key: ['key'] },
  { name: 'audit_log', cols: ['at', 'user', 'role', 'action', 'detail'], key: null },
  { name: 'kv', cols: ['key', 'value'], key: ['key'] },
];

const sqlite = new DatabaseSync(sqlitePath, { readOnly: true });
const counts = Object.fromEntries(
  TABLES.map((t) => [t.name, Number(sqlite.prepare(`SELECT COUNT(*) AS n FROM ${t.name}`).get().n)]),
);
console.log(`ต้นทาง: ${sqlitePath}`);
for (const t of TABLES) console.log(`  ${t.name}: ${counts[t.name]} แถว`);

if (dryRun) {
  sqlite.close();
  console.log('dry-run: ไม่ได้เขียนข้อมูลลง PostgreSQL');
  process.exit(0);
}

const pg = await createPgDb({ connectionString: pgUrl, schema: true });
try {
  await migrate(pg);
  const sourceColumns = {};
  for (const t of TABLES) {
    const info = sqlite.prepare(`PRAGMA table_info(${t.name})`).all().map((c) => c.name);
    sourceColumns[t.name] = new Set(info);
  }
  const report = [];
  await pg.tx(async (tx) => {
    for (const t of TABLES) {
      const cols = t.cols.filter((c) => sourceColumns[t.name].has(c));
      const colList = cols.map(quoteIdent).join(', ');
      const rows = sqlite.prepare(`SELECT ${colList} FROM ${quoteIdent(t.name)}`).all();
      const placeholders = cols.map(() => '?').join(', ');
      const conflict = t.key
        ? `ON CONFLICT(${t.key.map(quoteIdent).join(', ')}) DO NOTHING`
        : '';
      const insert = tx.prepare(
        `INSERT INTO ${quoteIdent(t.name)} (${colList}) VALUES (${placeholders}) ${conflict}`,
      );
      let inserted = 0;
      for (const row of rows) {
        const result = await insert.run(...cols.map((c) => row[c] ?? null));
        inserted += Number(result.changes ?? 0);
      }
      report.push({ table: t.name, source: rows.length, inserted });
    }
  });

  let mismatch = false;
  console.log('\nสรุปการย้าย:');
  for (const r of report) {
    const target = Number((await pg.prepare(`SELECT COUNT(*) AS n FROM ${quoteIdent(r.table)}`).get()).n);
    const ok = r.table === 'entry_history' || r.table === 'audit_log' ? target >= r.source : target >= r.source;
    if (!ok) mismatch = true;
    console.log(`  ${ok ? 'PASS' : 'FAIL'} ${r.table}: ต้นทาง ${r.source}, เพิ่ม ${r.inserted}, ปลายทาง ${target}`);
  }
  console.log(`\nย้ายเสร็จ: ${mismatch ? 'มีตารางที่จำนวนแถวไม่ครบ — ตรวจสอบก่อนใช้งาน' : 'จำนวนแถวครบทุกตาราง'}`);
  if (mismatch) process.exitCode = 1;
} catch (err) {
  console.error('ย้ายข้อมูลไม่สำเร็จ:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
} finally {
  sqlite.close();
  await pg.close();
}
