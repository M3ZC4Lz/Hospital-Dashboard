import { DATA, METRIC_MAP, MONTHLY_2026, shiftPeriod, sumCells } from './model';

export const FLOW = [
  'ข้อมูลผู้ป่วย',
  'ลงทะเบียน',
  'คัดกรอง',
  'พบแพทย์',
  'การรักษา',
  'เภสัช / ห้องแล็บ',
  'จำหน่าย',
  'ติดตามผล',
];

export const EVENT_DEFS: { unit: string; metric: string; label: string }[] = [
  { unit: 'OPD2', metric: 'identity_error', label: 'ระบุตัวตนผิดพลาด' },
  { unit: 'OPD2', metric: 'fall', label: 'พลัดตก หกล้ม (OPD)' },
  { unit: 'OPD2', metric: 'sharps_injury', label: 'ของมีคมบาด/ทิ่มตำ' },
  { unit: 'OPD2', metric: 'adverse_waiting', label: 'อาการไม่พึงประสงค์ระหว่างรอ' },
  { unit: 'ICU', metric: 'icu_med_error', label: 'Med Error (ICU)' },
  { unit: 'ICU', metric: 'icu_ir', label: 'รายงานอุบัติการณ์ (ICU)' },
];

export const DEPT_UNITS: { unit: string; metric: string; label: string }[] = [
  { unit: 'OPD1', metric: 'service_person', label: 'OPD 1' },
  { unit: 'OPD2', metric: 'service_person', label: 'OPD 2' },
  { unit: 'ER', metric: 'service_person', label: 'ER' },
  { unit: 'KT', metric: 'kt_patients_person', label: 'ไตเทียม' },
  { unit: 'OR', metric: 'or_patients', label: 'OR' },
  { unit: 'PORTER', metric: 'porter_patients', label: 'ศูนย์เปล' },
  { unit: 'W5', metric: 'new_admit', label: 'W.5' },
  { unit: 'W6', metric: 'new_admit', label: 'W.6' },
  { unit: 'NS', metric: 'new_admit', label: 'NS' },
  { unit: 'ICU', metric: 'icu_patients_total', label: 'ICU' },
  { unit: 'LR', metric: 'lr_deliveries', label: 'LR' },
  { unit: 'W4', metric: 'w4_patients', label: 'W.4' },
];

export function readDashboardView() {
  const p = new URLSearchParams(window.location.search);
  const rawFrom = p.get('from');
  const rawTo = p.get('to');
  let from = rawFrom && MONTHLY_2026.includes(rawFrom) ? rawFrom : MONTHLY_2026[0];
  let to = rawTo && MONTHLY_2026.includes(rawTo) ? rawTo : MONTHLY_2026[MONTHLY_2026.length - 1];
  if (from > to) [from, to] = [to, from];
  const metric = p.get('metric');
  const unit = p.get('unit');
  const category = p.get('category');
  const units = p.get('units');
  return {
    from,
    to,
    metricId: metric && METRIC_MAP.has(metric) ? metric : 'hosp_visitors_visit',
    unitId: unit && DATA.units.some((u) => u.id === unit) ? unit : 'HOSP',
    category: category && (category === 'all' || category in DATA.categories) ? category : 'all',
    unitFilter: units ? units.split(',').filter((id) => DATA.units.some((u) => u.id === id)) : [],
    compare: p.get('compare') !== '0',
  };
}

export function deltaFor(metricId: string, units: string[], periods: string[], mode: 'sum' | 'avg_month') {
  const prev = periods.map((p) => shiftPeriod(p, -12));
  const now = sumCells(units, metricId, periods);
  const before = sumCells(units, metricId, prev);
  if (!now.present || !before.present) return null;
  const nowValue = mode === 'avg_month' ? now.total / now.present : now.total;
  const beforeValue = mode === 'avg_month' ? before.total / before.present : before.total;
  if (!beforeValue) return null;
  return { pct: ((nowValue - beforeValue) / beforeValue) * 100, baseYear: prev[0] };
}
