
export type Status = 'ok' | 'zero' | 'awaiting' | 'no_data' | 'na' | 'check' | 'unparsed';
export type Agg = 'sum' | 'no_month_sum' | 'no_unit_sum' | 'rate' | 'point' | 'pending';
export type RoleId = 'nurse' | 'exec' | 'data';

export interface Metric {
  id: string;
  name: string;
  short: string;
  unit: string;
  agg: Agg;
  category: string;
  definition: string;
  status: 'approved' | 'pending';
  relationship: string | null;
  numerator: string | null;
  denominator: string | null;
  formula: string | null;
}

export interface UnitInfo {
  id: string;
  name: string;
  short: string;
  group: string;
  sourceSheet: string;
  startsAt?: string;
  note: string;
}

export type Row = [string, string, string, number | null, Status, number];

export interface Dataset {
  meta: {
    hospital: string;
    department: string;
    sourceFile: string;
    importedAt: string;
    dataVersion: string;
    yearBasis: string;
    yearBasisNote: string;
    coverageStart: string;
    coverageEnd: string;
    historyStart: string;
    monthsCovered: number;
    rowCount: number;
    sheetCount: number;
    privacy: string;
    suppressionDefaultN: number;
  };
  categories: Record<string, string>;
  units: UnitInfo[];
  metrics: Metric[];
  rows: Row[];
  sources: { sheet: string; role: string; note: string }[];
}

/** โหมดข้อมูลทดสอบ: รันด้วย `npm run dev:sample` (อ่าน src/data/sample) โดยไม่แตะข้อมูลจริง */
export const IS_SAMPLE_DATA = import.meta.env.VITE_DATASET === 'sample';

/** เมตาข้อมูลตั้งต้นก่อนได้รับข้อมูลจริงจาก API (โหมด API จะได้ข้อมูลจาก /api/dataset) */
const EMPTY_META: Dataset['meta'] = {
  hospital: 'โรงพยาบาลมิตรภาพสามัคคี',
  department: 'ฝ่ายการพยาบาล',
  sourceFile: '',
  importedAt: '',
  dataVersion: '',
  yearBasis: 'calendar',
  yearBasisNote: '',
  coverageStart: '2026-01',
  coverageEnd: '2026-10',
  historyStart: '2017-01',
  monthsCovered: 0,
  rowCount: 0,
  sheetCount: 0,
  privacy: '',
  suppressionDefaultN: 5,
};

export const DATA: Dataset = {
  meta: { ...EMPTY_META },
  categories: {},
  units: [],
  metrics: [],
  rows: [],
  sources: [],
};
export const META = DATA.meta;

export const METRIC_MAP = new Map<string, Metric>();
export const UNIT_MAP = new Map<string, UnitInfo>();

export const THAI_METRIC_LABEL: Record<string, string> = {};

/** โหลดชุดข้อมูลสำรองที่ฝังมากับแอป — ใช้เฉพาะโหมดไฟล์สำรอง/ข้อมูลทดสอบ หรือเมื่อเรียก API ไม่ได้ */
export async function loadEmbeddedDataset(): Promise<Dataset> {
  const raw = IS_SAMPLE_DATA
    ? (await import('../data/sample/dataset.json')).default
    : (await import('../data/dataset.json')).default;
  const next = raw as unknown as Dataset;
  applyDataset(next);
  return next;
}

function isFileModeStorage(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem('nursing.dataSource') === 'file';
  } catch {
    return false;
  }
}



export const TH_MONTHS = [
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
];
export const TH_MONTHS_SHORT = [
  'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.',
];

const NUMBER = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 2 });

export function nf(value: number | null | undefined, digits?: number): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  if (digits !== undefined) {
    return new Intl.NumberFormat('th-TH', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(value);
  }
  return NUMBER.format(value);
}

export function periodLabel(period: string): string {
  const [y, m] = period.split('-').map(Number);
  return `${TH_MONTHS[m - 1]} ${y + 543}`;
}

export function periodShort(period: string): string {
  const [y, m] = period.split('-').map(Number);
  return `${TH_MONTHS_SHORT[m - 1]} ${String(y + 543).slice(2)}`;
}

export function yearLabel(period: string): string {
  return `พ.ศ. ${Number(period.slice(0, 4)) + 543}`;
}

export function dateLabel(iso: string): string {
  const parts = iso.split('-').map(Number);
  if (parts.length < 3 || parts.some((n) => Number.isNaN(n))) return iso;
  const [y, m, d] = parts;
  return `${d} ${TH_MONTHS[m - 1]} ${y + 543}`;
}

export function quarterLabel(period: string): string {
  const [y, m] = period.split('-').map(Number);
  return `ไตรมาส ${Math.floor((m - 1) / 3) + 1}/${y + 543}`;
}

