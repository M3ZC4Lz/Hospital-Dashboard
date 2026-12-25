import { ROLES, canDecide, canViewMetric } from './policy.mjs';
import {
  authenticate, clearCookie, createSession, deleteSession, deleteSessionsFor, hashPassword,
  parseCookies, sessionCookie, verifyUser, SESSION_COOKIE,
} from './auth.mjs';
import { canEditPeriod, flagToStatus, validateEntry } from './entry-rules.mjs';

const DECISION_STATUS = ['primary', 'reference', 'excluded'];

function ok(body, headers) {
  return headers ? { status: 200, body, headers } : { status: 200, body };
}

function fail(status, error) {
  return { status, body: { error } };
}

/**
 * ตัวจำกัดอัตราคำขอแบบในหน่วยความจำ (พอสำหรับเซิร์ฟเวอร์เดียว)
 * ถ้าไม่มี ip (เช่นใน unit test) จะไม่จำกัด
 */
const rateBuckets = new Map();
const LOGIN_RATE_LIMIT = (() => {
  const n = Number(process.env.LOGIN_RATE_LIMIT ?? 8);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 8;
})();
function hitRateLimit(ip, bucket, limit, windowMs) {
  if (!ip) return { allowed: true };
  const key = `${bucket}|${ip}`;
  const now = Date.now();
  let entry = rateBuckets.get(key);
  if (!entry || entry.reset <= now) {
    entry = { count: 0, reset: now + windowMs };
    rateBuckets.set(key, entry);
  }
  entry.count += 1;
  if (rateBuckets.size > 5000) {
    for (const [k, v] of rateBuckets) if (v.reset <= now) rateBuckets.delete(k);
  }
  if (entry.count <= limit) return { allowed: true };
  return { allowed: false, retryAfter: Math.max(1, Math.ceil((entry.reset - now) / 1000)) };
}

