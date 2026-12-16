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
const put = (db, user, body) =>
  handle(db, {
    method: 'PUT',
    path: '/api/entries',
    query: new URLSearchParams(),
    headers: as(db, user),
    body,
  });

test('records filter by unit and period', () => {
  const db = setup();
  const res = get(db, 'pilot-data', '/api/records', 'unit=W5&from=2026-10&to=2026-10&limit=200');
  assert.equal(res.status, 200);
  assert.ok(res.body.records.length > 0);
  assert.ok(res.body.records.every((r) => r.unit === 'W5' && r.period === '2026-10'));
});

test('nurse does not see quality metrics in records', () => {
  const db = setup();
  const res = get(db, 'pilot-nurse', '/api/records', 'limit=5000');
  assert.equal(res.status, 200);
  assert.ok(res.body.records.every((r) => r.metric !== 'icu_ir'));
});

test('exec sees quality metrics in records', () => {
  const db = setup();
  const res = get(db, 'pilot-exec', '/api/records', 'unit=ICU&metric=icu_ir&limit=50');
  assert.equal(res.status, 200);
  assert.ok(res.body.records.length > 0);
});

test('informational conflict still shows seed value; web entry overrides', () => {
  const db = setup();
  const seedRow = get(db, 'pilot-data', '/api/records', 'unit=W4&metric=w4_patients&from=2026-09&to=2026-09');
  assert.notEqual(seedRow.body.records[0].value, null);
  assert.equal(seedRow.body.records[0].status, 'ok');

  const saved = put(db, 'pilot-data', {
    period: '2026-09',
    unit: 'W4',
    confirmWarnings: true,
    values: [{ metric: 'w4_patients', value: 103, flag: 'ok', version: seedRow.body.records[0].version }],
  });
  assert.equal(saved.status, 200);

  const web = get(db, 'pilot-data', '/api/records', 'unit=W4&metric=w4_patients&from=2026-09&to=2026-09&origin=web');
  assert.equal(web.body.records[0].value, 103);
  assert.equal(web.body.records[0].status, 'ok');
});

test('records paginate with total count', () => {
  const db = setup();
  const first = get(db, 'pilot-data', '/api/records', 'from=2026-10&to=2026-10&limit=5&offset=0');
  const second = get(db, 'pilot-data', '/api/records', 'from=2026-10&to=2026-10&limit=5&offset=5');
  assert.equal(first.status, 200);
  assert.equal(first.body.records.length, 5);
  assert.ok(first.body.total > 5);
  assert.notDeepEqual(first.body.records[0], second.body.records[0]);
});
