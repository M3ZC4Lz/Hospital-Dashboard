import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seed } from './db.mjs';
import { handle } from './app.mjs';
import { authHeaders } from './test-auth.mjs';
import dataset from '../../web/src/data/dataset.json' with { type: 'json' };

async function setup() {
  const db = await openDb(':memory:');
  await seed(db);
  return db;
}

const as = async (db, user) => await authHeaders(db, user);
const get = async (db, user, path, search = '') =>
  await handle(db, { method: 'GET', path, query: new URLSearchParams(search), headers: await as(db, user), body: undefined });

test('ตอบ 401 เมื่อไม่มีผู้ใช้', async () => {
  const db = await setup();
  const r = await handle(db, { method: 'GET', path: '/api/units', query: new URLSearchParams(), headers: {}, body: undefined });
  assert.equal(r.status, 401);
});

test('เมตาดาต้าเปิดได้โดยไม่ต้องเข้าสู่ระบบ', async () => {
  const db = await setup();
  const r = await handle(db, { method: 'GET', path: '/api/meta', query: new URLSearchParams(), headers: {}, body: undefined });
  assert.equal(r.status, 200);
  assert.ok(r.body.meta.dataVersion);
});

test('health รายงานจำนวนแถว รุ่นข้อมูล และเวลาเขียนล่าสุด', async () => {
  const db = await setup();
  const r = await handle(db, { method: 'GET', path: '/api/health', query: new URLSearchParams(), headers: {}, body: undefined });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.cells, dataset.rows.length);
  assert.ok(r.body.periods > 100);
  assert.ok(r.body.version);
  assert.ok(r.body.lastWrite);
  assert.equal(typeof r.body.uptimeSec, 'number');
});

test('พยาบาลไม่เห็นตัวชี้วัดหมวดคุณภาพ และ API ปฏิเสธการเรียกตรง', async () => {
  const db = await setup();
  const list = (await get(db, 'nurse1', '/api/metrics')).body.metrics;
  assert.ok(list.every((m) => m.category !== 'quality'));
  const direct = await get(db, 'nurse1', '/api/cells', 'unit=ICU&metric=icu_ir');
  assert.equal(direct.status, 403);
});

test('/api/dataset ส่งตัวชี้วัดหมวดคุณภาพให้ผู้บริหาร (อ่านอย่างเดียว)', async () => {
  const db = await setup();
  const res = await get(db, 'nurse2', '/api/dataset');
  assert.equal(res.status, 200);
  assert.ok(res.body.metrics.some((m) => m.category === 'quality'));
  const ids = new Set(res.body.metrics.map((m) => m.id));
  assert.ok(res.body.rows.every((r) => ids.has(r[2])));
});

test('/api/dataset ยังส่งตัวชี้วัดหมวดคุณภาพให้ผู้รับผิดชอบข้อมูล', async () => {
  const db = await setup();
  const res = await get(db, 'nurse3', '/api/dataset');
  assert.ok(res.body.metrics.some((m) => m.category === 'quality'));
  assert.ok(res.body.rows.some((r) => r[2] === 'icu_ir'));
});

test('ผู้รับผิดชอบข้อมูลเห็นหมวดคุณภาพ', async () => {
  const db = await setup();
  const r = await get(db, 'nurse3', '/api/cells', 'unit=ICU&metric=icu_ir');
  assert.equal(r.status, 200);
});

test('ความขัดแย้งระดับข้อมูลไม่ซ่อนค่าแล้ว', async () => {
  const db = await setup();
  const r = await get(db, 'nurse3', '/api/cells', 'unit=W4&metric=w4_patients&from=2026-09&to=2026-09');
  assert.notEqual(r.body.cells[0].value, null);
  assert.notEqual(r.body.cells[0].status, 'check');
});

test('ยืนยันความขัดแย้งแล้วค่าแสดงได้ และมีบันทึกเหตุการณ์', async () => {
  const db = await setup();
  const key = db.prepare("SELECT key FROM conflicts WHERE check_id = 'ward4-conflict' LIMIT 1").get().key;
  const put = await handle(db, {
    method: 'PUT',
    path: `/api/conflicts/${key}/decision`,
    query: new URLSearchParams(),
    headers: await as(db, `nurse3`),
    body: { status: 'primary', reason: 'ตรวจกับต้นฉบับแล้ว' },
  });
  assert.equal(put.status, 200);
  const cell = await get(db, 'nurse3', '/api/cells', 'unit=W4&metric=w4_patients&from=2026-09&to=2026-09');
  assert.notEqual(cell.body.cells[0].value, null);
  const log = await get(db, 'nurse3', '/api/audit');
  assert.ok(log.body.events.some((e) => e.action === 'conflict.decide'));
});

test('ผู้ที่ไม่ใช่ data ยืนยันความขัดแย้งไม่ได้ และเหตุผลต้องไม่ว่าง', async () => {
  const db = await setup();
  const key = db.prepare('SELECT key FROM conflicts LIMIT 1').get().key;
  const denied = await handle(db, {
    method: 'PUT',
    path: `/api/conflicts/${key}/decision`,
    query: new URLSearchParams(),
    headers: await as(db, 'nurse2'),
    body: { status: 'primary', reason: 'x' },
  });
  assert.equal(denied.status, 403);
  const empty = await handle(db, {
    method: 'PUT',
    path: `/api/conflicts/${key}/decision`,
    query: new URLSearchParams(),
    headers: await as(db, 'nurse3'),
    body: { status: 'primary', reason: '  ' },
  });
  assert.equal(empty.status, 400);
});

