import { describe, expect, test } from 'vitest';
import { toCsv } from './csv';
import { buildMatrix, formatCell } from './records';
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
      updatedBy: 'pilot-nurse',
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
});
