import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seed } from './db.mjs';
import { handle } from './app.mjs';
import { passwordFor } from './auth.mjs';
import { authHeaders } from './test-auth.mjs';

async function setup() {
  const db = await openDb(':memory:');
  await seed(db);
  return db;
}

const call = async (db, { method = 'GET', path, headers = {}, body, ip }) =>
  await handle(db, { method, path, query: new URLSearchParams(), headers, body, ip });

async function signIn(db, user, password = passwordFor(user)) {
  return await call(db, { method: 'POST', path: '/api/login', body: { user, password } });
}

test('ผู้รับผิดชอบข้อมูลเห็นบัญชีทั้งหมดพร้อมหน่วยงาน', async () => {
  const db = await setup();
  const res = await call(db, { path: '/api/users', headers: await authHeaders(db, 'nurse3') });
  assert.equal(res.status, 200);
  const names = res.body.users.map((u) => u.user);
  assert.deepEqual(names, ['nurse1', 'nurse2', 'nurse3']);
  assert.ok(res.body.users.find((u) => u.user === 'nurse1').units.includes('W5'));
});

test('พยาบาลและผู้บริหารจัดการบัญชีไม่ได้', async () => {
  const db = await setup();
  for (const user of ['nurse1', 'nurse2']) {
    const res = await call(db, { path: '/api/users', headers: await authHeaders(db, user) });
    assert.equal(res.status, 403);
  }
});

test('สร้างบัญชีใหม่ กำหนดหน่วย และเข้าสู่ระบบได้', async () => {
  const db = await setup();
  const admin = await authHeaders(db, 'nurse3');
  const created = await call(db, {
    method: 'POST',
    path: '/api/users',
    headers: admin,
    body: { user: 'ward5.nurse', role: 'nurse', password: 'ward5-pass-2569', units: ['W5'] },
  });
  assert.equal(created.status, 200);
  assert.deepEqual(created.body.user.units, ['W5']);

  const login = await signIn(db, 'ward5.nurse', 'ward5-pass-2569');
  assert.equal(login.status, 200);
  const cookie = String(login.headers['set-cookie']).split(';')[0];
  const session = await call(db, { path: '/api/session', headers: { cookie } });
  assert.deepEqual(session.body.user.units, ['W5']);

  const own = await call(db, {
    method: 'PUT',
    path: '/api/entries',
    headers: { cookie },
    body: { period: '2026-11', unit: 'W5', values: [{ metric: 'new_admit', value: 1, flag: 'ok' }] },
  });
  assert.equal(own.status, 200);

  const other = await call(db, {
    method: 'PUT',
    path: '/api/entries',
    headers: { cookie },
    body: { period: '2026-11', unit: 'W6', values: [{ metric: 'new_admit', value: 1, flag: 'ok' }] },
  });
  assert.equal(other.status, 403);
});

test('ปิดใช้งานบัญชีแล้วเซสชันเดิมใช้ไม่ได้', async () => {
  const db = await setup();
  const admin = await authHeaders(db, 'nurse3');
  await call(db, {
    method: 'POST',
    path: '/api/users',
    headers: admin,
    body: { user: 'temp.nurse', role: 'nurse', password: 'temp-pass-2569', units: ['W5'] },
  });
  const login = await signIn(db, 'temp.nurse', 'temp-pass-2569');
  const cookie = String(login.headers['set-cookie']).split(';')[0];

  const off = await call(db, {
    method: 'PATCH',
    path: '/api/users/temp.nurse',
    headers: admin,
    body: { active: false },
  });
  assert.equal(off.status, 200);
  assert.equal((await call(db, { path: '/api/session', headers: { cookie } })).status, 401);
  assert.equal((await signIn(db, 'temp.nurse', 'temp-pass-2569')).status, 401);
});

test('ปิดใช้งานหรือลดสิทธิ์ตัวเองไม่ได้', async () => {
  const db = await setup();
  const admin = await authHeaders(db, 'nurse3');
  const off = await call(db, {
    method: 'PATCH',
    path: '/api/users/nurse3',
    headers: admin,
    body: { active: false },
  });
  assert.equal(off.status, 400);
  const demote = await call(db, {
    method: 'PATCH',
    path: '/api/users/nurse3',
    headers: admin,
    body: { role: 'exec' },
  });
  assert.equal(demote.status, 400);
});

