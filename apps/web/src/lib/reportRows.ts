import { METRIC_MAP, cell, shiftPeriod, statusLabel } from './model';
import type { Row } from './model';

export interface ReportRowDef {
  label: string;
  unit: string;
  metric: string;
  unitLabel: string;
}

export interface ComputedReportRow extends ReportRowDef {
  value: number | null;
  status: string;
  delta: number | null;
  total: number | null;
  totalAllowed: boolean;
  /** จำนวนเดือนในช่วงที่มีข้อมูลจริง (ไม่นับเดือนที่ขาดเป็น 0) */
  monthsCovered: number;
}

export const REPORT_ROWS: ReportRowDef[] = [
  { label: 'ผู้มารับบริการทั้งหมด', unit: 'HOSP', metric: 'hosp_visitors_visit', unitLabel: 'ครั้ง' },
  { label: 'ผู้ป่วยใน', unit: 'HOSP', metric: 'hosp_inpatients', unitLabel: 'ราย' },
  { label: 'วันนอนทั้งหมด', unit: 'HOSP', metric: 'hosp_bed_days', unitLabel: 'วัน' },
  { label: 'ผู้ป่วยนอก OPD 1', unit: 'OPD1', metric: 'service_person', unitLabel: 'คน' },
  { label: 'ผู้ป่วยนอก OPD 2', unit: 'OPD2', metric: 'service_person', unitLabel: 'คน' },
  { label: 'อุบัติเหตุ–ฉุกเฉิน ER', unit: 'ER', metric: 'service_person', unitLabel: 'คน' },
  { label: 'ผู้คลอด LR', unit: 'LR', metric: 'lr_deliveries', unitLabel: 'ราย' },
  { label: 'รับใหม่ W.5', unit: 'W5', metric: 'new_admit', unitLabel: 'ราย' },
  { label: 'รับใหม่ W.6', unit: 'W6', metric: 'new_admit', unitLabel: 'ราย' },
  { label: 'ผู้ป่วย ICU', unit: 'ICU', metric: 'icu_patients_total', unitLabel: 'ราย' },
  { label: 'ผู้รับบริการไตเทียม', unit: 'KT', metric: 'kt_patients_person', unitLabel: 'คน' },
  { label: 'ไตเทียม', unit: 'KT', metric: 'kt_sessions', unitLabel: 'ครั้ง' },
  { label: 'ห้องผ่าตัด OR', unit: 'OR', metric: 'or_patients', unitLabel: 'คน' },
  { label: 'จ่ายกลาง — ล้าง', unit: 'CSSD', metric: 'cssd_wash_pieces', unitLabel: 'ชิ้น' },
];

export type CellLookup = (unit: string, metric: string, period: string) => Readonly<Row> | undefined;

export function computeReportRows(
  period: string,
  periods: string[],
  readCell: CellLookup = cell,
): ComputedReportRow[] {
  const previous = shiftPeriod(period, -1);
  return REPORT_ROWS.map((row) => {
    const current = readCell(row.unit, row.metric, period);
    const value = current?.[3] ?? null;
    const prev = readCell(row.unit, row.metric, previous)?.[3] ?? null;
    let delta: number | null = null;
    if (value !== null && prev !== null && prev !== 0) delta = ((value - prev) / prev) * 100;

    const agg = METRIC_MAP.get(row.metric)?.agg ?? 'sum';
    const totalAllowed = agg === 'sum' || periods.length <= 1;
    let total: number | null = null;
    let monthsCovered = 0;
    if (totalAllowed) {
      const present = periods
        .map((p) => readCell(row.unit, row.metric, p)?.[3] ?? null)
        .filter((v): v is number => v !== null);
      monthsCovered = present.length;
      total = present.length ? present.reduce((sum, v) => sum + v, 0) : null;
    }

    return {
      ...row,
      value,
      status: current ? statusLabel(current[4]) : 'ไม่มีข้อมูล',
      delta,
      total,
      totalAllowed,
      monthsCovered,
    };
  });
}
