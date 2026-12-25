import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPgDb } from './db-pg.mjs';
import { seed, openDb } from './db.mjs';
import { migrate } from './db.mjs';
import { ensureUsers } from './auth.mjs';
import { handle } from './app.mjs';
import { authHeaders } from './test-auth.mjs';
import dataset from '../../web/src/data/dataset.json' with { type: 'json' };

const url = process.env.TEST_DATABASE_URL;
const canRun = Boolean(url) && /test/i.test(new URL(url).pathname);

// เทสต์ชุดนี้รันเฉพาะเมื่อตั้ง TEST_DATABASE_URL ที่ชี้ฐานข้อมูลชื่อมีคำว่า test
// ใช้ฐานข้อมูลทดสอบที่แยกจากข้อมูลจริง และไม่ลบข้อมูลเดิมใด ๆ
test('PostgreSQL: migrate, seed และ API หลักทำงานได้', { skip: !canRun }, async () => {
  const db = await createPgDb({ connectionString: url, schema: true });
  try {
    await migrate(db);
    await migrate(db);
    await ensureUsers(db);
    await seed(db);
    const health = await handle(db, { method: 'GET', path: '/api/health', query: new URLSearchParams(), headers: {} });
    assert.equal(health.status, 200);
    assert.equal(health.body.cells, dataset.rows.length);
    const headers = await authHeaders(db, 'nurse3');
    const response = await handle(db, { method: 'GET', path: '/api/dataset', query: new URLSearchParams(), headers });
    assert.equal(response.status, 200);
    assert.ok(response.body.rows.length > 0);
  } finally {
    await db.close();
  }
});

// ตรวจว่าเทสต์ SQLite ยังใช้ได้และไม่ขึ้นกับ PostgreSQL
test('SQLite adapter ยังทำงานได้คู่ขนาน', async () => {
  const db = await openDb(':memory:');
  await seed(db);
  const res = await handle(db, { method: 'GET', path: '/api/health', query: new URLSearchParams(), headers: {} });
  assert.equal(res.body.cells, dataset.rows.length);
  db.close();
});
