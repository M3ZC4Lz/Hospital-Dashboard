import { describe, expect, it } from 'vitest';
import { buildTableSearchParams, parseTableQuery } from './tableQuery';
import type { DataQuery } from './tableQuery';

describe('tableQuery', () => {
  it('round-trips a multi-period multi-unit query through URL params', () => {
    const query: DataQuery = {
      unitId: 'ALL',
      metricId: 'new_admit',
      period: '2026-10',
      periods: ['2026-09', '2026-10'],
      unitIds: ['W5', 'W6'],
    };
    const params = buildTableSearchParams(query);
    expect(params.get('tfrom')).toBe('2026-09');
    expect(params.get('tto')).toBe('2026-10');
    expect(params.get('tunits')).toBe('W5,W6');
    const parsed = parseTableQuery(`?${params.toString()}`);
    expect(parsed).toEqual(query);
  });

  it('ignores unknown units and invalid ranges and rejects unknown metrics', () => {
    expect(
      parseTableQuery('?tunit=W5&tmetric=new_admit&tperiod=2026-10&tunits=W5,BOGUS&tfrom=bad&tto=2026-10'),
    ).toEqual({ unitId: 'W5', metricId: 'new_admit', period: '2026-10' });
    expect(parseTableQuery('?tunit=W5&tmetric=not_real&tperiod=2026-10')).toBeNull();
    expect(parseTableQuery('?tunit=W5&tmetric=new_admit&tperiod=bad')).toBeNull();
  });
});