async function login(db, body, ip) {
  const gate = hitRateLimit(ip, 'login', LOGIN_RATE_LIMIT, 10 * 60_000);
  if (!gate.allowed) {
    return {
      status: 429,
      body: { error: 'พยายามเข้าสู่ระบบบ่อยเกินไป กรุณารอสักครู่' },
      headers: { 'retry-after': String(gate.retryAfter) },
    };
  }
  const name = typeof body?.user === 'string' ? body.user.trim() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  const result = await verifyUser(db, name, password);
  if (result.status === 'locked') {
    await audit(db, { user: name, role: '-' }, 'auth.login_locked', { ip: ip ?? null });
    const retry = result.until ? Math.max(1, Math.ceil((new Date(result.until).getTime() - Date.now()) / 1000)) : 900;
    return {
      status: 429,
      body: { error: 'บัญชีถูกล็อกชั่วคราวจากการใส่รหัสผิดหลายครั้ง กรุณารอสักครู่' },
      headers: { 'retry-after': String(retry) },
    };
  }
  if (result.status !== 'ok' || !result.user) {
    await audit(db, { user: name || '(ว่าง)', role: '-' }, 'auth.login_failed', { ip: ip ?? null });
    return fail(401, 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
  }
  const token = await createSession(db, result.user);
  await audit(db, result.user, 'auth.login', {});
  return {
    status: 200,
    body: { user: { user: result.user.user, role: result.user.role } },
    headers: { 'set-cookie': sessionCookie(token) },
  };
}

async function logout(db, headers) {
  const user = await authenticate(headers, db);
  if (user) await audit(db, user, 'auth.logout', {});
  await deleteSession(db, parseCookies(headers.cookie)[SESSION_COOKIE]);
  return { status: 200, body: { ok: true }, headers: { 'set-cookie': clearCookie() } };
}

async function unitsFor(db, user) {
  const rows = await db.prepare('SELECT unit FROM unit_members WHERE "user" = ? ORDER BY unit').all(user);
  return rows.map((r) => r.unit);
}

async function userPayload(db, row) {
  return {
    user: row.user,
    role: row.role,
    active: Boolean(row.active),
    units: await unitsFor(db, row.user),
    lockedUntil: row.locked_until ?? null,
    updatedAt: row.updated_at,
  };
}

async function listUsers(db, user) {
  if (user.role !== 'data') return fail(403, 'เฉพาะผู้รับผิดชอบข้อมูลจัดการบัญชีได้');
  const rows = await db
    .prepare('SELECT "user", role, active, locked_until, updated_at FROM users ORDER BY "user"')
    .all();
  const users = [];
  for (const row of rows) users.push(await userPayload(db, row));
  return ok({ users });
}

async function validUnits(db, units) {
  if (!Array.isArray(units)) return null;
  const known = new Set((await db.prepare('SELECT id FROM units').all()).map((r) => r.id));
  const clean = [...new Set(units.filter((u) => typeof u === 'string'))];
  if (clean.length > 50) return null;
  return clean.every((u) => known.has(u)) ? clean : null;
}

async function replaceUnits(db, name, units) {
  await db.prepare('DELETE FROM unit_members WHERE "user" = ?').run(name);
  const put = db.prepare(
    'INSERT INTO unit_members ("user", unit) VALUES (?, ?) ON CONFLICT("user", unit) DO NOTHING',
  );
  for (const unit of units) await put.run(name, unit);
}

async function createUser(db, user, body) {
  if (user.role !== 'data') return fail(403, 'เฉพาะผู้รับผิดชอบข้อมูลสร้างบัญชีได้');
  const name = typeof body?.user === 'string' ? body.user.trim().toLowerCase() : '';
  const role = typeof body?.role === 'string' ? body.role : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!/^[a-z0-9][a-z0-9._-]{2,39}$/.test(name)) {
    return fail(400, 'ชื่อผู้ใช้ต้องเป็น a-z, 0-9, จุด, ขีดกลาง 3–40 ตัวอักษร');
  }
  if (!ROLES.includes(role)) return fail(400, 'สิทธิ์ต้องเป็น nurse, exec หรือ data');
  if (password.length < 10) return fail(400, 'รหัสผ่านต้องยาวอย่างน้อย 10 ตัวอักษร');
  if (await db.prepare('SELECT 1 FROM users WHERE "user" = ?').get(name)) return fail(409, 'มีชื่อผู้ใช้นี้แล้ว');
  const units = await validUnits(db, body?.units ?? []);
  if (units === null) return fail(400, 'รายการหน่วยงานไม่ถูกต้อง');

  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO users ("user", role, password_hash, active, created_at, updated_at, failed_count, locked_until)
       VALUES (?, ?, ?, 1, ?, ?, 0, NULL)`,
    )
    .run(name, role, hashPassword(password), now, now);
  await replaceUnits(db, name, units);
  await audit(db, user, 'user.create', { user: name, role, units });
  const row = await db.prepare('SELECT * FROM users WHERE "user" = ?').get(name);
  return ok({ user: await userPayload(db, row) });
}

async function updateUser(db, user, name, body) {
  if (user.role !== 'data') return fail(403, 'เฉพาะผู้รับผิดชอบข้อมูลแก้ไขบัญชีได้');
  const target = await db.prepare('SELECT * FROM users WHERE "user" = ?').get(name);
  if (!target) return fail(404, 'ไม่พบผู้ใช้');
  const role = typeof body?.role === 'string' ? body.role : target.role;
  const active = body?.active === undefined ? Boolean(target.active) : Boolean(body.active);
  if (!ROLES.includes(role)) return fail(400, 'สิทธิ์ต้องเป็น nurse, exec หรือ data');
  if (name === user.user && (role !== user.role || !active)) {
    return fail(400, 'แก้สิทธิ์หรือปิดใช้งานบัญชีของตัวเองไม่ได้');
  }

  const otherData = Number(
    (
      await db
        .prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'data' AND active = 1 AND \"user\" <> ?")
        .get(name)
    ).n,
  );
  if (target.role === 'data' && target.active && (role !== 'data' || !active) && otherData === 0) {
    return fail(400, 'ต้องเหลือผู้รับผิดชอบข้อมูลที่ใช้งานได้อย่างน้อยหนึ่งคน');
  }

  const units = body?.units === undefined ? null : await validUnits(db, body.units);
  if (body?.units !== undefined && units === null) return fail(400, 'รายการหน่วยงานไม่ถูกต้อง');

  const password = typeof body?.password === 'string' ? body.password : '';
  if (password && password.length < 10) return fail(400, 'รหัสผ่านต้องยาวอย่างน้อย 10 ตัวอักษร');
  const unlock = Boolean(body?.unlock) || Boolean(password);

  const now = new Date().toISOString();
  await db
    .prepare('UPDATE users SET role = ?, active = ?, updated_at = ? WHERE "user" = ?')
    .run(role, active ? 1 : 0, now, name);
  if (password) {
    await db.prepare('UPDATE users SET password_hash = ? WHERE "user" = ?').run(hashPassword(password), name);
  }
  if (unlock) {
    await db.prepare('UPDATE users SET failed_count = 0, locked_until = NULL WHERE "user" = ?').run(name);
  }
  if (units !== null) await replaceUnits(db, name, units);
  if (password || role !== target.role || active !== Boolean(target.active)) {
    await deleteSessionsFor(db, name);
  }
  await audit(db, user, 'user.update', {
    user: name,
    role,
    active,
    units: units ?? undefined,
    passwordReset: Boolean(password),
    unlocked: Boolean(body?.unlock),
  });
  const row = await db.prepare('SELECT * FROM users WHERE "user" = ?').get(name);
  return ok({ user: await userPayload(db, row) });
}

async function changeOwnPassword(db, user, headers, body) {
  const currentPassword = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
  const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';
  const check = await verifyUser(db, user.user, currentPassword);
  if (check.status === 'locked') {
    return fail(429, 'บัญชีถูกล็อกชั่วคราวจากการใส่รหัสผิดหลายครั้ง กรุณารอสักครู่');
  }
  if (check.status !== 'ok') {
    await audit(db, user, 'auth.password_change_failed', {});
    return fail(401, 'รหัสผ่านปัจจุบันไม่ถูกต้อง');
  }
  if (newPassword.length < 10) return fail(400, 'รหัสผ่านใหม่ต้องยาวอย่างน้อย 10 ตัวอักษร');
  if (newPassword === currentPassword) return fail(400, 'รหัสผ่านใหม่ต้องต่างจากรหัสผ่านเดิม');

  const now = new Date().toISOString();
  await db
    .prepare('UPDATE users SET password_hash = ?, updated_at = ?, failed_count = 0, locked_until = NULL WHERE "user" = ?')
    .run(hashPassword(newPassword), now, user.user);
  const currentToken = parseCookies(headers.cookie)[SESSION_COOKIE] ?? null;
  await deleteSessionsFor(db, user.user, currentToken);
  await audit(db, user, 'auth.password_change', {});
  return ok({ ok: true });
}

async function audit(db, user, action, detail) {
  await db
    .prepare('INSERT INTO audit_log (at, "user", role, action, detail) VALUES (?, ?, ?, ?, ?)')
    .run(new Date().toISOString(), user.user, user.role, action, JSON.stringify(detail));
}

async function datasetFor(db, user, headers = {}) {
  const kvValue = async (key) => {
    const row = await db.prepare('SELECT value FROM kv WHERE key = ?').get(key);
    return row ? JSON.parse(row.value) : null;
  };
  const dataVersion = (await db.prepare("SELECT value FROM kv WHERE key = 'dataVersion'").get())?.value ?? '0';
  const entriesVersion =
    (await db.prepare("SELECT value FROM kv WHERE key = 'entriesVersion'").get())?.value ?? '1';
  const decStamp = await db.prepare('SELECT COUNT(*) AS n, MAX(decided_at) AS at FROM decisions').get();
  const taskStamp = await db.prepare('SELECT COUNT(*) AS n, MAX(updated_at) AS at FROM conflict_tasks').get();
  const etag = `"ds-${dataVersion}-${entriesVersion}-${decStamp.n}-${decStamp.at ?? ''}-${taskStamp.n}-${taskStamp.at ?? ''}-${user.role}"`;
  const responseHeaders = { etag, 'cache-control': 'private, no-cache' };
  if (headers['if-none-match'] === etag) {
    return { status: 304, body: null, headers: responseHeaders };
  }

  const meta = await kvValue('meta');
  const categories = (await kvValue('categories')) ?? {};
  const units = (await db.prepare('SELECT data FROM units ORDER BY id').all()).map((r) => JSON.parse(r.data));
  const metrics = (await db.prepare('SELECT data FROM metrics ORDER BY id').all())
    .map((r) => JSON.parse(r.data))
    .filter((m) => canViewMetric(user.role, m));
  const visibleMetrics = new Set(metrics.map((m) => m.id));
  const sources = await db.prepare('SELECT sheet, role, note FROM sources ORDER BY idx').all();
  const rows = (await db.prepare('SELECT period, unit, metric, value, status, source_idx FROM cells ORDER BY period, unit, metric').all())
    .filter((r) => visibleMetrics.has(r.metric))
    .map((r) => [r.period, r.unit, r.metric, r.value, r.status, r.source_idx]);
  const decisions = Object.fromEntries(
    (await db.prepare('SELECT key, status, reviewer, reason, decided_at FROM decisions').all()).map((d) => [
      d.key,
      { status: d.status, reviewer: d.reviewer, reason: d.reason, decidedAt: d.decided_at },
    ]),
  );
  const tasks = Object.fromEntries(
    (await db
      .prepare('SELECT key, owner, due_at, note, assigned_by, assigned_at, updated_at FROM conflict_tasks')
      .all()).map((t) => [
      t.key,
      {
        owner: t.owner,
        dueAt: t.due_at,
        note: t.note,
        assignedBy: t.assigned_by,
        assignedAt: t.assigned_at,
        updatedAt: t.updated_at,
      },
    ]),
  );
  const latestPeriod = rows.reduce((max, r) => (r[0] > max ? r[0] : max), meta.coverageEnd);
  const latestYear = latestPeriod.slice(0, 4);
  const periodsLatestYear = [...new Set(rows.map((r) => r[0]).filter((p) => p.startsWith(latestYear)))].sort();
  const coverageEnd = periodsLatestYear.length ? periodsLatestYear[periodsLatestYear.length - 1] : meta.coverageEnd;
  const updatedAt =
    (await db.prepare('SELECT MAX(updated_at) AS at FROM cells').get())?.at ?? `${meta.importedAt}T00:00:00.000Z`;
  return ok(
    {
      meta: {
        ...meta,
        rowCount: rows.length,
        monthsCovered: periodsLatestYear.length || meta.monthsCovered,
        coverageEnd,
      },
      categories,
      units,
      metrics,
      rows,
      sources,
      updatedAt,
      driver: db.dialect === 'postgres' ? 'postgres' : 'sqlite',
      entriesVersion,
      decisions,
      tasks,
    },
    responseHeaders,
  );
}

async function periodsFor(db) {
  const locked = new Map(
    (await db.prepare('SELECT period, locked FROM periods').all()).map((r) => [r.period, r.locked]),
  );
  const periods = (await db.prepare('SELECT DISTINCT period FROM cells ORDER BY period').all()).map(
    (r) => r.period,
  );
  return ok({ periods: periods.map((period) => ({ period, locked: locked.get(period) ?? 0 })) });
}

async function recordsFor(db, user, query) {
  const metaRow = await db.prepare("SELECT value FROM kv WHERE key = 'meta'").get();
  const latestPeriod = (await db.prepare('SELECT MAX(period) AS p FROM cells').get())?.p;
  const defaultYear = latestPeriod
    ? latestPeriod.slice(0, 4)
    : metaRow
      ? JSON.parse(metaRow.value).coverageEnd.slice(0, 4)
      : '2026';
  const from = query.get('from') ?? `${defaultYear}-01`;
  const to = query.get('to') ?? `${defaultYear}-12`;
  if (!/^\d{4}-\d{2}$/.test(from) || !/^\d{4}-\d{2}$/.test(to)) return fail(400, 'ช่วงงวดต้องเป็น YYYY-MM');
  const unit = query.get('unit');
  const metric = query.get('metric');
  const origin = query.get('origin') ?? 'all';
  if (!['all', 'web', 'seed'].includes(origin)) return fail(400, 'origin ต้องเป็น all, web หรือ seed');
  const status = query.get('status') ?? '';
  const limit = Math.min(5000, Math.max(1, Number(query.get('limit') ?? 200) || 200));
  const offset = Math.max(0, Number(query.get('offset') ?? 0) || 0);

  let sql = `SELECT c.period, c.unit, c.metric, c.value, c.status, c.origin,
                    COALESCE(c.flag, c.status) AS flag, c.updated_by, c.updated_at, c.version
             FROM cells c WHERE c.period >= ? AND c.period <= ?`;
  const params = [from, to];
  if (unit) {
    sql += ' AND c.unit = ?';
    params.push(unit);
  }
  if (metric) {
    sql += ' AND c.metric = ?';
    params.push(metric);
  }
  if (origin !== 'all') {
    sql += ' AND c.origin = ?';
    params.push(origin);
  }
  if (user.role !== 'data' && user.role !== 'exec') {
    sql += " AND c.metric NOT IN (SELECT id FROM metrics WHERE category = 'quality')";
  }
  sql += ' ORDER BY c.period, c.unit, c.metric';

  const pending = await pendingKeys(db);
  const mapped = (await db.prepare(sql).all(...params))
    .map((r) => {
      const masked = r.origin === 'seed' && pending.has(`${r.unit}|${r.metric}|${r.period}`);
      return {
        period: r.period,
        unit: r.unit,
        metric: r.metric,
        value: masked ? null : r.value,
        flag: r.flag,
        status: masked ? 'check' : r.status,
        origin: r.origin,
        updatedBy: r.updated_by,
        updatedAt: r.updated_at,
        version: r.version,
      };
    })
    .filter((r) => !status || r.status === status);

  return ok({ total: mapped.length, records: mapped.slice(offset, offset + limit) });
}

async function canEditUnit(db, user, unit) {
  if (user.role === 'data') return true;
  if (user.role !== 'nurse') return false;
  const row = await db.prepare('SELECT 1 FROM unit_members WHERE "user" = ? AND unit = ?').get(user.user, unit);
  return Boolean(row);
}

async function entriesFor(db, user, query) {
  if (user.role === 'exec') return fail(403, 'สิทธิ์อ่านอย่างเดียว');
  const period = query.get('period');
  const unit = query.get('unit');
  if (!period || !unit) return fail(400, 'ต้องระบุ period และ unit');
  if (!(await canEditUnit(db, user, unit))) return fail(403, 'ไม่มีสิทธิ์ในหน่วยงานนี้');
  const values = (
    await db
      .prepare(
        `SELECT metric, value, COALESCE(flag, status) AS flag, note, updated_by, updated_at, version
         FROM cells WHERE period = ? AND unit = ? ORDER BY metric`,
      )
      .all(period, unit)
  ).map((r) => ({
    metric: r.metric,
    value: r.value,
    flag: r.flag,
    note: r.note,
    updatedBy: r.updated_by,
    updatedAt: r.updated_at,
    version: r.version,
  }));
  return ok({ period, unit, values });
}

async function historyFor(db, user, query) {
  if (user.role === 'exec') return fail(403, 'สิทธิ์อ่านอย่างเดียว');
  const period = query.get('period');
  const unit = query.get('unit');
  const metric = query.get('metric');
  if (!period || !unit) return fail(400, 'ต้องระบุ period และ unit');
  if (!(await canEditUnit(db, user, unit))) return fail(403, 'ไม่มีสิทธิ์ในหน่วยงานนี้');
  const sql = `SELECT period, unit, metric, old_value, new_value, old_flag, new_flag, reason, note,
                      changed_by, changed_at
               FROM entry_history
               WHERE period = ? AND unit = ?${metric ? ' AND metric = ?' : ''}
               ORDER BY id DESC LIMIT 200`;
  const rows = await db.prepare(sql).all(...(metric ? [period, unit, metric] : [period, unit]));
  return ok({
    history: rows.map((r) => ({
      period: r.period,
      unit: r.unit,
      metric: r.metric,
      oldValue: r.old_value,
      newValue: r.new_value,
      oldFlag: r.old_flag,
      newFlag: r.new_flag,
      reason: r.reason,
      note: r.note,
      changedBy: r.changed_by,
      changedAt: r.changed_at,
    })),
  });
}

async function putEntries(db, user, body) {
  if (user.role === 'exec') return fail(403, 'สิทธิ์อ่านอย่างเดียว');
  const period = typeof body?.period === 'string' ? body.period : '';
  const unit = typeof body?.unit === 'string' ? body.unit : '';
  const values = Array.isArray(body?.values) ? body.values : null;
  const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
  if (!/^\d{4}-\d{2}$/.test(period)) return fail(400, 'period ต้องเป็น YYYY-MM');
  if (!unit) return fail(400, 'ต้องระบุ unit');
  if (!values || values.length === 0) return fail(400, 'ไม่มีค่าที่จะบันทึก');
  if (values.length > 200) return fail(400, 'บันทึกได้ไม่เกิน 200 รายการต่อครั้ง');
  if (!(await db.prepare('SELECT 1 FROM units WHERE id = ?').get(unit))) return fail(404, 'ไม่พบหน่วยงาน');
  if (!(await canEditUnit(db, user, unit))) return fail(403, 'ไม่มีสิทธิ์ในหน่วยงานนี้');

  const window = canEditPeriod({ role: user.role, period });
  if (!window.ok) return fail(403, window.reason === 'future' ? 'ยังไม่ถึงงวดนี้' : 'แก้ไขได้เฉพาะงวดปัจจุบันและงวดก่อนหน้า');

  const locked = (await db.prepare('SELECT locked FROM periods WHERE period = ?').get(period))?.locked;
  if (locked && user.role !== 'data') return fail(403, 'งวดนี้ถูกล็อกแล้ว');
  if (locked && !reason) return fail(400, 'ต้องระบุเหตุผลการแก้ไข');

  const errors = [];
  const warnings = [];
  const items = [];
  for (const raw of values) {
    const metricId = typeof raw?.metric === 'string' ? raw.metric : '';
    const metric = metricId ? await metricById(db, metricId) : null;
    if (!metric) {
      errors.push({ metric: metricId, code: 'unknown_metric', message: 'ไม่พบตัวชี้วัด' });
      continue;
    }
    const flag = typeof raw.flag === 'string' ? raw.flag : 'ok';
    const value = raw.value === null || raw.value === undefined ? null : Number(raw.value);
    const previousRow = await db
      .prepare('SELECT value, COALESCE(flag, status) AS flag FROM cells WHERE period = ? AND unit = ? AND metric = ?')
      .get(period, unit, metricId);
    const check = validateEntry({
      metric,
      value: flag === 'ok' ? value : null,
      flag,
      previous: previousRow?.value ?? null,
    });
    for (const e of check.errors) errors.push({ metric: metricId, ...e });
    for (const w of check.warnings) warnings.push({ metric: metricId, ...w });
    items.push({
      metric: metricId,
      value: flag === 'ok' ? value : null,
      flag,
      note: raw.note ?? null,
      version: Number.isInteger(raw.version) ? raw.version : null,
    });
  }
  if (errors.length) return { status: 400, body: { errors, warnings: [] } };
  if (warnings.length && !body?.confirmWarnings) return { status: 409, body: { errors: [], warnings } };

  const now = new Date().toISOString();
  const webIdx = (await db.prepare("SELECT idx FROM sources WHERE sheet = 'กรอกในเว็บ'").get())?.idx ?? 0;
  const stale = [];

  await db.tx(async (tx) => {
    const upsert = tx.prepare(
      `INSERT INTO cells (period, unit, metric, value, status, source_idx, origin, flag, note, updated_by, updated_at, version)
       VALUES (?, ?, ?, ?, ?, ?, 'web', ?, ?, ?, ?, 1)
       ON CONFLICT(period, unit, metric) DO UPDATE SET
         value = excluded.value, status = excluded.status, source_idx = excluded.source_idx,
         origin = 'web', flag = excluded.flag, note = excluded.note,
         updated_by = excluded.updated_by, updated_at = excluded.updated_at,
         version = cells.version + 1`,
    );
    const history = tx.prepare(
      `INSERT INTO entry_history
        (period, unit, metric, old_value, new_value, old_flag, new_flag, reason, note, changed_by, changed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const unresolved = tx.prepare(
      `SELECT c.key FROM conflicts c LEFT JOIN decisions d ON d.key = c.key
       WHERE c.unit = ? AND c.metric = ? AND c.period = ? AND d.key IS NULL`,
    );
    const decideStmt = tx.prepare(
      'INSERT INTO decisions (key, status, reviewer, reason, decided_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(key) DO NOTHING',
    );

    for (const item of items) {
      const prev = await tx
        .prepare('SELECT value, COALESCE(flag, status) AS flag, version FROM cells WHERE period = ? AND unit = ? AND metric = ?')
        .get(period, unit, item.metric);
      if (item.version !== null) {
        if (!prev || Number(prev.version) !== item.version) {
          stale.push({
            reason: 'stale',
            metric: item.metric,
            expected: item.version,
            current: prev?.version ?? null,
            value: prev?.value ?? null,
            flag: prev?.flag ?? null,
          });
          continue;
        }
      } else if (prev) {
        // เซลล์มีอยู่แล้วต้องส่ง version มาเสมอ — ไม่รับการเขียนแบบไม่ตรวจ version
        stale.push({
          reason: 'version_required',
          metric: item.metric,
          expected: null,
          current: prev.version,
          value: prev.value,
          flag: prev.flag,
        });
        continue;
      }
      await upsert.run(
        period,
        unit,
        item.metric,
        item.value,
        flagToStatus(item.flag),
        webIdx,
        item.flag,
        item.note,
        user.user,
        now,
      );
      await history.run(
        period,
        unit,
        item.metric,
        prev?.value ?? null,
        item.value,
        prev?.flag ?? null,
        item.flag,
        reason || null,
        item.note,
        user.user,
        now,
      );
      for (const c of await unresolved.all(unit, item.metric, period)) {
        await decideStmt.run(c.key, 'primary', user.user, 'แก้ไขโดยหน่วยงาน', now);
      }
    }
    // งวดใหม่ (เช่น ปีถัดไป) ต้องมีแถวสถานะล็อกทันทีที่บันทึกครั้งแรก
    await tx
      .prepare('INSERT INTO periods (period, locked) VALUES (?, 0) ON CONFLICT(period) DO NOTHING')
      .run(period);
    if (stale.length) {
      // โยนสัญญาณเพื่อให้ tx rollback แต่ไม่ให้หลุดเป็น 500
      const err = new Error('stale');
      err.staleRollback = true;
      throw err;
    }
    const current = Number(
      (await tx.prepare("SELECT value FROM kv WHERE key = 'entriesVersion'").get())?.value ?? 1,
    );
    await tx
      .prepare("INSERT INTO kv (key, value) VALUES ('entriesVersion', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run(String(current + 1));
  }).catch((err) => {
    if (!err?.staleRollback) throw err;
  });

  if (stale.length) {
    const needsVersion = stale.some((item) => item.reason === 'version_required');
    return {
      status: 409,
      body: {
        error: needsVersion
          ? 'ต้องระบุ version ของเซลล์ที่มีอยู่แล้ว — โหลดข้อมูลล่าสุดก่อนบันทึก'
          : 'ข้อมูลถูกแก้ไขโดยผู้ใช้อื่น',
        conflicts: stale,
        warnings: [],
      },
    };
  }

  await audit(db, user, 'entry.publish', { period, unit, metrics: items.map((i) => i.metric), reason });
  const entriesVersion = String(
    Number((await db.prepare("SELECT value FROM kv WHERE key = 'entriesVersion'").get()).value),
  );
  return ok({ saved: items.map((i) => i.metric), warnings, entriesVersion });
}

