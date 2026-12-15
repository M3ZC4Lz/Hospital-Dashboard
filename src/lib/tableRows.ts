import { DATA, METRIC_MAP, cell, display, isPending, periodLabel, statusLabel } from './model';
import type { Row, Status } from './model';
import type { DataQuery } from './tableQuery';

export type TableTab = 'metric' | 'sheet';

export interface TableDisplayRow {
  key: string;
  period: string;
  unit: string;
  metric: string;
  value: string;
  suppressed: boolean;
  unitLabel: string;
  status: Status;
  sheet: string;
  target: boolean;
}

const UNIT_SHORT = new Map(DATA.units.map((u) => [u.id, u.short]));

function sortRows(a: Row, b: Row) {
  return a[0] === b[0] ? a[1].localeCompare(b[1]) : b[0].localeCompare(a[0]);
}

export function tableSheetName(query: DataQuery): string {
  const clicked = query.unitId === 'ALL' ? undefined : cell(query.unitId, query.metricId, query.period);
  const sourceRow =
    clicked ??
    DATA.rows.find((r) => r[2] === query.metricId && r[0] === query.period) ??
    DATA.rows.find((r) => r[2] === query.metricId);
  return sourceRow ? DATA.sources[sourceRow[5]]?.sheet ?? '' : '';
}

export function tableRawRows(query: DataQuery, tab: TableTab): Row[] {
  if (tab === 'metric') {
    return DATA.rows
      .filter(
        (r) => r[2] === query.metricId && (query.unitId === 'ALL' || r[1] === query.unitId),
      )
      .sort(sortRows);
  }
  const sheet = tableSheetName(query);
  return DATA.rows.filter((r) => DATA.sources[r[5]]?.sheet === sheet).sort(sortRows);
}

export function buildTableRows(
  query: DataQuery,
  tab: TableTab,
  threshold: number,
): TableDisplayRow[] {
  return tableRawRows(query, tab).map((r) => {
    const metric = METRIC_MAP.get(r[2]);
    const pending = isPending(r[1], r[2], r[0]);
    const shown = metric && !pending ? display(metric, r[3], r[4], threshold) : null;
    return {
      key: `${r[1]}|${r[2]}|${r[0]}`,
      period: r[0],
      unit: UNIT_SHORT.get(r[1]) ?? r[1],
      metric: metric?.name ?? r[2],
      value: pending ? statusLabel('check') : shown?.text ?? '—',
      suppressed: shown?.suppressed ?? false,
      unitLabel: metric?.unit ?? '',
      status: pending ? 'check' : r[4],
      sheet: DATA.sources[r[5]]?.sheet ?? '',
      target:
        r[0] === query.period &&
        r[2] === query.metricId &&
        (query.unitId === 'ALL' || r[1] === query.unitId),
    };
  });
}

function csvField(value: string) {
  return `"${value.replace(/"/g, '""')}"`;
}

export function rowsToCsv(rows: TableDisplayRow[]): string {
  return [
    ['งวด', 'หน่วยงาน', 'ตัวชี้วัด', 'ค่า', 'หน่วย', 'สถานะ', 'แหล่งข้อมูล'],
    ...rows.map((r) => [
      periodLabel(r.period),
      r.unit,
      r.metric,
      r.value,
      r.unitLabel,
      statusLabel(r.status),
      r.sheet,
    ]),
  ]
    .map((line) => line.map((value) => csvField(String(value))).join(','))
    .join('\r\n');
}
