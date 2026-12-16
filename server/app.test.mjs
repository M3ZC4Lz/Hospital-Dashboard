import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seed } from './db.mjs';
import { handle } from './app.mjs';
import { authHeaders } from './test-auth.mjs';

function setup() {
  const db = openDb(':memory:');
  seed(db);
  return db;
}

const as = (db, user) => authHeaders(db, user);
const get = (db, user, path, search = '') =>
  handle(db, { method: 'GET', path, query: new URLSearchParams(search), headers: as(db, user), body: undefined });

test('ตอบ 401 เมื่อไม่มีผู้ใช้', () => {
  const db = setup();
  const r = handle(db, { method: 'GET', path: '/api/units', query: new URLSearchParams(), headers: {}, body: undefined });
  assert.equal(r.status, 401);
});

test('เมตาดาต้าเปิดได้โดยไม่ต้องเข้าสู่ระบบ', () => {
  const db = setup();
  const r = handle(db, { method: 'GET', path: '/api/meta', query: new URLSearchParams(), headers: {}, body: undefined });
  assert.equal(r.status, 200);
  assert.ok(r.body.meta.dataVersion);
});

test('health รายงานจำนวนแถว รุ่นข้อมูล และเวลาเขียนล่าสุด', () => {
  const db = setup();
  const r = handle(db, { method: 'GET', path: '/api/health', query: new URLSearchParams(), headers: {}, body: undefined });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.cells, 1964);
  assert.ok(r.body.periods > 100);
  assert.ok(r.body.version);
  assert.ok(r.body.lastWrite);
  assert.equal(typeof r.body.uptimeSec, 'number');
});

test('พยาบาลไม่เห็นตัวชี้วัดหมวดคุณภาพ และ API ปฏิเสธการเรียกตรง', () => {
  const db = setup();
  const list = get(db, 'pilot-nurse', '/api/metrics').body.metrics;
  assert.ok(list.every((m) => m.category !== 'quality'));
  const direct = get(db, 'pilot-nurse', '/api/cells', 'unit=ICU&metric=icu_ir');
  assert.equal(direct.status, 403);
});

test('/api/dataset ส่งตัวชี้วัดหมวดคุณภาพให้ผู้บริหาร (อ่านอย่างเดียว)', () => {
  const db = setup();
  const res = get(db, 'pilot-exec', '/api/dataset');
  assert.equal(res.status, 200);
  assert.ok(res.body.metrics.some((m) => m.category === 'quality'));
  const ids = new Set(res.body.metrics.map((m) => m.id));
  assert.ok(res.body.rows.every((r) => ids.has(r[2])));
});

test('/api/dataset ยังส่งตัวชี้วัดหมวดคุณภาพให้ผู้รับผิดชอบข้อมูล', () => {
  const db = setup();
  const res = get(db, 'pilot-data', '/api/dataset');
  assert.ok(res.body.metrics.some((m) => m.category === 'quality'));
  assert.ok(res.body.rows.some((r) => r[2] === 'icu_ir'));
});

test('ผู้รับผิดชอบข้อมูลเห็นหมวดคุณภาพ', () => {
  const db = setup();
  const r = get(db, 'pilot-data', '/api/cells', 'unit=ICU&metric=icu_ir');
  assert.equal(r.status, 200);
});

test('ความขัดแย้งระดับข้อมูลไม่ซ่อนค่าแล้ว', () => {
  const db = setup();
  const r = get(db, 'pilot-data', '/api/cells', 'unit=W4&metric=w4_patients&from=2026-09&to=2026-09');
  assert.notEqual(r.body.cells[0].value, null);
  assert.notEqual(r.body.cells[0].status, 'check');
});

test('ยืนยันความขัดแย้งแล้วค่าแสดงได้ และมีบันทึกเหตุการณ์', () => {
  const db = setup();
  const key = db.prepare("SELECT key FROM conflicts WHERE check_id = 'ward4-conflict' LIMIT 1").get().key;
  const put = handle(db, {
    method: 'PUT',
    path: `/api/conflicts/${key}/decision`,
    query: new URLSearchParams(),
    headers: as(db, `pilot-data`),
    body: { status: 'primary', reason: 'ตรวจกับต้นฉบับแล้ว' },
  });
  assert.equal(put.status, 200);
  const cell = get(db, 'pilot-data', '/api/cells', 'unit=W4&metric=w4_patients&from=2026-09&to=2026-09');
  assert.notEqual(cell.body.cells[0].value, null);
  const log = get(db, 'pilot-data', '/api/audit');
  assert.ok(log.body.events.some((e) => e.action === 'conflict.decide'));
});

test('ผู้ที่ไม่ใช่ data ยืนยันความขัดแย้งไม่ได้ และเหตุผลต้องไม่ว่าง', () => {
  const db = setup();
  const key = db.prepare('SELECT key FROM conflicts LIMIT 1').get().key;
  const denied = handle(db, {
    method: 'PUT',
    path: `/api/conflicts/${key}/decision`,
    query: new URLSearchParams(),
    headers: as(db, 'pilot-exec'),
    body: { status: 'primary', reason: 'x' },
  });
  assert.equal(denied.status, 403);
  const empty = handle(db, {
    method: 'PUT',
    path: `/api/conflicts/${key}/decision`,
    query: new URLSearchParams(),
    headers: as(db, 'pilot-data'),
    body: { status: 'primary', reason: '  ' },
  });
  assert.equal(empty.status, 400);
});