async function metricById(db, id) {
  const row = await db.prepare('SELECT data FROM metrics WHERE id = ?').get(id);
  return row ? JSON.parse(row.data) : null;
}

async function pendingKeys(db) {
  const rows = await db
    .prepare(
      `SELECT c.unit, c.metric, c.period FROM conflicts c
       LEFT JOIN decisions d ON d.key = c.key
       WHERE d.key IS NULL AND c.unit IS NOT NULL
         AND c.check_id NOT IN ('invalid-totals', 'totals-verified')`,
    )
    .all();
  return new Set(rows.map((r) => `${r.unit}|${r.metric}|${r.period}`));
}

async function cellsFor(db, user, query) {
  const unit = query.get('unit');
  const metric = query.get('metric');
  const from = query.get('from') ?? '0000-00';
  const to = query.get('to') ?? '9999-99';
  if (!unit || !metric) return fail(400, 'ต้องระบุ unit และ metric');
  const m = await metricById(db, metric);
  if (!m) return fail(404, 'ไม่พบตัวชี้วัด');
  if (!canViewMetric(user.role, m)) return fail(403, 'สิทธิ์ไม่เพียงพอสำหรับตัวชี้วัดนี้');

  const pending = await pendingKeys(db);
  const rows = await db
    .prepare(
      `SELECT c.period, c.value, c.status, c.source_idx, s.sheet
       FROM cells c JOIN sources s ON s.idx = c.source_idx
       WHERE c.unit = ? AND c.metric = ? AND c.period >= ? AND c.period <= ?
       ORDER BY c.period`,
    )
    .all(unit, metric, from, to);
  return ok({
    unit,
    metric,
    cells: rows.map((r) => {
      const isPending = pending.has(`${unit}|${metric}|${r.period}`);
      return {
        period: r.period,
        value: isPending ? null : r.value,
        status: isPending ? 'check' : r.status,
        sheet: r.sheet,
      };
    }),
  });
}

