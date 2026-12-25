import { handle } from './app.mjs';
import { passwordFor } from './auth.mjs';

/** เข้าสู่ระบบจริงผ่านคุกกี้เซสชัน แล้วคืนค่า Cookie header สำหรับคำขอถัดไป */
export async function sessionCookieFor(db, user) {
  const res = await handle(db, {
    method: 'POST',
    path: '/api/login',
    query: new URLSearchParams(),
    headers: {},
    body: { user, password: passwordFor(user) },
  });
  if (res.status !== 200) throw new Error(`login failed for ${user}: ${res.status}`);
  return String(res.headers['set-cookie']).split(';')[0];
}

export async function authHeaders(db, user) {
  return { cookie: await sessionCookieFor(db, user) };
}
