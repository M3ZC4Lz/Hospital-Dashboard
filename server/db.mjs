import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { ensureUsers } from './auth.mjs';
import dataset from '../src/data/dataset.json' with { type: 'json' };
import quality from '../src/data/quality.json' with { type: 'json' };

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
  user TEXT NOT NULL,
  unit TEXT NOT NULL,
  PRIMARY KEY (user, unit)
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
  user TEXT NOT NULL,
  role TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user TEXT NOT NULL,
  role TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions (expires_at);
CREATE TABLE IF NOT EXISTS users (
  user TEXT PRIMARY KEY,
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

function hasColumn(db, table, column) {
  return db
    .prepare(`PRAGMA table_info(${table})`)
    .all()
    .some((c) => c.name === column);
}

function addColumnIfMissing(db, table, column, ddl) {
  if (!hasColumn(db, table, column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
}

/** รายการ migration เรียงตาม version — ห้ามแก้ของเก่า ให้เพิ่ม version ใหม่ */
export const MIGRATIONS = [
  {
    version: 1,
    name: 'cells: origin, flag, note, updated_by, updated_at, version',
    up(db) {
      addColumnIfMissing(db, 'cells', 'origin', "TEXT NOT NULL DEFAULT 'seed'");
      addColumnIfMissing(db, 'cells', 'flag', "TEXT NOT NULL DEFAULT 'ok'");
      addColumnIfMissing(db, 'cells', 'note', 'TEXT');
      addColumnIfMissing(db, 'cells', 'updated_by', 'TEXT');
      addColumnIfMissing(db, 'cells', 'updated_at', 'TEXT');
      addColumnIfMissing(db, 'cells', 'version', 'INTEGER NOT NULL DEFAULT 1');
    },
  },
  {
    version: 2,
    name: 'cells: sync flag with legacy status',
    up(db) {
      db.exec("UPDATE cells SET flag = status WHERE flag = 'ok' AND status IN ('zero','no_data','na','awaiting')");
    },
  },
];

/** ใช้ schema_migrations บันทึกว่า migration ใดรันแล้ว เพื่อรันซ้ำได้อย่างปลอดภัย */
export function migrate(db) {
  const applied = new Set(
    db.prepare('SELECT version FROM schema_migrations').all().map((row) => row.version),
  );
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    db.exec('BEGIN');
    try {
      migration.up(db);
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(
        migration.version,
        new Date().toISOString(),
      );
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}

/** แถวช่วยที่ต้องมีแม้ไม่ seed ใหม่ (ฐานข้อมูลเดิม/ข้อมูลเว็บล้วน) */
function ensureSupport(db, data) {
  db.prepare(
    "INSERT OR IGNORE INTO sources (idx, sheet, role, note) VALUES (?, 'กรอกในเว็บ', 'primary', 'ข้อมูลที่หน่วยงานบันทึกผ่านหน้ากรอกข้อมูล')",
  ).run(WEB_SOURCE_IDX);
  const putMember = db.prepare('INSERT OR IGNORE INTO unit_members (user, unit) VALUES (?, ?)');
  for (const u of data.units) {
    putMember.run('pilot-nurse', u.id);
    putMember.run('pilot-data', u.id);
  }
}

export function openDb(path = ':memory:') {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  migrate(db);
  ensureUsers(db);
  return db;
}

/** นำเข้าข้อมูลกลางจาก dataset.json และ quality.json (ไม่ลบข้อมูลที่กรอกผ่านเว็บ) */
export function seed(db, { data = dataset, qualityData = quality, force = false } = {}) {
  ensureSupport(db, data);
  const version = data.meta.dataVersion;
  const current = db.prepare("SELECT value FROM kv WHERE key = 'dataVersion'").get();
  const count = db.prepare('SELECT COUNT(*) AS n FROM cells').get().n;
  if (!force && current && current.value === version) return { seeded: false, version };
  if (!force && count > 0) return { seeded: false, version, skipped: 'has-data' };

  db.exec('BEGIN');
  try {
    db.exec("DELETE FROM cells WHERE origin <> 'web'");
    db.exec('DELETE FROM units; DELETE FROM metrics; DELETE FROM sources; DELETE FROM conflicts;');

    const putKv = db.prepare('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
    putKv.run('meta', JSON.stringify(data.meta));
    putKv.run('categories', JSON.stringify(data.categories));
    putKv.run('dataVersion', version);
    const entries = db.prepare("SELECT value FROM kv WHERE key = 'entriesVersion'").get();
    if (!entries) putKv.run('entriesVersion', '1');

    const putUnit = db.prepare('INSERT INTO units (id, data) VALUES (?, ?)');
    for (const u of data.units) putUnit.run(u.id, JSON.stringify(u));

    const putMember = db.prepare('INSERT OR IGNORE INTO unit_members (user, unit) VALUES (?, ?)');
    for (const u of data.units) {
      putMember.run('pilot-nurse', u.id);
      putMember.run('pilot-data', u.id);
    }

    const putMetric = db.prepare('INSERT INTO metrics (id, category, data) VALUES (?, ?, ?)');
    for (const m of data.metrics) putMetric.run(m.id, m.category, JSON.stringify(m));

    const putSource = db.prepare('INSERT INTO sources (idx, sheet, role, note) VALUES (?, ?, ?, ?)');
    data.sources.forEach((s, i) => putSource.run(i, s.sheet, s.role, s.note));
    putSource.run(WEB_SOURCE_IDX, 'กรอกในเว็บ', 'primary', 'ข้อมูลที่หน่วยงานบันทึกผ่านหน้ากรอกข้อมูล');

    const putCell = db.prepare(
      `INSERT INTO cells (period, unit, metric, value, status, source_idx, origin, flag, version)
       VALUES (?, ?, ?, ?, ?, ?, 'seed', ?, 1)
       ON CONFLICT(period, unit, metric) DO NOTHING`,
    );
    const importedAt = `${data.meta.importedAt}T00:00:00.000Z`;
    for (const [period, unit, metric, value, status, sourceIdx] of data.rows) {
      putCell.run(period, unit, metric, value, status, sourceIdx, status);
    }
    db.prepare('UPDATE cells SET updated_by = ?, updated_at = ? WHERE origin = ?')
      .run('seed', importedAt, 'seed');

    const putConflict = db.prepare(
      'INSERT INTO conflicts (key, check_id, check_title, severity, unit, metric, period, cells) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const check of qualityData.checks) {
      check.items.forEach((cells, i) => {
        const meta = check.metas[i] ?? {};
        putConflict.run(
          check.keys[i],
          check.id,
          check.title,
          check.severity,
          meta.unit ?? null,
          meta.metric ?? null,
          meta.period ?? null,
          JSON.stringify(cells),
        );
      });
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return { seeded: true, version };
}
