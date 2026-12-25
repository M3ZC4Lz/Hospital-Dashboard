import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, MIGRATIONS } from './db.mjs';

test('บันทึก migration ทุกตัวเมื่อเปิดฐานข้อมูลใหม่', async () => {
  const db = await openDb(':memory:');
  const rows = db.prepare('SELECT version FROM schema_migrations ORDER BY version').all();
  assert.deepEqual(rows.map((r) => r.version), MIGRATIONS.map((m) => m.version));
});

test('เปิดฐานข้อมูลเดิมซ้ำไม่รัน migration ซ้ำ', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nursing-migrate-'));
  const path = join(dir, 'test.sqlite');
  try {
    const first = await openDb(path);
    const before = first.prepare('SELECT COUNT(*) AS n FROM schema_migrations').get().n;
    first.close();

    const second = await openDb(path);
    const after = second.prepare('SELECT COUNT(*) AS n FROM schema_migrations').get().n;
    second.close();

    assert.equal(after, before);
    assert.equal(after, MIGRATIONS.length);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
