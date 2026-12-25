import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

/** บัญชีนำร่องเริ่มต้น — หลังเปิดระบบแล้วจัดการผ่านหน้า “ผู้ใช้” ได้ */
export const PILOT_USERS = {
  nurse1: { user: 'nurse1', role: 'nurse' },
  nurse2: { user: 'nurse2', role: 'exec' },
  nurse3: { user: 'nurse3', role: 'data' },
};

/**
 * รหัสผ่านเริ่มต้นใช้ได้เฉพาะเครื่องพัฒนา ห้ามใช้บนเซิร์ฟเวอร์จริง
 * ตั้งรหัสจริงผ่าน env NURSING_PASSWORDS เป็น JSON เช่น {"nurse1":"..."}
 */
const DEV_PASSWORDS = {
  'nurse1': '123456',
  'nurse2': '123456',
  'nurse3': '123456',
};

export const SESSION_COOKIE = 'nursing_session';
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
export const MAX_FAILED_LOGINS = 10;
export const LOCKOUT_MS = 15 * 60 * 1000;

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

export function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const hash = scryptSync(password, `nursing:${salt}`, 32).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function checkPassword(password, stored) {
  if (typeof stored !== 'string') return false;
  const [scheme, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'hex');
  const actual = scryptSync(password, `nursing:${salt}`, 32);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

// แฮชของรหัสผ่านเริ่มต้นคำนวณครั้งเดียวต่อโปรเซส (ทดสอบเปิด DB หลายรอบ)
const HASH_CACHE = new Map();
function hashFor(user, password) {
  const key = `${user}|${password}`;
  const cached = HASH_CACHE.get(key);
  if (cached) return cached;
  const hash = hashPassword(password);
  HASH_CACHE.set(key, hash);
  return hash;
}

/** สร้างบัญชีนำร่องที่ยังไม่มี และซิงก์รหัสผ่านเมื่อมี env กำหนด */
export async function ensureUsers(db, now = new Date()) {
  const at = now.toISOString();
  const custom = configuredPasswords();
  const select = db.prepare('SELECT "user", role, password_hash FROM users WHERE "user" = ?');
  const insert = db.prepare(
    `INSERT INTO users ("user", role, password_hash, active, created_at, updated_at, failed_count, locked_until)
     VALUES (?, ?, ?, 1, ?, ?, 0, NULL)`,
  );
  const update = db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE "user" = ?');
  for (const [name, account] of Object.entries(PILOT_USERS)) {
    const password = typeof custom[name] === 'string' ? custom[name] : DEV_PASSWORDS[name];
    if (!password) continue;
    const existing = await select.get(name);
    if (!existing) {
      await insert.run(name, account.role, hashFor(name, password), at, at);
    } else {
      if (existing.role !== account.role) {
        await db.prepare('UPDATE users SET role = ?, updated_at = ? WHERE "user" = ?').run(account.role, at, name);
      }
      if (typeof custom[name] === 'string' && !checkPassword(custom[name], existing.password_hash)) {
        await update.run(hashFor(name, password), at, name);
      }
    }
  }
}

/** ตรวจรหัสผ่านจากฐานข้อมูล พร้อมนับความล้มเหลวและล็อกบัญชีชั่วคราว */
export async function verifyUser(db, name, password, now = new Date()) {
  const row = await db
    .prepare('SELECT "user", role, active, password_hash, failed_count, locked_until FROM users WHERE "user" = ?')
    .get(name);
  if (!row || !row.active) return { status: 'invalid' };

  const nowIso = now.toISOString();
  if (row.locked_until && row.locked_until > nowIso) {
    return { status: 'locked', until: row.locked_until };
  }
  if (!checkPassword(password, row.password_hash)) {
    const failed = Number(row.failed_count) + 1;
    const lockedUntil = failed >= MAX_FAILED_LOGINS ? new Date(now.getTime() + LOCKOUT_MS).toISOString() : null;
    await db.prepare('UPDATE users SET failed_count = ?, locked_until = ? WHERE "user" = ?').run(
      lockedUntil ? 0 : failed,
      lockedUntil,
      name,
    );
    return { status: failed >= MAX_FAILED_LOGINS ? 'locked' : 'invalid', until: lockedUntil ?? undefined };
  }

  await db.prepare('UPDATE users SET failed_count = 0, locked_until = NULL WHERE "user" = ?').run(name);
  return { status: 'ok', user: { user: row.user, role: row.role } };
}

export function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

export async function createSession(db, user, now = new Date()) {
  await db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now.toISOString());
  const token = randomBytes(32).toString('base64url');
  const expires = new Date(now.getTime() + SESSION_TTL_MS);
  await db
    .prepare('INSERT INTO sessions (token_hash, "user", role, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
    .run(hashToken(token), user.user, user.role, now.toISOString(), expires.toISOString());
  return token;
}

export async function deleteSession(db, token) {
  if (!token) return;
  await db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
}

export async function deleteSessionsFor(db, user, keepToken = null) {
  if (keepToken) {
    await db.prepare('DELETE FROM sessions WHERE "user" = ? AND token_hash <> ?').run(user, hashToken(keepToken));
    return;
  }
  await db.prepare('DELETE FROM sessions WHERE "user" = ?').run(user);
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
export async function authenticate(headers, db, now = new Date()) {
  const token = parseCookies(headers.cookie)[SESSION_COOKIE];
  if (!token) return null;
  const row = await db
    .prepare(
      `SELECT s.expires_at, u."user", u.role, u.active
       FROM sessions s LEFT JOIN users u ON u."user" = s."user"
       WHERE s.token_hash = ?`,
    )
    .get(hashToken(token));
  if (!row || !row.user || !row.active) {
    await deleteSession(db, token);
    return null;
  }
  if (row.expires_at <= now.toISOString()) {
    await deleteSession(db, token);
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
