import { openDatabase, resolveDriver } from '../apps/backend/src/database.mjs';
import { seed } from '../apps/backend/src/db.mjs';

const driver = resolveDriver();
const dbPath = process.env.DB_PATH ?? 'server/data/nursing.sqlite';
const db = await openDatabase({ driver, dbPath });
const result = await seed(db, { force: true });
const cells = await db.prepare('SELECT origin, COUNT(*) AS n FROM cells GROUP BY origin').all();
const periods = await db
  .prepare('SELECT MIN(period) AS first_period, MAX(period) AS last_period, COUNT(DISTINCT period) AS months FROM cells')
  .get();
const conflicts = Number((await db.prepare('SELECT COUNT(*) AS n FROM conflicts').get()).n);
const web = Number(cells.find((c) => c.origin === 'web')?.n ?? 0);
console.log(
  JSON.stringify(
    {
      driver,
      db: driver === 'postgres' ? 'DATABASE_URL' : dbPath,
      version: result.version,
      seeded: result.seeded,
      cells: cells.reduce((sum, c) => sum + Number(c.n), 0),
      byOrigin: Object.fromEntries(cells.map((c) => [c.origin, Number(c.n)])),
      webPreserved: web,
      periods,
      conflicts,
    },
    null,
    2,
  ),
);
await db.close();
