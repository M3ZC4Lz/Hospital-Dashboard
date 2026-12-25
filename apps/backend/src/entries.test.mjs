import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seed, WEB_SOURCE_IDX } from './db.mjs';
import { handle } from './app.mjs';
import { authHeaders } from './test-auth.mjs';
import dataset from '../../web/src/data/dataset.json' with { type: 'json' };

async function setup(opts) {
  const db = await openDb(':memory:');
  await seed(db, opts);
  return db;
}

const as = async (db, user) => await authHeaders(db, user);
const get = async (db, user, path, search = '') =>
  await handle(db, { method: 'GET', path, query: new URLSearchParams(search), headers: await as(db, user), body: undefined });

/** version ปัจจุบันของเซลล์ (undefined = ยังไม่มีแถว) */
const versionOf = async (db, period, unit, metric) =>
  (await get(db, 'nurse3', '/api/entries', `period=${period}&unit=${unit}`)).body.values.find(
    (v) => v.metric === metric,
  )?.version;

test('schema has web-entry columns on cells', async () => {
  const db = await setup();
  const cols = db.prepare('PRAGMA table_info(cells)').all().map((c) => c.name);
  for (const name of ['origin', 'flag', 'note', 'updated_by', 'updated_at', 'version']) {
    assert.ok(cols.includes(name), `missing ${name}`);
  }
});

test('reseed keeps rows entered on the web', async () => {
  const db = await setup();
  db.prepare(
    `INSERT INTO cells (period, unit, metric, value, status, source_idx, origin, flag, updated_by, updated_at)
     VALUES ('2026-11', 'W5', 'new_admit', 123, 'ok', ${WEB_SOURCE_IDX}, 'web', 'ok', 'nurse1', '2026-11-30')`,
  ).run();
  await seed(db, { force: true, data: { ...dataset, meta: { ...dataset.meta, dataVersion: 'v-test' } } });
  const row = db
    .prepare("SELECT value, origin FROM cells WHERE period = '2026-11' AND unit = 'W5' AND metric = 'new_admit'")
    .get();
  assert.equal(row.value, 123);
  assert.equal(row.origin, 'web');
});

test('/api/dataset returns cells in row tuple shape and includes web rows', async () => {
  const db = await setup();
  db.prepare(
    `INSERT INTO cells (period, unit, metric, value, status, source_idx, origin, flag, updated_by, updated_at)
     VALUES ('2026-11', 'W5', 'new_admit', 123, 'ok', ${WEB_SOURCE_IDX}, 'web', 'ok', 'nurse1', '2026-11-30')`,
  ).run();
  const res = await get(db, 'nurse3', '/api/dataset');
  assert.equal(res.status, 200);
  assert.ok(Array.isArray(res.body.rows));
  const row = res.body.rows.find((r) => r[0] === '2026-11' && r[1] === 'W5' && r[2] === 'new_admit');
  assert.deepEqual(row, ['2026-11', 'W5', 'new_admit', 123, 'ok', WEB_SOURCE_IDX]);
  assert.ok(res.body.meta.dataVersion);
  assert.ok(res.body.updatedAt);
});

test('/api/periods includes months that exist only in web entries', async () => {
  const db = await setup();
  db.prepare(
    `INSERT INTO cells (period, unit, metric, value, status, source_idx, origin, flag, updated_by, updated_at)
     VALUES ('2026-11', 'W5', 'new_admit', 123, 'ok', ${WEB_SOURCE_IDX}, 'web', 'ok', 'nurse1', '2026-11-30')`,
  ).run();
  const res = await get(db, 'nurse3', '/api/periods');
  assert.equal(res.status, 200);
  assert.ok(res.body.periods.some((p) => p.period === '2026-11' && p.locked === 0));
});

const put = async (db, user, path, body) =>
  await handle(db, {
    method: 'PUT',
    path,
    query: new URLSearchParams(),
    headers: await as(db, user),
    body,
  });

test('validation rejects negative count and percent over 100', async () => {
  const { validateEntry } = await import('./entry-rules.mjs');
  const mCount = { id: 'x', unit: 'คน', agg: 'sum' };
  const mPct = { id: 'y', unit: '%', agg: 'rate' };
  assert.equal(validateEntry({ metric: mCount, value: -1, flag: 'ok' }).errors[0].code, 'negative');
  assert.equal(validateEntry({ metric: mPct, value: 101, flag: 'ok' }).errors[0].code, 'range');
});

test('validation warns when zero follows a positive value', async () => {
  const { validateEntry } = await import('./entry-rules.mjs');
  const m = { id: 'x', unit: 'คน', agg: 'sum' };
  const out = validateEntry({ metric: m, value: 0, flag: 'ok', previous: 10 });
  assert.equal(out.warnings[0].code, 'zero_after_positive');
});

