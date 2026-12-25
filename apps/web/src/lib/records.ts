export interface RecordRow {
  period: string;
  unit: string;
  metric: string;
  value: number | null;
  flag: string;
  status: string;
  origin: 'seed' | 'web';
  updatedBy: string | null;
  updatedAt: string | null;
  version: number;
}

export interface RecordMetric {
  id: string;
  name: string;
  unit: string;
}

export function buildMatrix(
  metrics: RecordMetric[],
  periods: string[],
  rows: RecordRow[],
): Map<string, Map<string, RecordRow | undefined>> {
  const byMetric = new Map<string, Map<string, RecordRow | undefined>>();
  for (const m of metrics) {
    const byPeriod = new Map<string, RecordRow | undefined>();
    for (const p of periods) byPeriod.set(p, undefined);
    byMetric.set(m.id, byPeriod);
  }
  for (const row of rows) {
    byMetric.get(row.metric)?.set(row.period, row);
  }
  return byMetric;
}

export function formatCell(row: RecordRow | undefined, formatNumber: (v: number) => string): string {
  if (!row) return '—';
  if (row.status === 'check') return 'รอตรวจ';
  if (row.value === null) {
    if (row.flag === 'no_data') return '—';
    if (row.flag === 'na') return 'N/A';
    if (row.flag === 'zero') return '0';
    return '—';
  }
  return formatNumber(row.value);
}

export interface RecordsQueryInput {
  from: string;
  to: string;
  unit: string;
  metric: string;
  origin: 'all' | 'web' | 'seed';
  status: string;
  limit?: number;
  offset?: number;
}

/** สร้าง query ของ /api/records ให้ใช้ตัวกรองชุดเดียวกับที่แสดงบนหน้าจอ */
export function buildRecordsQuery(input: RecordsQueryInput): URLSearchParams {
  const query = new URLSearchParams({ from: input.from, to: input.to, origin: input.origin });
  if (input.unit && input.unit !== 'all') query.set('unit', input.unit);
  if (input.metric) query.set('metric', input.metric);
  if (input.status) query.set('status', input.status);
  if (input.limit !== undefined) query.set('limit', String(input.limit));
  if (input.offset !== undefined) query.set('offset', String(input.offset));
  return query;
}

/** ลำดับตัวชี้วัดของหน่วย: แถว seed ก่อน แล้วต่อด้วยตัวชี้วัดที่เพิ่มผ่านเว็บ */
export function metricIdsForUnit(seedRowIds: string[], loadedRows: RecordRow[], unit: string): string[] {
  const order: string[] = [];
  const seen = new Set<string>();
  for (const id of seedRowIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    order.push(id);
  }
  for (const row of loadedRows) {
    if (row.unit !== unit || seen.has(row.metric)) continue;
    seen.add(row.metric);
    order.push(row.metric);
  }
  return order;
}

/** ผลรวมและจำนวนเดือนที่มีข้อมูลจริง (ไม่นับเดือนที่ขาดเป็น 0) */
export function sumWithCoverage(rows: Array<RecordRow | undefined>): { total: number | null; covered: number } {
  let total = 0;
  let covered = 0;
  for (const row of rows) {
    if (!row || row.value === null) continue;
    total += row.value;
    covered += 1;
  }
  return { total: covered > 0 ? total : null, covered };
}
