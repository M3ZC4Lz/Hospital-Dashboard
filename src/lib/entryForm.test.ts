import { describe, expect, test } from 'vitest';
import { buildEntryPayload, entryProgress, findEmptyOkMetrics, isPeriodEditable } from './entryForm';

describe('buildEntryPayload', () => {
  test('omits untouched metrics', () => {
    const payload = buildEntryPayload({
      a: { value: '5', flag: 'ok' },
    });
    expect(payload).toEqual([{ metric: 'a', value: 5, flag: 'ok' }]);
  });

  test('keeps explicit no_data with null value', () => {
    expect(buildEntryPayload({ b: { value: '', flag: 'no_data' } })).toEqual([
      { metric: 'b', value: null, flag: 'no_data' },
    ]);
  });

  test('drops text in non-ok flags', () => {
    expect(buildEntryPayload({ c: { value: '9', flag: 'na' } })[0].value).toBeNull();
  });

  test('detects empty values when flag is ok', () => {
    expect(
      findEmptyOkMetrics({
        a: { value: '  ', flag: 'ok' },
        b: { value: '0', flag: 'ok' },
        c: { value: '', flag: 'no_data' },
      }),
    ).toEqual(['a']);
  });
});

describe('entryProgress', () => {
  test('counts no_data as filled', () => {
    const r = entryProgress(['a', 'b'], [
      { metric: 'a', value: null, flag: 'no_data' },
      { metric: 'b', value: null, flag: 'ok' },
    ]);
    expect(r.filled).toBe(1);
    expect(r.missing).toEqual(['b']);
  });
});

describe('isPeriodEditable', () => {
  const today = new Date('2026-11-30T00:00:00Z');
  test('nurse edits current and previous month only', () => {
    expect(isPeriodEditable('nurse', '2026-11', today)).toBe(true);
    expect(isPeriodEditable('nurse', '2026-10', today)).toBe(true);
    expect(isPeriodEditable('nurse', '2026-09', today)).toBe(false);
    expect(isPeriodEditable('nurse', '2026-12', today)).toBe(false);
  });
  test('data edits any period including next year', () => {
    expect(isPeriodEditable('data', '2026-01', today)).toBe(true);
    expect(isPeriodEditable('data', '2026-12', today)).toBe(true);
    expect(isPeriodEditable('data', '2027-01', today)).toBe(true);
    expect(isPeriodEditable('data', '2028-10', today)).toBe(true);
  });
});