test('PUT is a partial upsert and leaves other cells unchanged', async () => {
  const db = await setup();
  const before = (await get(db, 'nurse3', '/api/entries', 'period=2026-10&unit=W5')).body.values;
  const target = before.find((v) => v.metric === 'new_admit');
  const res = await put(db, 'nurse3', '/api/entries', {
    period: '2026-10',
    unit: 'W5',
    values: [{ metric: 'new_admit', value: 91, flag: 'ok', version: target.version }],
  });
  assert.equal(res.status, 200);
  const after = (await get(db, 'nurse3', '/api/entries', 'period=2026-10&unit=W5')).body.values;
  assert.equal(after.length, before.length);
  assert.equal(after.find((v) => v.metric === 'new_admit').value, 91);
  assert.notEqual(target.value, 91);
});

test('warnings block save until confirmed', async () => {
  const db = await setup();
  const version = await versionOf(db, '2026-10', 'W5', 'new_admit');
  const blocked = await put(db, 'nurse3', '/api/entries', {
    period: '2026-10',
    unit: 'W5',
    values: [{ metric: 'new_admit', value: 0, flag: 'ok', version }],
  });
  assert.equal(blocked.status, 409);
  assert.ok(blocked.body.warnings.length > 0);
  const saved = await put(db, 'nurse3', '/api/entries', {
    period: '2026-10',
    unit: 'W5',
    confirmWarnings: true,
    values: [{ metric: 'new_admit', value: 0, flag: 'ok', version }],
  });
  assert.equal(saved.status, 200);
});

test('stale version is rejected with 409 and keeps the newer value', async () => {
  const db = await setup();
  const before = (await get(db, 'nurse3', '/api/entries', 'period=2026-10&unit=W5')).body.values.find(
    (v) => v.metric === 'new_admit',
  );
  const first = await put(db, 'nurse3', '/api/entries', {
    period: '2026-10',
    unit: 'W5',
    confirmWarnings: true,
    values: [{ metric: 'new_admit', value: 77, flag: 'ok', version: before.version }],
  });
  assert.equal(first.status, 200);

  const stale = await put(db, 'nurse3', '/api/entries', {
    period: '2026-10',
    unit: 'W5',
    confirmWarnings: true,
    values: [{ metric: 'new_admit', value: 55, flag: 'ok', version: before.version }],
  });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.conflicts[0].reason, 'stale');
  assert.equal(stale.body.conflicts[0].metric, 'new_admit');
  assert.equal(stale.body.conflicts[0].expected, before.version);
  assert.equal(stale.body.conflicts[0].current, before.version + 1);
  assert.equal(stale.body.conflicts[0].value, 77);

  const after = (await get(db, 'nurse3', '/api/entries', 'period=2026-10&unit=W5')).body.values.find(
    (v) => v.metric === 'new_admit',
  );
  assert.equal(after.value, 77);
});

test('existing cells reject writes without a version', async () => {
  const db = await setup();
  const before = (await get(db, 'nurse3', '/api/entries', 'period=2026-10&unit=W5')).body.values.find(
    (v) => v.metric === 'new_admit',
  );
  const res = await put(db, 'nurse3', '/api/entries', {
    period: '2026-10',
    unit: 'W5',
    confirmWarnings: true,
    values: [{ metric: 'new_admit', value: 88, flag: 'ok' }],
  });
  assert.equal(res.status, 409);
  assert.equal(res.body.conflicts[0].reason, 'version_required');
  assert.equal(res.body.conflicts[0].current, before.version);
  assert.match(res.body.error, /version/);

  const after = (await get(db, 'nurse3', '/api/entries', 'period=2026-10&unit=W5')).body.values.find(
    (v) => v.metric === 'new_admit',
  );
  assert.equal(after.value, before.value);
});

test('new cells still save without a version', async () => {
  const db = await setup();
  const res = await put(db, 'nurse3', '/api/entries', {
    period: '2026-11',
    unit: 'W5',
    confirmWarnings: true,
    values: [{ metric: 'new_admit', value: 88, flag: 'ok' }],
  });
  assert.equal(res.status, 200);
  const saved = (await get(db, 'nurse3', '/api/entries', 'period=2026-11&unit=W5')).body.values.find(
    (v) => v.metric === 'new_admit',
  );
  assert.equal(saved.value, 88);
});

test('web entry overrides a pending conflict and records a decision', async () => {
  const db = await setup();
  const conflict = db
    .prepare("SELECT key, unit, metric, period FROM conflicts WHERE unit IS NOT NULL LIMIT 1")
    .get();
  const version = await versionOf(db, conflict.period, conflict.unit, conflict.metric);
  const res = await put(db, 'nurse3', '/api/entries', {
    period: conflict.period,
    unit: conflict.unit,
    confirmWarnings: true,
    values: [{ metric: conflict.metric, value: 103, flag: 'ok', version }],
  });
  assert.equal(res.status, 200);
  const decision = db.prepare('SELECT status, reviewer FROM decisions WHERE key = ?').get(conflict.key);
  assert.equal(decision.status, 'primary');
  const cell = await get(db, 'nurse3', '/api/cells', `unit=${conflict.unit}&metric=${conflict.metric}&from=${conflict.period}&to=${conflict.period}`);
  assert.notEqual(cell.body.cells[0].value, null);
});

