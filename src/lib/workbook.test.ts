// @ts-expect-error -- app tsconfig ไม่ได้โหลดชนิดข้อมูลของ Node แต่เทสต์รันบน Node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { findPeriodColumn, resolveSheetHighlight } from './workbook';
import type { WorkbookData } from './workbook';

const wb = JSON.parse(readFileSync('server/assets/workbook.json', 'utf8')) as WorkbookData;
const sheet = (name: string) => wb.sheets.find((s) => s.name.trim() === name.trim())!;

describe('resolveSheetHighlight', () => {
  it('matches dotless Thai month headers in ICU, OPD 2, and ยอดรวมแผนก', () => {
    expect(findPeriodColumn(sheet('ICU '), '2026-10')).toBe(13);
    expect(findPeriodColumn(sheet('OPD 2'), '2026-10')).toBe(11);
    expect(findPeriodColumn(sheet('ยอดรวมแผนก'), '2026-10')).toBe(11);
  });

  it('scopes multi-year horizontal sheet (ไตเทียม) to 2569 columns and row labels in col 191', () => {
    const res = resolveSheetHighlight(sheet('ไตเทียม'), {
      periods: ['2026-10'],
      focusPeriod: '2026-10',
      metricId: 'kt_sessions',
      metricName: 'ผู้รับบริการไตเทียม (ครั้ง)',
      metricShort: 'ไตเทียม (ครั้ง)',
      unitId: 'KT',
      unitShort: 'ไตเทียม',
      expectedValues: { '2026-10': 933 },
    });
    expect(res.focus).toEqual({ row: 4, col: 201 });
    expect(res.targetCells).toEqual([{ row: 4, col: 201 }]);
  });

  it('scopes multi-year vertical sheet (ปชส.) to the matching BE year block', () => {
    const res25 = resolveSheetHighlight(sheet('ปชส.'), {
      periods: ['2025-10'],
      focusPeriod: '2025-10',
      metricId: 'hosp_visitors_visit',
      metricName: 'ผู้มารับบริการทั้งหมด (ครั้ง)',
      metricShort: 'ผู้รับบริการ (ครั้ง)',
      unitId: 'HOSP',
      unitShort: 'รพ.',
      expectedValues: { '2025-10': 4103 },
    });
    expect(res25.focus).toEqual({ row: 61, col: 11 });
  });

  it('highlights transposed sheet 69 by month row and ward column', () => {
    const res = resolveSheetHighlight(sheet('69'), {
      periods: ['2026-09', '2026-10'],
      focusPeriod: '2026-10',
      metricId: 'ward_bed_days',
      metricName: 'วันนอนหอผู้ป่วย',
      metricShort: 'วันนอน',
      unitId: 'W6',
      unitShort: 'W.6',
      expectedValues: { '2026-09': 327, '2026-10': 300 },
    });
    expect(res.focus?.col).toBe(3);
    expect(res.highlightCols).toEqual([3]);
    expect(res.highlightRows.length).toBe(2);
    expect(res.targetCells).toHaveLength(2);
  });

  it('disambiguates duplicate numeric values using row label keywords (W6 discharge 95 vs new_admit 95, ER surgery 19 vs obgyn 19)', () => {
    const w6Dis = resolveSheetHighlight(sheet('W.6'), {
      periods: ['2026-10'],
      focusPeriod: '2026-10',
      metricId: 'discharge',
      metricName: 'จำหน่าย',
      metricShort: 'จำหน่าย',
      unitId: 'W6',
      unitShort: 'W.6',
      expectedValues: { '2026-10': 95 },
    });
    expect(w6Dis.focus).toEqual({ row: 7, col: 11 });

    const erSurg = resolveSheetHighlight(sheet('ER'), {
      periods: ['2026-10'],
      focusPeriod: '2026-10',
      metricId: 'er_surgery',
      metricName: 'ศัลยกรรม (ER)',
      metricShort: 'ศัลยกรรม',
      unitId: 'ER',
      unitShort: 'ER',
      expectedValues: { '2026-10': 19 },
    });
    expect(erSurg.focus).toEqual({ row: 6, col: 11 });
  });
});