async function conflictsFor(db, user) {
  const rows = await db
    .prepare(
      `SELECT c.key, c.check_id, c.check_title, c.severity, c.unit, c.metric, c.period, c.cells,
              d.status AS decision_status, d.reviewer, d.reason, d.decided_at,
              t.owner AS task_owner, t.due_at AS task_due_at, t.note AS task_note,
              t.assigned_by AS task_assigned_by, t.assigned_at AS task_assigned_at
       FROM conflicts c
       LEFT JOIN decisions d ON d.key = c.key
       LEFT JOIN conflict_tasks t ON t.key = c.key
       ORDER BY c.check_id, c.key`,
    )
    .all();
  const metricRows = await db.prepare('SELECT id, data FROM metrics').all();
  const visibleByMetric = new Map(
    metricRows.map((r) => [r.id, canViewMetric(user.role, JSON.parse(r.data))]),
  );
  const visible = rows.filter((r) => !r.metric || visibleByMetric.get(r.metric) !== false);
  return ok({
    conflicts: visible.map((r) => ({
      key: r.key,
      checkId: r.check_id,
      checkTitle: r.check_title,
      severity: r.severity,
      unit: r.unit,
      metric: r.metric,
      period: r.period,
      cells: JSON.parse(r.cells),
      decision: r.decision_status
        ? { status: r.decision_status, reviewer: r.reviewer, reason: r.reason, decidedAt: r.decided_at }
        : null,
      task: r.task_owner
        ? {
            owner: r.task_owner,
            dueAt: r.task_due_at,
            note: r.task_note,
            assignedBy: r.task_assigned_by,
            assignedAt: r.task_assigned_at,
          }
        : null,
    })),
  });
}

