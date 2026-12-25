import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seed } from './db.mjs';
import { handle } from './app.mjs';
import { authHeaders } from './test-auth.mjs';

async function setup() {
  const db = await openDb(':memory:');
  await seed(db);
  return db;
}

const as = async (db, user) => await authHeaders(db, user);
const get = async (db, user, path, search = '') =>
  await handle(db, { method: 'GET', path, query: new URLSearchParams(search), headers: await as(db, user), body: undefined });
const put = async (db, user, body) =>
  await handle(db, {
    method: 'PUT',
    path: '/api/entries',
    query: new URLSearchParams(),
    headers: await as(db, user),
    body,
  });

test('records filter by unit and period', async () => {
  const db = await setup();
  const res = await get(db, 'nurse3', '/api/records', 'unit=W5&from=2026-10&to=2026-10&limit=200');
  assert.equal(res.status, 200);
  assert.ok(res.body.records.length > 0);
  assert.ok(res.body.records.every((r) => r.unit === 'W5' && r.period === '2026-10'));
});

test('nurse does not see quality metrics in records', async () => {
  const db = await setup();
  const res = await get(db, 'nurse1', '/api/records', 'limit=5000');
  assert.equal(res.status, 200);
  assert.ok(res.body.records.every((r) => r.metric !== 'icu_ir'));
});

test('exec sees quality metrics in records', async () => {
  const db = await setup();
  const res = await get(db, 'nurse2', '/api/records', 'unit=ICU&metric=icu_ir&limit=50');
  assert.equal(res.status, 200);
  assert.ok(res.body.records.length > 0);
});

test('informational conflict still shows seed value; web entry overrides', async () => {
  const db = await setup();
  const seedRow = await get(db, 'nurse3', '/api/records', 'unit=W4&metric=w4_patients&from=2026-09&to=2026-09');
  assert.notEqual(seedRow.body.records[0].value, null);
  assert.equal(seedRow.body.records[0].status, 'ok');

  const saved = await put(db, 'nurse3', {
    period: '2026-09',
    unit: 'W4',
    confirmWarnings: true,
    values: [{ metric: 'w4_patients', value: 103, flag: 'ok', version: seedRow.body.records[0].version }],
  });
  assert.equal(saved.status, 200);

  const web = await get(db, 'nurse3', '/api/records', 'unit=W4&metric=w4_patients&from=2026-09&to=2026-09&origin=web');
  assert.equal(web.body.records[0].value, 103);
  assert.equal(web.body.records[0].status, 'ok');
});

test('records paginate with total count', async () => {
  const db = await setup();
  const first = await get(db, 'nurse3', '/api/records', 'from=2026-10&to=2026-10&limit=5&offset=0');
  const second = await get(db, 'nurse3', '/api/records', 'from=2026-10&to=2026-10&limit=5&offset=5');
  assert.equal(first.status, 200);
  assert.equal(first.body.records.length, 5);
  assert.ok(first.body.total > 5);
  assert.notDeepEqual(first.body.records[0], second.body.records[0]);
});