test('นำเข้าข้อมูลซ้ำไม่เพิ่มแถว', async () => {
  const db = await setup();
  const before = db.prepare('SELECT COUNT(*) AS n FROM cells').get().n;
  const again = await seed(db);
  assert.equal(again.seeded, false);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM cells').get().n, before);
});

test('มอบหมายผู้ติดตามได้ และส่งไปกับ dataset/conflicts', async () => {
  const db = await setup();
  const key = db.prepare("SELECT key FROM conflicts WHERE severity = 'high' LIMIT 1").get().key;
  const res = await handle(db, {
    method: 'PUT',
    path: `/api/conflicts/${encodeURIComponent(key)}/task`,
    query: new URLSearchParams(),
    headers: await as(db, 'nurse3'),
    body: { owner: 'nurse3', dueAt: '2026-12-09', note: 'ติดตามหน่วยไตเทียม' },
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.owner, 'nurse3');

  const dataset = (await get(db, 'nurse3', '/api/dataset')).body;
  assert.equal(dataset.tasks[key].dueAt, '2026-12-09');

  const conflicts = (await get(db, 'nurse3', '/api/conflicts')).body.conflicts;
  const item = conflicts.find((c) => c.key === key);
  assert.equal(item.task.owner, 'nurse3');
  assert.equal(item.task.note, 'ติดตามหน่วยไตเทียม');

  const log = (await get(db, 'nurse3', '/api/audit')).body.events;
  assert.ok(log.some((e) => e.action === 'conflict.assign'));
});

test('ผู้บริหารมอบหมายไม่ได้ และต้องมีชื่อผู้รับผิดชอบ', async () => {
  const db = await setup();
  const key = db.prepare('SELECT key FROM conflicts LIMIT 1').get().key;
  const denied = await handle(db, {
    method: 'PUT',
    path: `/api/conflicts/${encodeURIComponent(key)}/task`,
    query: new URLSearchParams(),
    headers: await as(db, 'nurse2'),
    body: { owner: 'x' },
  });
  assert.equal(denied.status, 403);

  const empty = await handle(db, {
    method: 'PUT',
    path: `/api/conflicts/${encodeURIComponent(key)}/task`,
    query: new URLSearchParams(),
    headers: await as(db, 'nurse3'),
    body: { owner: '   ' },
  });
  assert.equal(empty.status, 400);

  const badDue = await handle(db, {
    method: 'PUT',
    path: `/api/conflicts/${encodeURIComponent(key)}/task`,
    query: new URLSearchParams(),
    headers: await as(db, 'nurse3'),
    body: { owner: 'nurse3', dueAt: '09/12/2026' },
  });
  assert.equal(badDue.status, 400);
});

test('ยกเลิกงานที่มอบหมายแล้วหายจาก dataset', async () => {
  const db = await setup();
  const key = db.prepare('SELECT key FROM conflicts LIMIT 1').get().key;
  handle(db, {
    method: 'PUT',
    path: `/api/conflicts/${encodeURIComponent(key)}/task`,
    query: new URLSearchParams(),
    headers: await as(db, 'nurse3'),
    body: { owner: 'nurse3' },
  });
  const removed = await handle(db, {
    method: 'DELETE',
    path: `/api/conflicts/${encodeURIComponent(key)}/task`,
    query: new URLSearchParams(),
    headers: await as(db, 'nurse3'),
    body: undefined,
  });
  assert.equal(removed.status, 200);
  assert.equal((await get(db, 'nurse3', '/api/dataset')).body.tasks[key], undefined);
});

test('/api/dataset อัปเดต coverageEnd และ monthsCovered ตามปีล่าสุด ไม่ hardcode 2026', async () => {
  const db = await setup();
  db.prepare(
    "INSERT INTO cells (period, unit, metric, value, status, source_idx, origin, flag, version) VALUES ('2027-01', 'W5', 'new_admit', 50, 'ok', 0, 'web', 'ok', 1)",
  ).run();
  const res = await get(db, 'nurse3', '/api/dataset');
  assert.equal(res.status, 200);
  assert.equal(res.body.meta.coverageEnd, '2027-01');
  assert.equal(res.body.meta.monthsCovered, 1);
});

test('/api/dataset รองรับ ETag และคืน 304 เมื่อข้อมูลยังไม่เปลี่ยน', async () => {
  const db = await setup();
  const first = await get(db, 'nurse3', '/api/dataset');
  assert.equal(first.status, 200);
  const etag = first.headers?.etag;
  assert.ok(etag);

  const notModified = await handle(db, {
    method: 'GET',
    path: '/api/dataset',
    query: new URLSearchParams(),
    headers: { ...(await as(db, 'nurse3')), 'if-none-match': etag },
    body: undefined,
  });
  assert.equal(notModified.status, 304);
});