async function setTask(db, user, key, body) {
  if (!canDecide(user.role)) return fail(403, 'เฉพาะผู้รับผิดชอบข้อมูลมอบหมายงานได้');
  const exists = await db.prepare('SELECT key FROM conflicts WHERE key = ?').get(key);
  if (!exists) return fail(404, 'ไม่พบรายการความขัดแย้ง');
  const owner = typeof body?.owner === 'string' ? body.owner.trim() : '';
  if (!owner) return fail(400, 'ต้องระบุผู้รับผิดชอบ');
  if (owner.length > 80) return fail(400, 'ชื่อผู้รับผิดชอบยาวเกิน 80 ตัวอักษร');
  const dueRaw = body?.dueAt === null || body?.dueAt === undefined || body?.dueAt === '' ? null : String(body.dueAt).trim();
  if (dueRaw !== null && !/^\d{4}-\d{2}-\d{2}$/.test(dueRaw)) return fail(400, 'กำหนดส่งต้องเป็น YYYY-MM-DD');
  const note = typeof body?.note === 'string' ? body.note.trim() : '';
  if (note.length > 500) return fail(400, 'บันทึกยาวเกิน 500 ตัวอักษร');
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO conflict_tasks (key, owner, due_at, note, assigned_by, assigned_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET owner = excluded.owner, due_at = excluded.due_at,
         note = excluded.note, updated_at = excluded.updated_at`,
    )
    .run(key, owner, dueRaw, note || null, user.user, now, now);
  await audit(db, user, 'conflict.assign', { key, owner, dueAt: dueRaw });
  return ok({ key, owner, dueAt: dueRaw, note: note || null, assignedBy: user.user, assignedAt: now, updatedAt: now });
}

async function clearTask(db, user, key) {
  if (!canDecide(user.role)) return fail(403, 'เฉพาะผู้รับผิดชอบข้อมูลยกเลิกงานได้');
  const row = await db.prepare('SELECT key FROM conflict_tasks WHERE key = ?').get(key);
  if (!row) return fail(404, 'ไม่พบงานที่มอบหมาย');
  await db.prepare('DELETE FROM conflict_tasks WHERE key = ?').run(key);
  await audit(db, user, 'conflict.unassign', { key });
  return ok({ key, task: null });
}

async function decide(db, user, key, body) {
  if (!canDecide(user.role)) return fail(403, 'เฉพาะผู้รับผิดชอบข้อมูลที่ยืนยันความขัดแย้งได้');
  const exists = await db.prepare('SELECT key FROM conflicts WHERE key = ?').get(key);
  if (!exists) return fail(404, 'ไม่พบรายการความขัดแย้ง');
  const status = body?.status;
  const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
  if (!DECISION_STATUS.includes(status)) return fail(400, 'status ต้องเป็น primary, reference หรือ excluded');
  if (!reason) return fail(400, 'ต้องระบุเหตุผล');
  const decidedAt = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO decisions (key, status, reviewer, reason, decided_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET status = excluded.status, reviewer = excluded.reviewer,
         reason = excluded.reason, decided_at = excluded.decided_at`,
    )
    .run(key, status, user.user, reason, decidedAt);
  await audit(db, user, 'conflict.decide', { key, status, reason });
  return ok({ key, status, reviewer: user.user, reason, decidedAt });
}

