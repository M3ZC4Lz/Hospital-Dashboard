import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seed } from './db.mjs';
import { handle } from './app.mjs';
import { passwordFor } from './auth.mjs';
import { authHeaders } from './test-auth.mjs';

function setup() {
  const db = openDb(':memory:');
  seed(db);
  return db;
}

const call = (db, { method = 'GET', path, headers = {}, body, ip }) =>
  handle(db, { method, path, query: new URLSearchParams(), headers, body, ip });

function signIn(db, user, password = passwordFor(user)) {
  return call(db, { method: 'POST', path: '/api/login', body: { user, password } });
}

test('ผู้รับผิดชอบข้อมูลเห็นบัญชีทั้งหมดพร้อมหน่วยงาน', () => {
  const db = setup();
  const res = call(db, { path: '/api/users', headers: authHeaders(db, 'pilot-data') });
  assert.equal(res.status, 200);
  const names = res.body.users.map((u) => u.user);
  assert.deepEqual(names, ['pilot-data', 'pilot-exec', 'pilot-nurse']);
  assert.ok(res.body.users.find((u) => u.user === 'pilot-nurse').units.includes('W5'));
});

test('พยาบาลและผู้บริหารจัดการบัญชีไม่ได้', () => {
  const db = setup();
  for (const user of ['pilot-nurse', 'pilot-exec']) {
    const res = call(db, { path: '/api/users', headers: authHeaders(db, user) });
    assert.equal(res.status, 403);
  }
});

test('สร้างบัญชีใหม่ กำหนดหน่วย และเข้าสู่ระบบได้', () => {
  const db = setup();
  const admin = authHeaders(db, 'pilot-data');
  const created = call(db, {
    method: 'POST',
    path: '/api/users',
    headers: admin,
    body: { user: 'ward5.nurse', role: 'nurse', password: 'ward5-pass-2569', units: ['W5'] },
  });
  assert.equal(created.status, 200);
  assert.deepEqual(created.body.user.units, ['W5']);

  const login = signIn(db, 'ward5.nurse', 'ward5-pass-2569');
  assert.equal(login.status, 200);
  const cookie = String(login.headers['set-cookie']).split(';')[0];
  const session = call(db, { path: '/api/session', headers: { cookie } });
  assert.deepEqual(session.body.user.units, ['W5']);

  const own = call(db, {
    method: 'PUT',
    path: '/api/entries',
    headers: { cookie },
    body: { period: '2026-11', unit: 'W5', values: [{ metric: 'new_admit', value: 1, flag: 'ok' }] },
  });
  assert.equal(own.status, 200);

  const other = call(db, {
    method: 'PUT',
    path: '/api/entries',
    headers: { cookie },
    body: { period: '2026-11', unit: 'W6', values: [{ metric: 'new_admit', value: 1, flag: 'ok' }] },
  });
  assert.equal(other.status, 403);
});

test('ปิดใช้งานบัญชีแล้วเซสชันเดิมใช้ไม่ได้', () => {
  const db = setup();
  const admin = authHeaders(db, 'pilot-data');
  call(db, {
    method: 'POST',
    path: '/api/users',
    headers: admin,
    body: { user: 'temp.nurse', role: 'nurse', password: 'temp-pass-2569', units: ['W5'] },
  });
  const login = signIn(db, 'temp.nurse', 'temp-pass-2569');
  const cookie = String(login.headers['set-cookie']).split(';')[0];

  const off = call(db, {
    method: 'PATCH',
    path: '/api/users/temp.nurse',
    headers: admin,
    body: { active: false },
  });
  assert.equal(off.status, 200);
  assert.equal(call(db, { path: '/api/session', headers: { cookie } }).status, 401);
  assert.equal(signIn(db, 'temp.nurse', 'temp-pass-2569').status, 401);
});

test('ปิดใช้งานหรือลดสิทธิ์ตัวเองไม่ได้', () => {
  const db = setup();
  const admin = authHeaders(db, 'pilot-data');
  const off = call(db, {
    method: 'PATCH',
    path: '/api/users/pilot-data',
    headers: admin,
    body: { active: false },
  });
  assert.equal(off.status, 400);
  const demote = call(db, {
    method: 'PATCH',
    path: '/api/users/pilot-data',
    headers: admin,
    body: { role: 'exec' },
  });
  assert.equal(demote.status, 400);
});

