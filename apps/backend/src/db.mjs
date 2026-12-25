import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { ensureUsers } from './auth.mjs';
import { wrapSqlite } from './sql.mjs';
import dataset from '../../web/src/data/dataset.json' with { type: 'json' };
import quality from '../../web/src/data/quality.json' with { type: 'json' };

export const WEB_SOURCE_IDX = dataset.sources.length;

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS units (id TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS metrics (id TEXT PRIMARY KEY, category TEXT NOT NULL, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sources (idx INTEGER PRIMARY KEY, sheet TEXT NOT NULL, role TEXT NOT NULL, note TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS cells (
  period TEXT NOT NULL,
  unit TEXT NOT NULL,
  metric TEXT NOT NULL,
  value REAL,
  status TEXT NOT NULL,
  source_idx INTEGER NOT NULL,
  PRIMARY KEY (period, unit, metric)
);
CREATE TABLE IF NOT EXISTS periods (
  period TEXT PRIMARY KEY,
  locked INTEGER NOT NULL DEFAULT 0,
  locked_by TEXT,
  locked_at TEXT
);
CREATE TABLE IF NOT EXISTS entry_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  period TEXT NOT NULL,
  unit TEXT NOT NULL,
  metric TEXT NOT NULL,
  old_value REAL,
  new_value REAL,
  old_flag TEXT,
  new_flag TEXT,
  reason TEXT,
  note TEXT,
  changed_by TEXT NOT NULL,
  changed_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS unit_members (
  "user" TEXT NOT NULL,
  unit TEXT NOT NULL,
  PRIMARY KEY ("user", unit)
);
CREATE TABLE IF NOT EXISTS conflicts (
  key TEXT PRIMARY KEY,
  check_id TEXT NOT NULL,
  check_title TEXT NOT NULL,
  severity TEXT NOT NULL,
  unit TEXT,
  metric TEXT,
  period TEXT,
  cells TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS decisions (
  key TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  reviewer TEXT NOT NULL,
  reason TEXT NOT NULL,
  decided_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS conflict_tasks (
  key TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  due_at TEXT,
  note TEXT,
  assigned_by TEXT NOT NULL,
  assigned_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  "user" TEXT NOT NULL,
  role TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  "user" TEXT NOT NULL,
  role TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions (expires_at);
CREATE TABLE IF NOT EXISTS users (
  "user" TEXT PRIMARY KEY,
  role TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  failed_count INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT
);
CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL
);
`;

async function hasColumn(db, table, column) {
  if (db.dialect === 'postgres') {
    const row = await db
      .prepare(
        `SELECT 1 AS x FROM information_schema.columns
         WHERE table_schema = current_schema() AND table_name = ? AND column_name = ?`,
      )
      .get(table, column);
    return Boolean(row);
  }
  const rows = await db.prepare(`PRAGMA table_info(${table})`).all();
  return rows.some((c) => c.name === column);
}

async function addColumnIfMissing(db, table, column, ddl) {
  if (!(await hasColumn(db, table, column))) {
    await db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
  }
}

/** รายการ migration เรียงตาม version — ห้ามแก้ของเก่า ให้เพิ่ม version ใหม่ */
export const MIGRATIONS = [
  {
    version: 1,
    name: 'cells: origin, flag, note, updated_by, updated_at, version',
    async up(db) {
      await addColumnIfMissing(db, 'cells', 'origin', "TEXT NOT NULL DEFAULT 'seed'");
      await addColumnIfMissing(db, 'cells', 'flag', "TEXT NOT NULL DEFAULT 'ok'");
      await addColumnIfMissing(db, 'cells', 'note', 'TEXT');
      await addColumnIfMissing(db, 'cells', 'updated_by', 'TEXT');
      await addColumnIfMissing(db, 'cells', 'updated_at', 'TEXT');
      await addColumnIfMissing(db, 'cells', 'version', 'INTEGER NOT NULL DEFAULT 1');
    },
  },
  {
    version: 2,
    name: 'cells: sync flag with legacy status',
    async up(db) {
      await db.exec(
        "UPDATE cells SET flag = status WHERE flag = 'ok' AND status IN ('zero','no_data','na','awaiting')",
      );
    },
  },
];

/** ใช้ schema_migrations บันทึกว่า migration ใดรันแล้ว เพื่อรันซ้ำได้อย่างปลอดภัย */
export async function migrate(db) {
  return db.withAdvisoryLock(742015, async () => {
    const rows = await db.prepare('SELECT version FROM schema_migrations').all();
    const applied = new Set(rows.map((row) => Number(row.version)));
    for (const migration of MIGRATIONS) {
      if (applied.has(migration.version)) continue;
      await db.tx(async (tx) => {
        await migration.up(tx);
        await tx
          .prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?) ON CONFLICT(version) DO NOTHING')
          .run(migration.version, new Date().toISOString());
      });
    }
  });
}

/** แถวช่วยที่ต้องมีแม้ไม่ seed ใหม่ (ฐานข้อมูลเดิม/ข้อมูลเว็บล้วน) */
async function ensureSupport(db, data) {
  await db
    .prepare(
      `INSERT INTO sources (idx, sheet, role, note)
       VALUES (?, 'กรอกในเว็บ', 'primary', 'ข้อมูลที่หน่วยงานบันทึกผ่านหน้ากรอกข้อมูล')
       ON CONFLICT(idx) DO NOTHING`,
    )
    .run(WEB_SOURCE_IDX);
  const putMember = db.prepare(
    'INSERT INTO unit_members ("user", unit) VALUES (?, ?) ON CONFLICT("user", unit) DO NOTHING',
  );
  for (const u of data.units) {
    await putMember.run('nurse1', u.id);
    await putMember.run('nurse3', u.id);
  }
}

/** เปิด SQLite (ใช้ใน dev/เทสต์) — คืน adapter ที่ await ได้เหมือน PostgreSQL */
export async function openDb(path = ':memory:') {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const raw = new DatabaseSync(path);
  raw.exec('PRAGMA journal_mode = WAL;');
  raw.exec('PRAGMA foreign_keys = ON;');
  raw.exec(SCHEMA);
  const db = wrapSqlite(raw);
  await migrate(db);
  await ensureUsers(db);
  return db;
}

/** นำเข้าข้อมูลกลางจาก dataset.json และ quality.json (ไม่ลบข้อมูลที่กรอกผ่านเว็บ) */
export async function seed(db, { data = dataset, qualityData = quality, force = false } = {}) {
  await ensureSupport(db, data);
  const version = data.meta.dataVersion;
  const current = await db.prepare("SELECT value FROM kv WHERE key = 'dataVersion'").get();
  const count = Number((await db.prepare('SELECT COUNT(*) AS n FROM cells').get()).n);
  if (!force && current && current.value === version) return { seeded: false, version };
  if (!force && count > 0) return { seeded: false, version, skipped: 'has-data' };

  await db.tx(async (tx) => {
    await tx.exec("DELETE FROM cells WHERE origin <> 'web'");
    await tx.exec('DELETE FROM units; DELETE FROM metrics; DELETE FROM sources; DELETE FROM conflicts;');

    const putKv = tx.prepare(
      'INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    );
    await putKv.run('meta', JSON.stringify(data.meta));
    await putKv.run('categories', JSON.stringify(data.categories));
    await putKv.run('dataVersion', version);
    const entries = await tx.prepare("SELECT value FROM kv WHERE key = 'entriesVersion'").get();
    if (!entries) await putKv.run('entriesVersion', '1');

    const putUnit = tx.prepare('INSERT INTO units (id, data) VALUES (?, ?)');
    for (const u of data.units) await putUnit.run(u.id, JSON.stringify(u));

    const putMember = tx.prepare(
      'INSERT INTO unit_members ("user", unit) VALUES (?, ?) ON CONFLICT("user", unit) DO NOTHING',
    );
    for (const u of data.units) {
      await putMember.run('nurse1', u.id);
      await putMember.run('nurse3', u.id);
    }

    const putMetric = tx.prepare('INSERT INTO metrics (id, category, data) VALUES (?, ?, ?)');
    for (const m of data.metrics) await putMetric.run(m.id, m.category, JSON.stringify(m));

    const putSource = tx.prepare('INSERT INTO sources (idx, sheet, role, note) VALUES (?, ?, ?, ?)');
    for (let i = 0; i < data.sources.length; i += 1) {
      const s = data.sources[i];
      await putSource.run(i, s.sheet, s.role, s.note);
    }
    await putSource.run(WEB_SOURCE_IDX, 'กรอกในเว็บ', 'primary', 'ข้อมูลที่หน่วยงานบันทึกผ่านหน้ากรอกข้อมูล');

    const putCell = tx.prepare(
      `INSERT INTO cells (period, unit, metric, value, status, source_idx, origin, flag, version)
       VALUES (?, ?, ?, ?, ?, ?, 'seed', ?, 1)
       ON CONFLICT(period, unit, metric) DO NOTHING`,
    );
    const importedAt = `${data.meta.importedAt}T00:00:00.000Z`;
    for (const [period, unit, metric, value, status, sourceIdx] of data.rows) {
      await putCell.run(period, unit, metric, value, status, sourceIdx, status);
    }
    await tx
      .prepare('UPDATE cells SET updated_by = ?, updated_at = ? WHERE origin = ?')
      .run('seed', importedAt, 'seed');

    const putConflict = tx.prepare(
      'INSERT INTO conflicts (key, check_id, check_title, severity, unit, metric, period, cells) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const check of qualityData.checks) {
      for (let i = 0; i < check.items.length; i += 1) {
        const cells = check.items[i];
        const meta = check.metas[i] ?? {};
        await putConflict.run(
          check.keys[i],
          check.id,
          check.title,
          check.severity,
          meta.unit ?? null,
          meta.metric ?? null,
          meta.period ?? null,
          JSON.stringify(cells),
        );
      }
    }
  });
  return { seeded: true, version };
}