async function undecide(db, user, key) {
  if (!canDecide(user.role)) return fail(403, 'เฉพาะผู้รับผิดชอบข้อมูลที่ยืนยันความขัดแย้งได้');
  await db.prepare('DELETE FROM decisions WHERE key = ?').run(key);
  await audit(db, user, 'conflict.undecide', { key });
  return ok({ key, decision: null });
}

async function auditLog(db, user) {
  if (user.role !== 'data') return fail(403, 'เฉพาะผู้รับผิดชอบข้อมูลดูบันทึกเหตุการณ์ได้');
  const rows = await db.prepare('SELECT id, at, "user", role, action, detail FROM audit_log ORDER BY id DESC LIMIT 200').all();
  return ok({ events: rows.map((r) => ({ ...r, detail: JSON.parse(r.detail) })) });
}

async function health(db) {
  const cells = Number((await db.prepare('SELECT COUNT(*) AS n FROM cells').get()).n);
  const periods = Number((await db.prepare('SELECT COUNT(DISTINCT period) AS n FROM cells').get()).n);
  const metaRow = await db.prepare("SELECT value FROM kv WHERE key = 'meta'").get();
  const meta = metaRow ? JSON.parse(metaRow.value) : null;
  const lastWrite = (await db.prepare('SELECT MAX(updated_at) AS at FROM cells').get())?.at ?? null;
  return {
    ok: true,
    driver: db.dialect === 'postgres' ? 'postgres' : 'sqlite',
    version: meta?.dataVersion ?? null,
    cells,
    periods,
    lastWrite,
    uptimeSec: Math.round(process.uptime()),
  };
}

