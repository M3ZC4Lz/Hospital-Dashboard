import { describe, expect, test } from 'vitest';
import { completenessMatrix, latestFilled, recentPeriods } from './completeness';
import type { Row } from './model';

const row = (period: string, unit: string, metric: string, status: Row[4]): Row => [
  period,
  unit,
  metric,
  status === 'ok' || status === 'zero' ? 1 : null,
  status,
  0,
];

describe('recentPeriods', () => {
  test('คืนงวดย้อนหลังรวมงวดสุดท้าย และข้ามปีได้', () => {
    expect(recentPeriods('2026-02', 4)).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
  });
});

describe('completenessMatrix', () => {
  const rows: Row[] = [
    row('2026-09', 'W5', 'new_admit', 'ok'),
    row('2026-09', 'W5', 'discharge', 'no_data'),
    row('2026-09', 'W5', 'ipd_obgyn', 'na'),
    row('2026-10', 'W5', 'new_admit', 'ok'),
    row('2026-10', 'W5', 'discharge', 'ok'),
    row('2026-10', 'W5', 'ipd_obgyn', 'ok'),
  ];

  test('นับเฉพาะตัวชี้วัดที่หน่วยเคยรายงาน และแยกช่องที่ไม่เกี่ยวข้อง', () => {
    const cells = completenessMatrix(rows, ['W5'], ['2026-09', '2026-10']);
    expect(cells[0]).toMatchObject({ period: '2026-09', expected: 3, filled: 1, pending: 1, notApplicable: 1, state: 'partial' });
    expect(cells[1]).toMatchObject({ period: '2026-10', expected: 3, filled: 3, pending: 0, state: 'complete' });
  });

  test('งวดที่ไม่มีแถวเลยถือว่าขาด ไม่ใช่ศูนย์', () => {
    const cells = completenessMatrix(rows, ['W5'], ['2026-11']);
    expect(cells[0]).toMatchObject({ filled: 0, pending: 3, state: 'empty' });
  });

  test('หน่วยที่ไม่เคยส่งข้อมูลมี expected 0 และไม่ถูกนับว่าขาด', () => {
    const cells = completenessMatrix(rows, ['W6'], ['2026-09']);
    expect(cells[0]).toMatchObject({ expected: 0, filled: 0, pending: 0, state: 'empty' });
  });

  test('latestFilled คืนงวดล่าสุดที่มีข้อมูล', () => {
    const cells = completenessMatrix(rows, ['W5'], ['2026-09', '2026-10']);
    expect(latestFilled(cells, 'W5')).toBe('2026-10');
  });

  test('งวดก่อนหน่วยเปิดบริการไม่ถูกนับว่าขาด', () => {
    const cells = completenessMatrix(rows, ['W5'], ['2026-08', '2026-09'], { W5: '2026-09' });
    expect(cells[0]).toMatchObject({ state: 'not_open', pending: 0, filled: 0 });
    expect(cells[1].state).toBe('partial');
  });
});
