import { DATA, METRIC_MAP, cell, display, isPending, periodLabel, statusLabel } from './model';
import type { Row, Status } from './model';
import type { DataQuery, DataTargetItem } from './tableQuery';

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

function queryItems(query: DataQuery): DataTargetItem[] {
  if (query.items?.length) return query.items;
  if (query.unitIds?.length) return query.unitIds.map((unitId) => ({ unitId, metricId: query.metricId }));
  return [{ unitId: query.unitId, metricId: query.metricId }];
}

function matchesScope(row: Row, query: DataQuery): boolean {
  if (query.items?.length) {
    return query.items.some((it) => it.unitId === row[1] && it.metricId === row[2]);
  }
  if (row[2] !== query.metricId) return false;
  if (query.unitIds?.length) return query.unitIds.includes(row[1]);
  return query.unitId === 'ALL' || row[1] === query.unitId;
}

function inTargetPeriod(period: string, query: DataQuery): boolean {
  return query.periods?.length ? query.periods.includes(period) : period === query.period;
}

export function tableSheetName(query: DataQuery): string {
  const scopeUnits =
    query.unitIds?.length
      ? new Set(query.unitIds)
      : query.unitId === 'ALL'
        ? null
        : new Set([query.unitId]);
  const inUnit = (r: Row) => scopeUnits === null || scopeUnits.has(r[1]);
  const clicked = scopeUnits ? cell(query.unitId, query.metricId, query.period) : undefined;
  const sourceRow =
    clicked ??
    DATA.rows.find((r) => r[2] === query.metricId && r[0] === query.period && inUnit(r)) ??
    DATA.rows.find((r) => r[2] === query.metricId && inUnit(r)) ??
    DATA.rows.find((r) => r[2] === query.metricId && r[0] === query.period) ??
    DATA.rows.find((r) => r[2] === query.metricId);
  return sourceRow ? DATA.sources[sourceRow[5]]?.sheet ?? '' : '';
}

export function tableRawRows(query: DataQuery, tab: TableTab): Row[] {
  if (tab === 'metric') {
    return DATA.rows.filter((r) => matchesScope(r, query)).sort(sortRows);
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
        inTargetPeriod(r[0], query) &&
        (query.items?.length
          ? query.items.some((it) => it.unitId === r[1] && it.metricId === r[2])
          : r[2] === query.metricId &&
            (query.unitIds?.length
              ? query.unitIds.includes(r[1])
              : query.unitId === 'ALL' || r[1] === query.unitId)),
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

export { queryItems };