test('รหัสผ่านผิดถูกบันทึก และล็อกบัญชีหลังผิดติดกัน 10 ครั้ง', () => {
  const db = setup();
  for (let i = 0; i < 9; i += 1) {
    assert.equal(signIn(db, 'pilot-nurse', 'wrong-password').status, 401);
  }
  assert.equal(signIn(db, 'pilot-nurse', 'wrong-password').status, 429);
  assert.equal(signIn(db, 'pilot-nurse', passwordFor('pilot-nurse')).status, 429);

  const audit = call(db, { path: '/api/audit', headers: authHeaders(db, 'pilot-data') });
  assert.ok(audit.body.events.some((e) => e.action === 'auth.login_failed'));
  assert.ok(audit.body.events.some((e) => e.action === 'auth.login_locked'));
});

test('ผู้รับผิดชอบข้อมูลปลดล็อกบัญชีที่ถูกล็อกได้ (หรือปลดอัตโนมัติเมื่อตั้งรหัสใหม่)', () => {
  const db = setup();
  for (let i = 0; i < 10; i += 1) {
    signIn(db, 'pilot-nurse', 'wrong-password');
  }
  assert.equal(signIn(db, 'pilot-nurse', passwordFor('pilot-nurse')).status, 429);

  const unlocked = call(db, {
    method: 'PATCH',
    path: '/api/users/pilot-nurse',
    headers: authHeaders(db, 'pilot-data'),
    body: { unlock: true },
  });
  assert.equal(unlocked.status, 200);
  assert.equal(unlocked.body.user.lockedUntil, null);
  assert.equal(signIn(db, 'pilot-nurse', passwordFor('pilot-nurse')).status, 200);
});

test('ออกจากระบบทุกเครื่องยกเลิกทุกเซสชันของบัญชี', () => {
  const db = setup();
  const first = signIn(db, 'pilot-nurse');
  const second = signIn(db, 'pilot-nurse');
  const cookie1 = String(first.headers['set-cookie']).split(';')[0];
  const cookie2 = String(second.headers['set-cookie']).split(';')[0];

  const out = call(db, { method: 'POST', path: '/api/logout-all', headers: { cookie: cookie1 } });
  assert.equal(out.status, 200);
  assert.equal(call(db, { path: '/api/session', headers: { cookie: cookie1 } }).status, 401);
  assert.equal(call(db, { path: '/api/session', headers: { cookie: cookie2 } }).status, 401);
});

test('ผู้ใช้เปลี่ยนรหัสผ่านตัวเองได้ และยกเลิกเซสชันเครื่องอื่น', () => {
  const db = setup();
  const s1 = signIn(db, 'pilot-nurse');
  const s2 = signIn(db, 'pilot-nurse');
  const c1 = String(s1.headers['set-cookie']).split(';')[0];
  const c2 = String(s2.headers['set-cookie']).split(';')[0];

  const wrong = call(db, {
    method: 'POST',
    path: '/api/account/password',
    headers: { cookie: c1 },
    body: { currentPassword: 'wrong-password', newPassword: 'new-nurse-pass-2569' },
  });
  assert.equal(wrong.status, 401);

  const short = call(db, {
    method: 'POST',
    path: '/api/account/password',
    headers: { cookie: c1 },
    body: { currentPassword: passwordFor('pilot-nurse'), newPassword: 'short' },
  });
  assert.equal(short.status, 400);

  const okRes = call(db, {
    method: 'POST',
    path: '/api/account/password',
    headers: { cookie: c1 },
    body: { currentPassword: passwordFor('pilot-nurse'), newPassword: 'new-nurse-pass-2569' },
  });
  assert.equal(okRes.status, 200);
  assert.equal(call(db, { path: '/api/session', headers: { cookie: c1 } }).status, 200);
  assert.equal(call(db, { path: '/api/session', headers: { cookie: c2 } }).status, 401);
  assert.equal(signIn(db, 'pilot-nurse', 'new-nurse-pass-2569').status, 200);
});
