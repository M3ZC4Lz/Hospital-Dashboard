import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

/** บัญชีนำร่องสำหรับพัฒนา — แทนที่ด้วย SSO เมื่อฝ่ายเทคโนโลยีสารสนเทศยืนยัน */
export const PILOT_USERS = {
  'pilot-nurse': { user: 'pilot-nurse', role: 'nurse' },
  'pilot-exec': { user: 'pilot-exec', role: 'exec' },
  'pilot-data': { user: 'pilot-data', role: 'data' },
};

/**
 * รหัสผ่านเริ่มต้นใช้ได้เฉพาะเครื่องพัฒนา ห้ามใช้บนเซิร์ฟเวอร์จริง
 * ตั้งรหัสจริงผ่าน env NURSING_PASSWORDS เป็น JSON เช่น {"pilot-nurse":"..."}
 */
const DEV_PASSWORDS = {
  'pilot-nurse': 'nurse-pilot-2569',
  'pilot-exec': 'exec-pilot-2569',
  'pilot-data': 'data-pilot-2569',
};

export const SESSION_COOKIE = 'nursing_session';
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

function configuredPasswords() {
  const raw = process.env.NURSING_PASSWORDS;
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    console.error('NURSING_PASSWORDS ไม่ใช่ JSON ที่ถูกต้อง — ใช้รหัสผ่านเริ่มต้น');
    return {};
  }
}

/** รหัสผ่านของบัญชี (env ก่อน แล้วจึงค่าเริ่มต้นสำหรับพัฒนา) */
export function passwordFor(user) {
  const custom = configuredPasswords();
  if (typeof custom[user] === 'string') return custom[user];
  return DEV_PASSWORDS[user] ?? null;
}

export function isUsingDevPassword(user) {
  return passwordFor(user) === DEV_PASSWORDS[user];
}

function digest(value, salt) {
  return scryptSync(value, `nursing:${salt}`, 32);
}

export function verifyPassword(user, password) {
  const expected = passwordFor(user);
  if (!expected || typeof password !== 'string' || password.length === 0) return false;
  const a = digest(password, user);
  const b = digest(expected, user);
  return timingSafeEqual(a, b);
}

export function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

/** สร้างเซสชันใหม่ คืนค่าโทเคนดิบ (เก็บเฉพาะแฮชในฐานข้อมูล) */
export function createSession(db, user, now = new Date()) {
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now.toISOString());
  const token = randomBytes(32).toString('base64url');
  const expires = new Date(now.getTime() + SESSION_TTL_MS);
  db.prepare(
    'INSERT INTO sessions (token_hash, user, role, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
  ).run(hashToken(token), user.user, user.role, now.toISOString(), expires.toISOString());
  return token;
}

export function deleteSession(db, token) {
  if (!token) return;
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
}

export function parseCookies(header) {
  const out = {};
  if (typeof header !== 'string') return out;
  for (const part of header.split(';')) {
    const at = part.indexOf('=');
    if (at < 0) continue;
    const key = part.slice(0, at).trim();
    const raw = part.slice(at + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(raw);
    } catch {
      out[key] = raw;
    }
  }
  return out;
}

/** อ่านเซสชันจากคุกกี้เท่านั้น — ไม่รับหัวข้อ x-pilot-user */
export function authenticate(headers, db, now = new Date()) {
  const token = parseCookies(headers.cookie)[SESSION_COOKIE];
  if (!token) return null;
  const row = db
    .prepare('SELECT user, role, expires_at FROM sessions WHERE token_hash = ?')
    .get(hashToken(token));
  if (!row) return null;
  if (row.expires_at <= now.toISOString()) {
    deleteSession(db, token);
    return null;
  }
  return { user: row.user, role: row.role };
}

export function sessionCookie(token) {
  const secure = process.env.COOKIE_SECURE === '1' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}${secure}`;
}

export function clearCookie() {
  const secure = process.env.COOKIE_SECURE === '1' ? '; Secure' : '';
  return `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure}`;
}