export function shiftPeriod(period: string, delta: number): string {
  const [y, m] = period.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function periodRange(from: string, to: string): string[] {
  const out: string[] = [];
  let cur = from;
  let guard = 0;
  while (cur <= to && guard < 400) {
    out.push(cur);
    cur = shiftPeriod(cur, 1);
    guard += 1;
  }
  return out;
}

export const ROW_MAP = new Map<string, Row>();
function rebuildRowMap(): void {
  ROW_MAP.clear();
  for (const row of DATA.rows) ROW_MAP.set(`${row[1]}|${row[2]}|${row[0]}`, row);
}
rebuildRowMap();

let pendingCells = new Set<string>();

/** ตั้งชุดช่องที่มีความขัดแย้งยังไม่ยืนยัน (key = หน่วย|ตัวชี้วัด|งวด) */
export function setPendingCells(keys: Set<string>): void {
  pendingCells = keys;
}

export function isPending(unit: string, metric: string, period: string): boolean {
  return pendingCells.has(`${unit}|${metric}|${period}`);
}

export function cell(unit: string, metric: string, period: string): Row | undefined {
  const row = ROW_MAP.get(`${unit}|${metric}|${period}`);
  if (row && isPending(unit, metric, period)) return [row[0], row[1], row[2], null, 'check', row[5]];
  return row;
}

export function valueOf(unit: string, metric: string, period: string): number | null {
  const row = cell(unit, metric, period);
  return row && row[3] !== null ? row[3] : null;
}

export function unitsWithMetric(metricId: string): string[] {
  return DATA.units.filter((u) => DATA.rows.some((r) => r[1] === u.id && r[2] === metricId)).map((u) => u.id);
}

export function metricsForUnit(unitId: string, role: RoleId): Metric[] {
  return DATA.metrics.filter(
    (m) => canViewMetric(role, m) && DATA.rows.some((r) => r[1] === unitId && r[2] === m.id),
  );
}

export function sumCells(unitIds: string[], metricId: string, periods: string[]) {
  let total = 0;
  let present = 0;
  let missing = 0;
  for (const u of unitIds) {
    for (const p of periods) {
      const row = cell(u, metricId, p);
      if (!row || row[3] === null) {
        missing += 1;
        continue;
      }
      total += row[3];
      present += 1;
    }
  }
  return { total, present, missing };
}

export function statusLabel(status: Status): string {
  switch (status) {
    case 'ok':
      return 'สมบูรณ์';
    case 'zero':
      return 'ศูนย์';
    case 'awaiting':
      return 'รอส่ง';
    case 'no_data':
      return 'ไม่มีข้อมูล';
    case 'na':
      return 'ไม่เกี่ยวข้อง';
    case 'check':
      return 'น่าสงสัย';
    default:
      return 'อ่านไม่ได้';
  }
}

export function aggLabel(agg: Agg): string {
  switch (agg) {
    case 'sum':
      return 'ผลรวมได้';
    case 'no_month_sum':
      return 'ห้ามรวมข้ามเดือน';
    case 'no_unit_sum':
      return 'ห้ามรวมข้ามหน่วยงาน';
    case 'rate':
      return 'อัตรา/ค่าเฉลี่ย';
    case 'point':
      return 'ค่า ณ สิ้นงวด';
    default:
      return 'รอตรวจสอบ';
  }
}

export function aggHint(metric: Metric): string {
  switch (metric.agg) {
    case 'sum':
      return 'รวมข้ามเดือนและข้ามหน่วยงานได้เมื่อหน่วยวัดเดียวกัน';
    case 'no_month_sum':
      return 'แสดงค่าจากข้อมูลรายเดือนที่นำเข้า ไม่รวมข้ามเดือน เพราะอาจเป็นบุคคลเดียวกัน';
    case 'no_unit_sum':
      return 'แสดงรายหน่วยงานเท่านั้น ไม่รวมข้ามหน่วยงาน';
    case 'rate':
      return 'ต้องคำนวณจากตัวตั้ง/ตัวหารตามนิยาม ไม่เฉลี่ยตัวอัตราโดยตรง';
    case 'point':
      return 'ใช้ค่าสิ้นงวด ไม่รวมสะสม';
    default:
      return 'ยังไม่ระบุชนิดการรวมยอด แสดงได้เฉพาะรายเดือน/รายหน่วยงาน';
  }
}

export function categoryLabel(id: string): string {
  return DATA.categories[id] ?? id;
}

export const ROLES: { id: RoleId; label: string; detail: string }[] = [
  {
    id: 'nurse',
    label: 'พยาบาลวิชาชีพ',
    detail: 'เห็นข้อมูลปริมาณงานและผู้ป่วยใน ไม่เห็นหมวดคุณภาพและความปลอดภัย',
  },
  {
    id: 'exec',
    label: 'ผู้บริหาร / ผู้อำนวยการ',
    detail: 'เห็นข้อมูลสรุปทุกหน่วยงานและหมวดคุณภาพและความปลอดภัย (อ่านอย่างเดียว)',
  },
  {
    id: 'data',
    label: 'ผู้รับผิดชอบข้อมูล',
    detail: 'เห็นทุกหมวด รวมเหตุการณ์คุณภาพและความปลอดภัย และแก้ไข/ยืนยันข้อมูลได้',
  },
];

export function canViewCategory(role: RoleId, categoryId: string): boolean {
  return categoryId !== 'quality' || role === 'data' || role === 'exec';
}

export function canViewMetric(role: RoleId, metric: Metric): boolean {
  return canViewCategory(role, metric.category);
}

export interface DisplayValue {
  text: string;
  suppressed: boolean;
  numeric: number | null;
}

/** การปกปิดค่าน้อย: ใช้กับหมวดคุณภาพและความปลอดภัย ค่า 0 จริงยังแสดงเป็น 0 */
export function display(metric: Metric, value: number | null, status: Status, threshold: number): DisplayValue {
  if (value === null) return { text: statusLabel(status), suppressed: false, numeric: null };
  if (metric.category === 'quality' && value > 0 && value < threshold) {
    return { text: `<${threshold}`, suppressed: true, numeric: value };
  }
  return { text: nf(value, Number.isInteger(value) ? 0 : 2), suppressed: false, numeric: value };
}

/** ผลรวมที่ต้องปกปิดเพิ่มเมื่อมีค่าที่ถูกปกปิดอยู่ในรายการ (กันการหาค่าโดยการลบกัน) */
export function aggregateDisplay(
  metric: Metric,
  values: number[],
  threshold: number,
): DisplayValue {
  const total = values.reduce((a, b) => a + b, 0);
  if (metric.category === 'quality' && values.some((v) => v > 0 && v < threshold)) {
    return { text: 'ปกปิด', suppressed: true, numeric: total };
  }
  return display(metric, total, total === 0 ? 'zero' : 'ok', threshold);
}

export function nowLabel(): string {
  const d = new Date();
  const date = `${d.getDate()} ${TH_MONTHS[d.getMonth()]} ${d.getFullYear() + 543}`;
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return `${date} ${time}`;
}

export const MONTHLY_2026 = periodRange(`${META.coverageStart.slice(0, 4)}-01`, META.coverageEnd);

/** ทุกงวดรายเดือนที่มีในฐานข้อมูลกลาง ตั้งแต่ historyStart ถึง coverageEnd */
export const ALL_PERIODS = periodRange(META.historyStart, META.coverageEnd);

/** แทนที่ข้อมูลจาก API โดยคง reference ของ array/Map เดิมไว้ให้หน้าจอที่ import ไปแล้ว */
export function applyDataset(next: Dataset): void {
  DATA.rows.splice(0, DATA.rows.length, ...next.rows);
  rebuildRowMap();
  Object.assign(DATA.meta, next.meta);
  DATA.sources.splice(0, DATA.sources.length, ...next.sources);
  DATA.categories = {};
  Object.assign(DATA.categories, next.categories ?? {});
  DATA.units.splice(0, DATA.units.length, ...(next.units ?? []));
  DATA.metrics.splice(0, DATA.metrics.length, ...(next.metrics ?? []));
  UNIT_MAP.clear();
  for (const u of DATA.units) UNIT_MAP.set(u.id, u);
  METRIC_MAP.clear();
  for (const m of DATA.metrics) METRIC_MAP.set(m.id, m);
  for (const key of Object.keys(THAI_METRIC_LABEL)) delete THAI_METRIC_LABEL[key];
  for (const m of DATA.metrics) THAI_METRIC_LABEL[m.id] = m.name;
  const monthly = periodRange(`${DATA.meta.coverageStart.slice(0, 4)}-01`, DATA.meta.coverageEnd);
  MONTHLY_2026.splice(0, MONTHLY_2026.length, ...monthly);
  const all = periodRange(DATA.meta.historyStart, DATA.meta.coverageEnd);
  ALL_PERIODS.splice(0, ALL_PERIODS.length, ...all);
}

export function niceCeil(value: number): number {
  if (value <= 0) return 1;
  const exp = Math.floor(Math.log10(value));
  const base = Math.pow(10, exp);
  const n = value / base;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return step * base;
}

// โหลดชุดข้อมูลสำรองเฉพาะเมื่อต้องใช้จริง: โหมดข้อมูลทดสอบ, ไฟล์สำรองในเครื่อง, หรือรันเทสต์
// โหมด API ปกติจะไม่ดาวน์โหลด dataset chunk เลย — รอรับข้อมูลจาก /api/dataset แทน
// (อยู่ท้ายไฟล์เพื่อให้ ROW_MAP/MONTHLY_2026 ฯลฯ ถูกประกาศครบก่อน)
if (IS_SAMPLE_DATA || isFileModeStorage() || import.meta.env.MODE === 'test') {
  await loadEmbeddedDataset();
}
