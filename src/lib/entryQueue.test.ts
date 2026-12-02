import { describe, expect, test } from 'vitest';
import { mergeQueue } from './entryQueue';
import type { QueuedEntry } from './entryQueue';

const item = (period: string, unit: string, value: number): QueuedEntry => ({
  id: `${period}|${unit}`,
  period,
  unit,
  confirmWarnings: false,
  values: [{ metric: 'new_admit', value, flag: 'ok' }],
  queuedAt: '2026-12-02T00:00:00.000Z',
});

describe('mergeQueue', () => {
  test('เก็บงวด/หน่วยอื่นไว้ และแทนที่รายการเดียวกัน', () => {
    const queue = [item('2026-11', 'W5', 1), item('2026-11', 'W6', 2)];
    const next = mergeQueue(queue, item('2026-11', 'W5', 9));
    expect(next).toHaveLength(2);
    expect(next.find((x) => x.unit === 'W5')?.values[0]).toMatchObject({ value: 9 });
    expect(next.find((x) => x.unit === 'W6')?.values[0]).toMatchObject({ value: 2 });
  });

  test('เพิ่มรายการใหม่ได้', () => {
    expect(mergeQueue([], item('2026-11', 'W5', 1))).toHaveLength(1);
  });
});