test('นำเข้าข้อมูลซ้ำไม่เพิ่มแถว', () => {
  const db = setup();
  const before = db.prepare('SELECT COUNT(*) AS n FROM cells').get().n;
  const again = seed(db);
  assert.equal(again.seeded, false);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM cells').get().n, before);
});

test('มอบหมายผู้ติดตามได้ และส่งไปกับ dataset/conflicts', () => {
  const db = setup();
  const key = db.prepare("SELECT key FROM conflicts WHERE severity = 'high' LIMIT 1").get().key;
  const res = handle(db, {
    method: 'PUT',
    path: `/api/conflicts/${encodeURIComponent(key)}/task`,
    query: new URLSearchParams(),
    headers: as(db, 'pilot-data'),
    body: { owner: 'pilot-data', dueAt: '2026-12-09', note: 'ติดตามหน่วยไตเทียม' },
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.owner, 'pilot-data');

  const dataset = get(db, 'pilot-data', '/api/dataset').body;
  assert.equal(dataset.tasks[key].dueAt, '2026-12-09');

  const conflicts = get(db, 'pilot-data', '/api/conflicts').body.conflicts;
  const item = conflicts.find((c) => c.key === key);
  assert.equal(item.task.owner, 'pilot-data');
  assert.equal(item.task.note, 'ติดตามหน่วยไตเทียม');

  const log = get(db, 'pilot-data', '/api/audit').body.events;
  assert.ok(log.some((e) => e.action === 'conflict.assign'));
});

test('ผู้บริหารมอบหมายไม่ได้ และต้องมีชื่อผู้รับผิดชอบ', () => {
  const db = setup();
  const key = db.prepare('SELECT key FROM conflicts LIMIT 1').get().key;
  const denied = handle(db, {
    method: 'PUT',
    path: `/api/conflicts/${encodeURIComponent(key)}/task`,
    query: new URLSearchParams(),
    headers: as(db, 'pilot-exec'),
    body: { owner: 'x' },
  });
  assert.equal(denied.status, 403);

  const empty = handle(db, {
    method: 'PUT',
    path: `/api/conflicts/${encodeURIComponent(key)}/task`,
    query: new URLSearchParams(),
    headers: as(db, 'pilot-data'),
    body: { owner: '   ' },
  });
  assert.equal(empty.status, 400);

  const badDue = handle(db, {
    method: 'PUT',
    path: `/api/conflicts/${encodeURIComponent(key)}/task`,
    query: new URLSearchParams(),
    headers: as(db, 'pilot-data'),
    body: { owner: 'pilot-data', dueAt: '09/12/2026' },
  });
  assert.equal(badDue.status, 400);
});

test('ยกเลิกงานที่มอบหมายแล้วหายจาก dataset', () => {
  const db = setup();
  const key = db.prepare('SELECT key FROM conflicts LIMIT 1').get().key;
  handle(db, {
    method: 'PUT',
    path: `/api/conflicts/${encodeURIComponent(key)}/task`,
    query: new URLSearchParams(),
    headers: as(db, 'pilot-data'),
    body: { owner: 'pilot-data' },
  });
  const removed = handle(db, {
    method: 'DELETE',
    path: `/api/conflicts/${encodeURIComponent(key)}/task`,
    query: new URLSearchParams(),
    headers: as(db, 'pilot-data'),
    body: undefined,
  });
  assert.equal(removed.status, 200);
  assert.equal(get(db, 'pilot-data', '/api/dataset').body.tasks[key], undefined);
});

test('/api/dataset อัปเดต coverageEnd และ monthsCovered ตามปีล่าสุด ไม่ hardcode 2026', () => {
  const db = setup();
  db.prepare(
    "INSERT INTO cells (period, unit, metric, value, status, source_idx, origin, flag, version) VALUES ('2027-01', 'W5', 'new_admit', 50, 'ok', 0, 'web', 'ok', 1)",
  ).run();
  const res = get(db, 'pilot-data', '/api/dataset');
  assert.equal(res.status, 200);
  assert.equal(res.body.meta.coverageEnd, '2027-01');
  assert.equal(res.body.meta.monthsCovered, 1);
});

test('/api/workbook ต้องล็อกอินก่อน และคืนสำเนาชีต Excel ได้', () => {
  const db = setup();
  const unauth = handle(db, {
    method: 'GET',
    path: '/api/workbook',
    query: new URLSearchParams(),
    headers: {},
    body: undefined,
  });
  assert.equal(unauth.status, 401);

  const okRes = get(db, 'pilot-nurse', '/api/workbook');
  assert.equal(okRes.status, 200);
  assert.ok(Array.isArray(okRes.body.sheets));
  assert.ok(okRes.body.sheets.length > 0);
});

test('/api/dataset รองรับ ETag และคืน 304 เมื่อข้อมูลยังไม่เปลี่ยน', () => {
  const db = setup();
  const first = get(db, 'pilot-data', '/api/dataset');
  assert.equal(first.status, 200);
  const etag = first.headers?.etag;
  assert.ok(etag);

  const notModified = handle(db, {
    method: 'GET',
    path: '/api/dataset',
    query: new URLSearchParams(),
    headers: { ...as(db, 'pilot-data'), 'if-none-match': etag },
    body: undefined,
  });
  assert.equal(notModified.status, 304);
});
