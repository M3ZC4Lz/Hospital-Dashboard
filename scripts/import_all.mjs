import { openDb, seed } from '../server/db.mjs';

const dbPath = process.env.DB_PATH ?? 'server/data/nursing.sqlite';
const db = openDb(dbPath);
const result = seed(db, { force: true });
const cells = db.prepare('SELECT origin, COUNT(*) AS n FROM cells GROUP BY origin').all();
const periods = db.prepare('SELECT MIN(period) AS first_period, MAX(period) AS last_period, COUNT(DISTINCT period) AS months FROM cells').get();
const conflicts = db.prepare('SELECT COUNT(*) AS n FROM conflicts').get();
const web = cells.find((c) => c.origin === 'web')?.n ?? 0;
console.log(
  JSON.stringify(
    {
      db: dbPath,
      version: result.version,
      seeded: result.seeded,
      cells: cells.reduce((sum, c) => sum + c.n, 0),
      byOrigin: Object.fromEntries(cells.map((c) => [c.origin, c.n])),
      webPreserved: web,
      periods,
      conflicts: conflicts.n,
    },
    null,
    2,
  ),
);
