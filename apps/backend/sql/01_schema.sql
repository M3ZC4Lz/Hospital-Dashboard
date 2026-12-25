-- โครงสร้างฐานข้อมูล PostgreSQL สำหรับ Hospital Dashboard (รันซ้ำได้)
-- ใช้กับฐานข้อมูลที่สร้างไว้แล้ว: psql "$DATABASE_URL" -f db/01_schema.sql

CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS kv (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS units (
  id TEXT PRIMARY KEY,
  data TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS metrics (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  data TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sources (
  idx INTEGER PRIMARY KEY,
  sheet TEXT NOT NULL,
  role TEXT NOT NULL,
  note TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cells (
  period TEXT NOT NULL,
  unit TEXT NOT NULL,
  metric TEXT NOT NULL,
  value DOUBLE PRECISION,
  status TEXT NOT NULL,
  source_idx INTEGER NOT NULL,
  origin TEXT NOT NULL DEFAULT 'seed',
  flag TEXT NOT NULL DEFAULT 'ok',
  note TEXT,
  updated_by TEXT,
  updated_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (period, unit, metric)
);
CREATE INDEX IF NOT EXISTS cells_period_idx ON cells (period);
CREATE INDEX IF NOT EXISTS cells_unit_metric_idx ON cells (unit, metric);
CREATE INDEX IF NOT EXISTS cells_metric_idx ON cells (metric);
CREATE INDEX IF NOT EXISTS cells_origin_idx ON cells (origin);

CREATE TABLE IF NOT EXISTS periods (
  period TEXT PRIMARY KEY,
  locked INTEGER NOT NULL DEFAULT 0,
  locked_by TEXT,
  locked_at TEXT
);

CREATE TABLE IF NOT EXISTS entry_history (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  period TEXT NOT NULL,
  unit TEXT NOT NULL,
  metric TEXT NOT NULL,
  old_value DOUBLE PRECISION,
  new_value DOUBLE PRECISION,
  old_flag TEXT,
  new_flag TEXT,
  reason TEXT,
  note TEXT,
  changed_by TEXT NOT NULL,
  changed_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS entry_history_lookup_idx ON entry_history (period, unit, metric, id DESC);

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
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at TEXT NOT NULL,
  "user" TEXT NOT NULL,
  role TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS audit_log_at_idx ON audit_log (at DESC);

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
