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
