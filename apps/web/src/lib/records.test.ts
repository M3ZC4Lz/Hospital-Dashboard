import { describe, expect, test } from 'vitest';
import { toCsv } from './csv';
import { buildMatrix, buildRecordsQuery, formatCell, metricIdsForUnit, sumWithCoverage } from './records';
import type { RecordRow } from './records';

describe('toCsv', () => {
  test('adds BOM and escapes commas, quotes, newlines', () => {
    const out = toCsv([['a,b', 'he said "x"', 'line\nbreak']], ['คอลัมน์ 1', 'คอลัมน์ 2', 'คอลัมน์ 3']);
    expect(out.startsWith('\uFEFF')).toBe(true);
    expect(out).toContain('"a,b"');
    expect(out).toContain('"he said ""x"""');
    expect(out).toContain('"line\nbreak"');
  });
});

describe('buildMatrix', () => {
  test('keeps missing months undefined', () => {
    const m = buildMatrix([{ id: 'a', name: 'A', unit: 'คน' }], ['2026-10', '2026-11'], []);
    expect(m.get('a')?.get('2026-11')).toBeUndefined();
  });

  test('places rows in their period slot', () => {
    const row: RecordRow = {
      period: '2026-11',
      unit: 'W5',
      metric: 'a',
      value: 3,
      flag: 'ok',
      status: 'ok',
      origin: 'web',
      updatedBy: 'nurse1',
      updatedAt: '2026-11-30T00:00:00Z',
      version: 1,
    };
    const m = buildMatrix([{ id: 'a', name: 'A', unit: 'คน' }], ['2026-11'], [row]);
    expect(m.get('a')?.get('2026-11')?.value).toBe(3);
  });
});

describe('formatCell', () => {
  const base: RecordRow = {
    period: '2026-10',
    unit: 'W5',
    metric: 'a',
    value: 5,
    flag: 'ok',
    status: 'ok',
    origin: 'seed',
    updatedBy: null,
    updatedAt: null,
    version: 1,
  };
  test('shows check and missing markers', () => {
    expect(formatCell({ ...base, value: null, status: 'check' }, String)).toBe('รอตรวจ');
    expect(formatCell({ ...base, value: null, status: 'no_data', flag: 'no_data' }, String)).toBe('—');
    expect(formatCell({ ...base, value: null, status: 'na', flag: 'na' }, String)).toBe('N/A');
    expect(formatCell(undefined, String)).toBe('—');
  });

  test('keeps a real zero distinct from missing', () => {
    expect(formatCell({ ...base, value: 0, status: 'ok' }, String)).toBe('0');
    expect(formatCell({ ...base, value: null, status: 'zero', flag: 'zero' }, String)).toBe('0');
    expect(formatCell({ ...base, value: null, status: 'no_data', flag: 'no_data' }, String)).toBe('—');
  });
});

describe('buildRecordsQuery', () => {
  const base = { from: '2026-01', to: '2026-12', unit: 'W5', metric: '', origin: 'all' as const, status: '' };

  test('includes metric, status, limit and offset filters', () => {
    const q = buildRecordsQuery({ ...base, metric: 'new_admit', status: 'ok', limit: 5000, offset: 100 });
    expect(q.get('unit')).toBe('W5');
    expect(q.get('metric')).toBe('new_admit');
    expect(q.get('status')).toBe('ok');
    expect(q.get('limit')).toBe('5000');
    expect(q.get('offset')).toBe('100');
  });

  test('omits unit=all and empty filters', () => {
    const q = buildRecordsQuery({ ...base, unit: 'all' });
    expect(q.has('unit')).toBe(false);
    expect(q.has('metric')).toBe(false);
    expect(q.has('status')).toBe(false);
    expect(q.get('origin')).toBe('all');
  });
});

describe('metricIdsForUnit', () => {
  test('adds metrics that exist only in loaded web rows', () => {
    const row = (metric: string): RecordRow => ({
      period: '2026-10',
      unit: 'W5',
      metric,
      value: 7,
      flag: 'ok',
      status: 'ok',
      origin: 'web',
      updatedBy: 'nurse3',
      updatedAt: '2026-10-31T00:00:00Z',
      version: 1,
    });
    const ids = metricIdsForUnit(['new_admit', 'obs', 'new_admit'], [row('opd1_surgery'), row('new_admit')], 'W5');
    expect(ids).toEqual(['new_admit', 'obs', 'opd1_surgery']);
  });
});

describe('sumWithCoverage', () => {
  const row = (value: number | null, period = '2026-01'): RecordRow => ({
    period,
    unit: 'W5',
    metric: 'a',
    value,
    flag: value === null ? 'no_data' : 'ok',
    status: value === null ? 'no_data' : 'ok',
    origin: 'seed',
    updatedBy: null,
    updatedAt: null,
    version: 1,
  });

  test('counts only months with data and keeps zero', () => {
    expect(sumWithCoverage([row(10), undefined, row(null), row(0)])).toEqual({ total: 10, covered: 2 });
  });

  test('returns null total when no month has data', () => {
    expect(sumWithCoverage([undefined, row(null)])).toEqual({ total: null, covered: 0 });
  });
});
