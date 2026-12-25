/** แปลงเครื่องหมาย ? เป็น $1, $2 ... สำหรับ PostgreSQL โดยข้ามข้อความในเครื่องหมายคำพูด */
export function translatePlaceholders(sql) {
  let out = '';
  let index = 0;
  let inQuote = false;
  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    if (ch === "'") {
      out += ch;
      if (inQuote && sql[i + 1] === "'") {
        out += sql[i + 1];
        i += 1;
      } else {
        inQuote = !inQuote;
      }
      continue;
    }
    if (ch === '?' && !inQuote) {
      index += 1;
      out += `$${index}`;
      continue;
    }
    out += ch;
  }
  return out;
}

/** ห่อ SQLite DatabaseSync ให้มีรูปเดียวกับ adapter ของ PostgreSQL (await ได้ทั้งคู่) */
export function wrapSqlite(raw) {
  const adapter = {
    dialect: 'sqlite',
    raw,
    prepare(sql) {
      const stmt = raw.prepare(sql);
      return {
        get: (...args) => stmt.get(...args),
        all: (...args) => stmt.all(...args),
        run: (...args) => {
          const result = stmt.run(...args);
          return { changes: result.changes, lastInsertRowid: result.lastInsertRowid };
        },
      };
    },
    exec: (sql) => raw.exec(sql),
    async tx(fn) {
      raw.exec('BEGIN');
      try {
        const out = await fn(adapter);
        raw.exec('COMMIT');
        return out;
      } catch (err) {
        raw.exec('ROLLBACK');
        throw err;
      }
    },
    async withAdvisoryLock(_key, fn) {
      return fn();
    },
    close() {
      raw.close();
    },
  };
  return adapter;
}