test('รหัสผ่านผิดถูกบันทึก และล็อกบัญชีหลังผิดติดกัน 10 ครั้ง', async () => {
  const db = await setup();
  for (let i = 0; i < 9; i += 1) {
    assert.equal((await signIn(db, 'nurse1', 'wrong-password')).status, 401);
  }
  assert.equal((await signIn(db, 'nurse1', 'wrong-password')).status, 429);
  assert.equal((await signIn(db, 'nurse1', passwordFor('nurse1'))).status, 429);

  const audit = await call(db, { path: '/api/audit', headers: await authHeaders(db, 'nurse3') });
  assert.ok(audit.body.events.some((e) => e.action === 'auth.login_failed'));
  assert.ok(audit.body.events.some((e) => e.action === 'auth.login_locked'));
});

test('ผู้รับผิดชอบข้อมูลปลดล็อกบัญชีที่ถูกล็อกได้ (หรือปลดอัตโนมัติเมื่อตั้งรหัสใหม่)', async () => {
  const db = await setup();
  for (let i = 0; i < 10; i += 1) {
    await signIn(db, 'nurse1', 'wrong-password');
  }
  assert.equal((await signIn(db, 'nurse1', passwordFor('nurse1'))).status, 429);

  const unlocked = await call(db, {
    method: 'PATCH',
    path: '/api/users/nurse1',
    headers: await authHeaders(db, 'nurse3'),
    body: { unlock: true },
  });
  assert.equal(unlocked.status, 200);
  assert.equal(unlocked.body.user.lockedUntil, null);
  assert.equal((await signIn(db, 'nurse1', passwordFor('nurse1'))).status, 200);
});

test('ออกจากระบบทุกเครื่องยกเลิกทุกเซสชันของบัญชี', async () => {
  const db = await setup();
  const first = await signIn(db, 'nurse1');
  const second = await signIn(db, 'nurse1');
  const cookie1 = String(first.headers['set-cookie']).split(';')[0];
  const cookie2 = String(second.headers['set-cookie']).split(';')[0];

  const out = await call(db, { method: 'POST', path: '/api/logout-all', headers: { cookie: cookie1 } });
  assert.equal(out.status, 200);
  assert.equal((await call(db, { path: '/api/session', headers: { cookie: cookie1 } })).status, 401);
  assert.equal((await call(db, { path: '/api/session', headers: { cookie: cookie2 } })).status, 401);
});

test('ผู้ใช้เปลี่ยนรหัสผ่านตัวเองได้ และยกเลิกเซสชันเครื่องอื่น', async () => {
  const db = await setup();
  const s1 = await signIn(db, 'nurse1');
  const s2 = await signIn(db, 'nurse1');
  const c1 = String(s1.headers['set-cookie']).split(';')[0];
  const c2 = String(s2.headers['set-cookie']).split(';')[0];

  const wrong = await call(db, {
    method: 'POST',
    path: '/api/account/password',
    headers: { cookie: c1 },
    body: { currentPassword: 'wrong-password', newPassword: 'new-nurse-pass-2569' },
  });
  assert.equal(wrong.status, 401);

  const short = await call(db, {
    method: 'POST',
    path: '/api/account/password',
    headers: { cookie: c1 },
    body: { currentPassword: passwordFor('nurse1'), newPassword: 'short' },
  });
  assert.equal(short.status, 400);

  const okRes = await call(db, {
    method: 'POST',
    path: '/api/account/password',
    headers: { cookie: c1 },
    body: { currentPassword: passwordFor('nurse1'), newPassword: 'new-nurse-pass-2569' },
  });
  assert.equal(okRes.status, 200);
  assert.equal((await call(db, { path: '/api/session', headers: { cookie: c1 } })).status, 200);
  assert.equal((await call(db, { path: '/api/session', headers: { cookie: c2 } })).status, 401);
  assert.equal((await signIn(db, 'nurse1', 'new-nurse-pass-2569')).status, 200);
});
