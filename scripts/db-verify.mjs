#!/usr/bin/env node
/**
 * ตรวจความพร้อมของฐานข้อมูล: ตาราง, migration, ข้อมูล และจำนวนแถวเทียบ dataset.json
 * ใช้: node scripts/db-verify.mjs [--driver postgres|sqlite]
 */
import dataset from '../apps/web/src/data/dataset.json' with { type: 'json' };
import { openDatabase, resolveDriver } from '../apps/backend/src/database.mjs';

const REQUIRED_TABLES = [
  'schema_migrations', 'kv', 'units', 'metrics', 'sources', 'cells', 'periods',
  'entry_history', 'unit_members', 'conflicts', 'decisions', 'conflict_tasks',
  'audit_log', 'sessions', 'users',
];

const driver = resolveDriver(process.env.VERIFY_DRIVER);
let failed = false;
function check(label, pass, detail = '') {
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? ` (${detail})` : ''}`);
  if (!pass) failed = true;
}

try {
  const db = await openDatabase({
    driver,
    dbPath: process.env.DB_PATH ?? 'server/data/nursing.sqlite',
    users: false,
  });
  try {
    const tableRows = await db
      .prepare(
        driver === 'postgres'
          ? `SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'`
          : `SELECT name AS table_name FROM sqlite_master WHERE type = 'table'`,
      )
      .all();
    const tables = new Set(tableRows.map((r) => r.table_name));
    for (const name of REQUIRED_TABLES) check(`มีตาราง ${name}`, tables.has(name));

    const versions = (await db.prepare('SELECT version FROM schema_migrations ORDER BY version').all()).map(
      (v) => Number(v.version),
    );
    check('มี migration ครบ', versions.includes(1) && versions.includes(2), versions.join(', '));

    const cells = await db.prepare('SELECT COUNT(*) AS n FROM cells').get();
    const seedCount = Number(
      (await db.prepare("SELECT COUNT(*) AS n FROM cells WHERE origin = 'seed'").get()).n,
    );
    const webCount = Number(
      (await db.prepare("SELECT COUNT(*) AS n FROM cells WHERE origin = 'web'").get()).n,
    );
    check('มีข้อมูลในตาราง cells', Number(cells.n) > 0, `${cells.n} แถว`);
    const cellKeys = await db.prepare('SELECT period, unit, metric FROM cells').all();
    const present = new Set(cellKeys.map((r) => `${r.period}|${r.unit}|${r.metric}`));
    const datasetPresent = dataset.rows.filter((r) => present.has(`${r[0]}|${r[1]}|${r[2]}`)).length;
    check(
      'มีข้อมูลครบทุกคีย์ตาม dataset.json (แถวเว็บอาจทับแถว seed)',
      datasetPresent === dataset.rows.length,
      `${datasetPresent} / ${dataset.rows.length}`,
    );
    const metaRow = await db.prepare("SELECT value FROM kv WHERE key = 'meta'").get();
    const meta = metaRow ? JSON.parse(metaRow.value) : null;
    check('รุ่นข้อมูลตรงกับ meta', meta?.dataVersion === dataset.meta.dataVersion, `${meta?.dataVersion}`);
    const users = Number((await db.prepare('SELECT COUNT(*) AS n FROM users').get()).n);
    check('มีบัญชีผู้ใช้', users > 0, `${users} บัญชี`);
    const conflicts = Number((await db.prepare('SELECT COUNT(*) AS n FROM conflicts').get()).n);
    console.log(`ข้อมูล: ${cells.n} เซลล์ (seed ${seedCount}, เว็บ ${webCount}) · ${conflicts} รายการความขัดแย้ง`);
    if (driver === 'postgres') {
      const version = await db.prepare('SELECT version() AS v').get();
      console.log(`PostgreSQL: ${version.v}`);
    }
  } finally {
    await db.close();
  }
} catch (err) {
  check('เชื่อมต่อฐานข้อมูลได้', false, err instanceof Error ? err.message : String(err));
}
if (failed) process.exitCode = 1;
