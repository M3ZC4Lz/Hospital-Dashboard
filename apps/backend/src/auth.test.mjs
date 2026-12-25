import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seed } from './db.mjs';
import { handle } from './app.mjs';
import { passwordFor } from './auth.mjs';

async function setup() {
  const db = await openDb(':memory:');
  await seed(db);
  return db;
}

const call = async (db, { method = 'GET', path, headers = {}, body, ip }) =>
  await handle(db, { method, path, query: new URLSearchParams(), headers, body, ip });

async function signIn(db, user, password = passwordFor(user), ip) {
  return await call(db, { method: 'POST', path: '/api/login', body: { user, password }, ip });
}

test('ล็อกอินถูกต้องได้คุกกี้ที่ป้องกันการอ่านด้วยสคริปต์', async () => {
  const db = await setup();
  const res = await signIn(db, 'nurse3');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.user, { user: 'nurse3', role: 'data' });
  const cookie = String(res.headers['set-cookie']);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, /Path=\//);
  assert.match(cookie, /Max-Age=\d+/);
});

test('รหัสผ่านผิดได้ 401 และไม่สร้างเซสชัน', async () => {
  const db = await setup();
  const res = await signIn(db, 'nurse1', 'not-the-password');
  assert.equal(res.status, 401);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 0);
});

test('หัวข้อ x-pilot-user ปลอมใช้ไม่ได้', async () => {
  const db = await setup();
  const res = await call(db, {
    path: '/api/units',
    headers: { 'x-pilot-user': 'nurse3' },
  });
  assert.equal(res.status, 401);
});

test('เซสชันใช้ได้กับทุกเส้นทางและผูกสิทธิ์จากเซิร์ฟเวอร์', async () => {
  const db = await setup();
  const auth = await signIn(db, 'nurse2');
  const cookie = String(auth.headers['set-cookie']).split(';')[0];
  const session = await call(db, { path: '/api/session', headers: { cookie } });
  assert.equal(session.status, 200);
  assert.equal(session.body.user.role, 'exec');

  const denied = await call(db, {
    method: 'PUT',
    path: '/api/entries',
    headers: { cookie },
    body: { period: '2026-10', unit: 'W5', values: [{ metric: 'new_admit', value: 10, flag: 'ok' }] },
  });
  assert.equal(denied.status, 403);
});

test('ออกจากระบบแล้วคุกกี้เดิมใช้ไม่ได้', async () => {
  const db = await setup();
  const auth = await signIn(db, 'nurse1');
  const cookie = String(auth.headers['set-cookie']).split(';')[0];
  const out = await call(db, { method: 'POST', path: '/api/logout', headers: { cookie } });
  assert.equal(out.status, 200);

  const after = await call(db, { path: '/api/session', headers: { cookie } });
  assert.equal(after.status, 401);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 0);
});

test('พยายามล็อกอินซ้ำเกินกำหนดได้ 429 พร้อม Retry-After', async () => {
  const db = await setup();
  const ip = '203.0.113.7';
  for (let i = 0; i < 8; i += 1) {
    assert.equal((await signIn(db, 'nurse1', 'wrong', ip)).status, 401);
  }
  const blocked = await signIn(db, 'nurse1', 'wrong', ip);
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers['retry-after']) > 0);
});
