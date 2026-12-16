import { describe, expect, it } from 'vitest';
import { calendarYearRange, fiscalYearRange, thaiFiscalYearOf } from './fiscalYear';

describe('fiscalYear helpers', () => {
  const periods = [
    '2025-09',
    '2025-10',
    '2025-11',
    '2025-12',
    '2026-01',
    '2026-02',
    '2026-09',
    '2026-10',
  ];

  it('คำนวณปีงบประมาณไทยจากงวดได้ถูกต้อง (ต.ค. ขึ้นปีงบใหม่)', () => {
    expect(thaiFiscalYearOf('2025-09')).toBe(2568);
    expect(thaiFiscalYearOf('2025-10')).toBe(2569);
    expect(thaiFiscalYearOf('2026-09')).toBe(2569);
    expect(thaiFiscalYearOf('2026-10')).toBe(2570);
  });

  it('คืนช่วงปีงบประมาณและปีปฏิทินที่จำกัดตามงวดที่มีจริง', () => {
    expect(fiscalYearRange(2569, periods)).toEqual({ from: '2025-10', to: '2026-09' });
    expect(fiscalYearRange(2570, periods)).toEqual({ from: '2026-10', to: '2026-10' });
    expect(calendarYearRange(2569, periods)).toEqual({ from: '2026-01', to: '2026-10' });
  });
});
