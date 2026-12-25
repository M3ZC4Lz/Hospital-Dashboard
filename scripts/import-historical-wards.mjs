// เติมเฉพาะวันนอนรายหอจากชีต 62–68 ที่ยังไม่มีใน PostgreSQL
import dataset from '../apps/web/src/data/dataset.json' with { type: 'json' };
import { openDatabase } from '../apps/backend/src/database.mjs';

if (!process.env.DATABASE_URL) throw new Error('ต้องตั้ง DATABASE_URL ของ PostgreSQL ก่อนนำเข้า');
const db = await openDatabase({ driver: 'postgres', migrateSchema: false, users: false });
try {
  const count = await db.tx(async (tx) => {
    const sources = await tx.prepare('SELECT idx, sheet FROM sources').all();
    const bySheet = new Map(sources.map((s) => [s.sheet.trim(), s.idx]));
    const insert = tx.prepare(`INSERT INTO cells (period, unit, metric, value, status, source_idx, origin, flag, version)
      VALUES (?, ?, ?, ?, ?, ?, 'seed', ?, 1) ON CONFLICT(period, unit, metric) DO NOTHING`);
    let inserted = 0;
    for (const [period, unit, metric, value, status, sourceIdx] of dataset.rows) {
      const sheet = dataset.sources[sourceIdx]?.sheet.trim();
      if (!/^6[2-8]$/.test(sheet ?? '') || !['NS', 'W5', 'W6', 'ICU'].includes(unit)
        || !['ward_bed_days', 'icu_bed_days'].includes(metric) || value === null) continue;
      const idx = bySheet.get(sheet);
      if (idx === undefined) throw new Error(`ไม่พบแหล่งข้อมูลชีต ${sheet} ในฐานข้อมูล`);
      inserted += (await insert.run(period, unit, metric, value, status, idx, status)).changes;
    }
    if (inserted) {
      await tx.prepare(`INSERT INTO kv (key, value) VALUES ('entriesVersion', '2')
        ON CONFLICT(key) DO UPDATE SET value = (CAST(kv.value AS INTEGER) + 1)::text`).run();
    }
    return inserted;
  });
  console.log(`เพิ่มวันนอนย้อนหลัง ${count} รายการ`);
} finally {
  await db.close();
}
