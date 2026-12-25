import { describe, expect, it } from 'vitest';
import { ALL_CONFLICTS, pendingCellKeys } from './conflicts';

describe('pendingCellKeys', () => {
  it('ไม่ซ่อนเซลล์รายเดือนเมื่อรายการขัดแย้งเป็นการตรวจคอลัมน์รวม', () => {
    const totals = ALL_CONFLICTS.filter((c) => c.checkId === 'invalid-totals' && c.meta);
    expect(totals.length).toBeGreaterThan(0);
    const keys = pendingCellKeys({});
    for (const c of totals) {
      const cellKey = `${c.meta!.unit}|${c.meta!.metric}|${c.meta!.period}`;
      const otherReason = ALL_CONFLICTS.some(
        (o) => o.checkId !== 'invalid-totals' && o.checkId !== 'totals-verified' && o.meta &&
          `${o.meta.unit}|${o.meta.metric}|${o.meta.period}` === cellKey,
      );
      expect(keys.has(cellKey)).toBe(otherReason);
    }
  });

  it('ไม่ซ่อนเซลล์เมื่อความขัดแย้งเป็นระดับข้อมูล/นิยาม', () => {
    const meta = ALL_CONFLICTS.find((c) => c.meta);
    expect(meta).toBeDefined();
    expect(pendingCellKeys({}).size).toBe(0);
  });
});
