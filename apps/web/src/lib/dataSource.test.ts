import { describe, expect, test } from 'vitest';
import { mergePeriods } from './dataSource';
import { ALL_PERIODS, DATA, MONTHLY_2026, applyDataset, valueOf } from './model';
import type { Dataset } from './model';

describe('mergePeriods', () => {
  test('adds a new month and keeps sorted order', () => {
    expect(mergePeriods(['2026-09', '2026-10'], ['2026-11'])).toEqual([
      '2026-09',
      '2026-10',
      '2026-11',
    ]);
  });
});

describe('applyDataset', () => {
  test('replaces rows in place and extends periods', () => {
    const rows = DATA.rows.slice(0, 2);
    const next = {
      ...DATA,
      meta: { ...DATA.meta, coverageEnd: '2026-11' },
      rows,
    } as Dataset;
    applyDataset(next);
    expect(DATA.rows).toHaveLength(2);
    expect(MONTHLY_2026.includes('2026-11')).toBe(true);
    expect(ALL_PERIODS.includes('2026-11')).toBe(true);
  });

  test('cell lookups see values from the applied dataset', () => {
    const rows = DATA.rows.slice(0, 2).map((row) => [...row] as typeof row);
    const [period, unit, metric] = rows[0];
    rows[0][3] = 999;
    applyDataset({ ...DATA, rows } as Dataset);
    expect(valueOf(unit, metric, period)).toBe(999);
  });
});
