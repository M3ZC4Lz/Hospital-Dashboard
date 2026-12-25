import { describe, expect, it } from 'vitest';
import { computeReportRows, REPORT_ROWS } from './reportRows';

describe('computeReportRows', () => {
  it('รวมยอดสะสมข้ามเดือนเฉพาะตัวชี้วัดที่ agg เป็น sum เท่านั้น', () => {
    const map = new Map<string, number | null>([
      ['HOSP|hosp_visitors_visit|2026-01', 1000],
      ['HOSP|hosp_visitors_visit|2026-02', 1200],
      ['HOSP|hosp_inpatients|2026-01', 200],
      ['HOSP|hosp_inpatients|2026-02', 220],
      ['OPD1|service_person|2026-01', 500],
      ['OPD1|service_person|2026-02', 550],
    ]);
    const reader = (unit: string, metric: string, period: string) => {
      const key = `${unit}|${metric}|${period}`;
      if (!map.has(key)) return undefined;
      const v = map.get(key)!;
      return [period, unit, metric, v, v === null ? 'no_data' : 'ok', 0] as const;
    };

    const rows = computeReportRows('2026-02', ['2026-01', '2026-02'], reader);
    const visits = rows.find((r) => r.metric === 'hosp_visitors_visit')!;
    const inpatients = rows.find((r) => r.metric === 'hosp_inpatients')!;
    const opd1 = rows.find((r) => r.unit === 'OPD1' && r.metric === 'service_person')!;

    expect(visits.totalAllowed).toBe(true);
    expect(visits.total).toBe(2200);
    expect(visits.delta).toBeCloseTo(20);

    expect(inpatients.totalAllowed).toBe(false);
    expect(inpatients.total).toBeNull();
    expect(opd1.totalAllowed).toBe(false);
    expect(opd1.total).toBeNull();
  });

  it('เมื่อมีเพียง 1 เดือน ตัวชี้วัด no_month_sum ยังแสดงค่าของเดือนนั้นได้', () => {
    const reader = (unit: string, metric: string, period: string) =>
      unit === 'OPD1' && metric === 'service_person' && period === '2026-01'
        ? (['2026-01', 'OPD1', 'service_person', 500, 'ok', 0] as const)
        : undefined;

    const rows = computeReportRows('2026-01', ['2026-01'], reader);
    const opd1 = rows.find((r) => r.unit === 'OPD1' && r.metric === 'service_person')!;
    expect(opd1.totalAllowed).toBe(true);
    expect(opd1.total).toBe(500);
    expect(REPORT_ROWS.length).toBeGreaterThan(10);
  });

  it('เดือนที่ไม่มีข้อมูลต้องไม่ถูกนับเป็น 0 และรายงานจำนวนเดือนที่ครอบคลุม', () => {
    const reader = (unit: string, metric: string, period: string) => {
      if (unit !== 'HOSP' || metric !== 'hosp_visitors_visit') return undefined;
      if (period === '2026-01') return ['2026-01', unit, metric, 1000, 'ok', 0] as const;
      if (period === '2026-03') return ['2026-03', unit, metric, 0, 'ok', 0] as const;
      return undefined;
    };
    const rows = computeReportRows('2026-03', ['2026-01', '2026-02', '2026-03'], reader);
    const visits = rows.find((r) => r.metric === 'hosp_visitors_visit')!;
    expect(visits.total).toBe(1000);
    expect(visits.monthsCovered).toBe(2);
    expect(visits.value).toBe(0);
  });
});