test('history records old and new values with reason', async () => {
  const db = await setup();
  await put(db, 'nurse3', '/api/entries', {
    period: '2026-10',
    unit: 'W5',
    reason: 'แก้ตามเอกสารต้นฉบับ',
    values: [{ metric: 'new_admit', value: 92, flag: 'ok', version: await versionOf(db, '2026-10', 'W5', 'new_admit') }],
  });
  const res = await get(db, 'nurse3', '/api/entries/history', 'period=2026-10&unit=W5&metric=new_admit');
  assert.equal(res.status, 200);
  assert.equal(res.body.history[0].newValue, 92);
  assert.equal(res.body.history[0].reason, 'แก้ตามเอกสารต้นฉบับ');
});

test('nurse edit window is current and previous month only', async () => {
  const { canEditPeriod } = await import('./entry-rules.mjs');
  const today = new Date('2026-11-30T00:00:00Z');
  assert.equal(canEditPeriod({ role: 'nurse', period: '2026-11', today }).ok, true);
  assert.equal(canEditPeriod({ role: 'nurse', period: '2026-10', today }).ok, true);
  assert.equal(canEditPeriod({ role: 'nurse', period: '2026-09', today }).ok, false);
  assert.equal(canEditPeriod({ role: 'nurse', period: '2026-12', today }).ok, false);
  assert.equal(canEditPeriod({ role: 'data', period: '2026-01', today }).ok, true);
  assert.equal(canEditPeriod({ role: 'data', period: '2027-01', today }).ok, true);
});

test('data can open a new year by saving and the period is created immediately', async () => {
  const db = await setup();
  const res = await put(db, 'nurse3', '/api/entries', {
    period: '2027-01',
    unit: 'W5',
    values: [
      { metric: 'new_admit', value: 12, flag: 'ok' },
      { metric: 'discharge', value: 9, flag: 'ok' },
    ],
  });
  assert.equal(res.status, 200);
  // สร้างแถวเฉพาะตัวชี้วัดที่กรอก
  const rows = db.prepare("SELECT metric FROM cells WHERE period = '2027-01' AND unit = 'W5'").all();
  assert.deepEqual(rows.map((r) => r.metric).sort(), ['discharge', 'new_admit']);
  // งวดใหม่ปรากฏในรายการงวดทันที
  const periods = await get(db, 'nurse3', '/api/periods');
  assert.ok(periods.body.periods.some((p) => p.period === '2027-01' && p.locked === 0));
  const lockRow = db.prepare("SELECT locked FROM periods WHERE period = '2027-01'").get();
  assert.equal(lockRow.locked, 0);
  // ค่าเริ่มต้นของ /api/records ใช้ปีล่าสุด (ปีใหม่)
  const records = await get(db, 'nurse3', '/api/records');
  assert.equal(records.status, 200);
  assert.ok(records.body.records.some((r) => r.period === '2027-01'));
});

test('nurse still cannot save a future year', async () => {
  const db = await setup();
  const res = await put(db, 'nurse1', '/api/entries', {
    period: '2027-01',
    unit: 'W5',
    values: [{ metric: 'new_admit', value: 1, flag: 'ok' }],
  });
  assert.equal(res.status, 403);
});

test('nurse cannot edit a backdated period', async () => {
  const db = await setup();
  const res = await put(db, 'nurse1', '/api/entries', {
    period: '2026-08',
    unit: 'W5',
    values: [{ metric: 'new_admit', value: 1, flag: 'ok' }],
  });
  assert.equal(res.status, 403);
});

test('locked period blocks nurse but data can edit with a reason', async () => {
  const db = await setup();
  const lock = await handle(db, {
    method: 'POST',
    path: '/api/periods/2026-10/lock',
    query: new URLSearchParams(),
    headers: await as(db, 'nurse3'),
    body: {},
  });
  assert.equal(lock.status, 200);
  const nurse = await put(db, 'nurse1', '/api/entries', {
    period: '2026-10',
    unit: 'W5',
    values: [{ metric: 'new_admit', value: 90, flag: 'ok' }],
  });
  assert.equal(nurse.status, 403);
  const version = await versionOf(db, '2026-10', 'W5', 'new_admit');
  const noReason = await put(db, 'nurse3', '/api/entries', {
    period: '2026-10',
    unit: 'W5',
    values: [{ metric: 'new_admit', value: 90, flag: 'ok', version }],
  });
  assert.equal(noReason.status, 400);
  const ok = await put(db, 'nurse3', '/api/entries', {
    period: '2026-10',
    unit: 'W5',
    reason: 'แก้หลังปิดงวดตามเอกสาร',
    values: [{ metric: 'new_admit', value: 90, flag: 'ok', version }],
  });
  assert.equal(ok.status, 200);
  const audit = await get(db, 'nurse3', '/api/audit');
  assert.ok(audit.body.events.some((e) => e.action === 'period.lock'));
});