/**
 * ตัวจัดการคำขอหลัก แยกจาก http เพื่อให้ทดสอบได้โดยไม่เปิดพอร์ต
 * @returns {Promise<{status: number, body: object}>}
 */
export async function handle(db, { method, path, query, headers, body, ip }) {
  if (method === 'GET' && path === '/api/health') {
    try {
      return ok(await health(db));
    } catch {
      return fail(503, 'ฐานข้อมูลไม่พร้อมใช้งาน');
    }
  }

  if (method === 'GET' && path === '/api/meta') {
    const meta = JSON.parse((await db.prepare("SELECT value FROM kv WHERE key = 'meta'").get()).value);
    const categories = JSON.parse((await db.prepare("SELECT value FROM kv WHERE key = 'categories'").get()).value);
    return ok({ meta, categories });
  }

  if (method === 'POST' && path === '/api/login') return await login(db, body, ip);
  if (method === 'POST' && path === '/api/logout') return await logout(db, headers);

  const user = await authenticate(headers, db);
  if (!user) return fail(401, 'ต้องเข้าสู่ระบบ');

  if (method === 'GET' && path === '/api/session') {
    return ok({ user: { ...user, units: await unitsFor(db, user.user) } });
  }

  if (method === 'POST' && path === '/api/logout-all') {
    await deleteSessionsFor(db, user.user);
    await audit(db, user, 'auth.logout_all', {});
    return { status: 200, body: { ok: true }, headers: { 'set-cookie': clearCookie() } };
  }
  if (method === 'POST' && path === '/api/account/password') {
    return await changeOwnPassword(db, user, headers, body);
  }

  if (method === 'GET' && path === '/api/users') return await listUsers(db, user);
  if (method === 'POST' && path === '/api/users') return await createUser(db, user, body);
  const userRoute = path.match(/^\/api\/users\/([^/]+)$/);
  if (userRoute && method === 'PATCH') return await updateUser(db, user, decodeURIComponent(userRoute[1]), body);

  if (method !== 'GET') {
    const gate = hitRateLimit(ip, `write:${user.user}`, 120, 60_000);
    if (!gate.allowed) {
      return {
        status: 429,
        body: { error: 'บันทึกถี่เกินไป กรุณารอสักครู่' },
        headers: { 'retry-after': String(gate.retryAfter) },
      };
    }
  }

  if (method === 'GET' && path === '/api/dataset') return await datasetFor(db, user, headers);
  if (method === 'GET' && path === '/api/periods') return await periodsFor(db);

  if (method === 'GET' && path === '/api/units') {
    return ok({
      units: (await db.prepare('SELECT data FROM units ORDER BY id').all()).map((r) => JSON.parse(r.data)),
    });
  }

  if (method === 'GET' && path === '/api/metrics') {
    const list = (await db.prepare('SELECT data FROM metrics ORDER BY id').all()).map((r) => JSON.parse(r.data));
    return ok({ metrics: list.filter((m) => canViewMetric(user.role, m)) });
  }

  if (method === 'GET' && path === '/api/cells') return await cellsFor(db, user, query);
  if (method === 'GET' && path === '/api/records') return await recordsFor(db, user, query);
  if (method === 'GET' && path === '/api/entries') return await entriesFor(db, user, query);
  if (method === 'GET' && path === '/api/entries/history') return await historyFor(db, user, query);
  if (method === 'PUT' && path === '/api/entries') return await putEntries(db, user, body);
  if (method === 'GET' && path === '/api/conflicts') return await conflictsFor(db, user);

  const decision = path.match(/^\/api\/conflicts\/([^/]+)\/decision$/);
  if (decision && method === 'PUT') return await decide(db, user, decodeURIComponent(decision[1]), body);
  if (decision && method === 'DELETE') return await undecide(db, user, decodeURIComponent(decision[1]));

  const task = path.match(/^\/api\/conflicts\/([^/]+)\/task$/);
  if (task && method === 'PUT') return await setTask(db, user, decodeURIComponent(task[1]), body);
  if (task && method === 'DELETE') return await clearTask(db, user, decodeURIComponent(task[1]));

  if (method === 'GET' && path === '/api/audit') return await auditLog(db, user);

  const lock = path.match(/^\/api\/periods\/(\d{4}-\d{2})\/(lock|unlock)$/);
  if (lock && method === 'POST') {
    if (user.role !== 'data') return fail(403, 'เฉพาะผู้รับผิดชอบข้อมูลล็อกงวดได้');
    const period = lock[1];
    const locked = lock[2] === 'lock' ? 1 : 0;
    await db
      .prepare(
        `INSERT INTO periods (period, locked, locked_by, locked_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(period) DO UPDATE SET locked = excluded.locked, locked_by = excluded.locked_by, locked_at = excluded.locked_at`,
      )
      .run(period, locked, user.user, new Date().toISOString());
    await audit(db, user, locked ? 'period.lock' : 'period.unlock', { period });
    return ok({ period, locked });
  }

  return fail(404, 'ไม่พบเส้นทาง');
}
