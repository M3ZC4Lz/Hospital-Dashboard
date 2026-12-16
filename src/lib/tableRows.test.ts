import { describe, expect, it } from 'vitest';
import { buildTableRows, rowsToCsv, tableRawRows } from './tableRows';
import type { TableDisplayRow } from './tableRows';
import type { DataQuery } from './tableQuery';

const allWards: DataQuery = { unitId: 'ALL', metricId: 'new_admit', period: '2026-10' };
const oneWard: DataQuery = { unitId: 'W5', metricId: 'new_admit', period: '2026-10' };

describe('table rows', () => {
  it('shows every ward for an ALL query and marks each clicked row', () => {
    const rows = buildTableRows(allWards, 'metric', 10);
    expect(rows).toHaveLength(30);
    expect(rows.filter((r) => r.target)).toHaveLength(3);
    expect(new Set(rows.filter((r) => r.target).map((r) => r.unit))).toEqual(
      new Set(['W.5', 'W.6', 'NS']),
    );
  });

  it('filters to one unit when a unit is selected', () => {
    const rows = buildTableRows(oneWard, 'metric', 10);
    expect(rows).toHaveLength(10);
    expect(rows.filter((r) => r.target)).toHaveLength(1);
    expect(rows.every((r) => r.unit === 'W.5')).toBe(true);
  });

  it('lists the full source sheet in the sheet tab', () => {
    const metricRows = tableRawRows(oneWard, 'metric');
    const sheetRows = tableRawRows(oneWard, 'sheet');
    expect(sheetRows.length).toBeGreaterThan(metricRows.length);
  });

  it('suppresses small quality counts at the selected threshold', () => {
    const rows = buildTableRows(
      { unitId: 'ICU', metricId: 'icu_ir', period: '2026-01' },
      'metric',
      10000,
    );
    const target = rows.find((r) => r.target);
    expect(target?.suppressed).toBe(true);
    expect(target?.value).toBe('<10000');
  });

  it('returns no rows for an unknown metric', () => {
    const query = { unitId: 'W5', metricId: 'not_a_metric', period: '2026-10' };
    expect(tableRawRows(query, 'metric')).toEqual([]);
    expect(buildTableRows(query, 'metric', 10)).toEqual([]);
  });

  it('marks all periods in query.periods as target while filtering by unitIds', () => {
    const rows = buildTableRows(
      {
        unitId: 'ALL',
        unitIds: ['W5', 'W6'],
        metricId: 'new_admit',
        period: '2026-10',
        periods: ['2026-09', '2026-10'],
      },
      'metric',
      10,
    );
    expect(rows.every((r) => r.unit === 'W.5' || r.unit === 'W.6')).toBe(true);
    expect(rows.filter((r) => r.target)).toHaveLength(4);
    expect(new Set(rows.filter((r) => r.target).map((r) => r.period))).toEqual(
      new Set(['2026-09', '2026-10']),
    );
  });

  it('combines cross-metric items (ward_bed_days + icu_bed_days)', () => {
    const rows = buildTableRows(
      {
        unitId: 'ALL',
        metricId: 'ward_bed_days',
        period: '2026-10',
        periods: ['2026-10'],
        items: [
          { unitId: 'W5', metricId: 'ward_bed_days' },
          { unitId: 'ICU', metricId: 'icu_bed_days' },
        ],
      },
      'metric',
      10,
    );
    const metrics = new Set(rows.map((r) => r.metric));
    expect(rows.some((r) => r.unit === 'W.5')).toBe(true);
    expect(rows.some((r) => r.unit === 'ICU')).toBe(true);
    expect(metrics.size).toBeGreaterThanOrEqual(2);
    expect(rows.filter((r) => r.target).length).toBeGreaterThan(0);
    expect(rows.filter((r) => r.target).every((r) => r.period === '2026-10')).toBe(true);
  });

  it('copies CSV with a header, one line per row and escaped quotes', () => {
    const row: TableDisplayRow = {
      key: 'W5|new_admit|2026-10',
      period: '2026-10',
      unit: 'W.5',
      metric: 'รับใหม่ "ทดสอบ"',
      value: '97',
      suppressed: false,
      unitLabel: 'ครั้ง',
      status: 'ok',
      sheet: 'W.5',
      target: true,
    };
    const csv = rowsToCsv([row]);
    const lines = csv.split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('"งวด"');
    expect(lines[1]).toContain('"รับใหม่ ""ทดสอบ"""');
    expect(lines[1]).toContain('"97"');
  });
});
