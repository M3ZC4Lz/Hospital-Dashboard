import { readFileSync } from 'node:fs';
import pg from 'pg';
import { translatePlaceholders } from './sql.mjs';

const { Pool } = pg;

function wrapPg(target) {
  return {
    dialect: 'postgres',
    prepare(sql) {
      const text = translatePlaceholders(sql);
      return {
        async get(...args) {
          const result = await target.query(text, args);
          return result.rows[0];
        },
        async all(...args) {
          const result = await target.query(text, args);
          return result.rows;
        },
        async run(...args) {
          const result = await target.query(text, args);
          return { changes: result.rowCount };
        },
      };
    },
    async exec(sql) {
      await target.query(sql);
    },
    async tx(fn) {
      const client = await target.connect();
      try {
        await client.query('BEGIN');
        const out = await fn(wrapPg(client));
        await client.query('COMMIT');
        return out;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    async withAdvisoryLock(key, fn) {
      const client = await target.connect();
      try {
        await client.query('SELECT pg_advisory_lock($1)', [key]);
        return await fn();
      } finally {
        try {
          await client.query('SELECT pg_advisory_unlock($1)', [key]);
        } catch {
          // ถ้าเชื่อมต่อขาด advisory lock จะถูกปล่อยอัตโนมัติ
        }
        client.release();
      }
    },
    async close() {
      await target.end();
    },
  };
}

/** เปิด PostgreSQL และสร้างตารางพื้นฐาน (idempotent) */
export async function createPgDb({
  connectionString = process.env.DATABASE_URL,
  max = Number(process.env.DB_POOL_SIZE ?? 10),
  ssl,
  schema = true,
} = {}) {
  if (!connectionString) throw new Error('ต้องตั้ง DATABASE_URL สำหรับ PostgreSQL');
  const sslConfig =
    ssl ??
    (process.env.PGSSLMODE === 'require' || process.env.PGSSLMODE === 'verify-full'
      ? { rejectUnauthorized: process.env.PGSSLMODE === 'verify-full' }
      : undefined);
  const pool = new Pool({
    connectionString,
    max: Number.isFinite(max) && max > 0 ? max : 10,
    ssl: sslConfig,
    idleTimeoutMillis: Number(process.env.DB_IDLE_TIMEOUT_MS ?? 30_000),
    connectionTimeoutMillis: Number(process.env.DB_CONNECT_TIMEOUT_MS ?? 10_000),
  });
  // กัน error จาก client ที่ว่างอยู่ทำให้โปรเซสล้ม
  pool.on('error', (err) => {
    console.error('PostgreSQL pool error:', err.message);
  });
  try {
    await pool.query('SELECT 1');
    if (schema) {
      const ddl = readFileSync(new URL('../sql/01_schema.sql', import.meta.url), 'utf8');
      await pool.query(ddl);
    }
  } catch (err) {
    await pool.end().catch(() => {});
    throw err;
  }
  return wrapPg(pool);
}
