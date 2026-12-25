import bench from '../data/benchmarks.json';
import sampleBench from '../data/sample/benchmarks.json';
import { IS_SAMPLE_DATA, METRIC_MAP, cell } from './model';
import type { RoleId } from './model';

export type RateGroup = 'icu' | 'ipd' | 'ob';

export interface RateDef {
  id: string;
  group: RateGroup;
  label: string;
  formula: string;
  /** หน่วยงานต้นทางของตัวตั้ง/ตัวหาร */
  units: string[];
  num: string[];
  den: string[];
  /** 100 = ร้อยละ, 1000 = ต่อ 1,000 หน่วย */
  scale: 100 | 1000;
  unitLabel: string;
  /** ตัวชี้วัดที่เปิดตารางข้อมูลเมื่อคลิก */
  openMetric: string;
  direction: 'lower' | 'higher';
  note: string;
  /** สถานะนิยาม: ทุกอัตรายังรอยืนยันกับผู้รับผิดชอบข้อมูล */
  definitionStatus: 'pending' | 'confirmed';
  /** สิ่งที่ต้องยืนยันเกี่ยวกับฐานตัวตั้ง/ตัวหาร */
  definitionNote: string;
}

export const RATE_GROUP_LABEL: Record<RateGroup, string> = {
  icu: 'อัตราการติดเชื้อที่สัมพันธ์กับอุปกรณ์ (ICU)',
  ipd: 'อัตราผลลัพธ์ผู้ป่วยใน',
  ob: 'อัตราสูติกรรมและทารกแรกเกิด',
};

export const DEFINITION_PENDING_LABEL = 'รอยืนยันนิยาม';

/**
 * นิยามอัตรา: ตัวตั้ง ÷ ตัวหาร × scale
 * ทุกอัตราคำนวณจากตัวตั้งและตัวหารจริงในชุดข้อมูล ไม่ใช้ค่าคงที่
 *
 * หมายเหตุการทวนนิยาม (ส.ค. 2569):
 * - อัตราผ่าตัดคลอด: ฐานที่ใส่ไว้เป็น “จำนวนทารก” (คลอดทางช่องคลอด + ผ่าตัดคลอด)
 *   ไม่ใช่ “จำนวนมารดา” จึงเรียกเป็นสัดส่วนทารกผ่าตัดคลอด และรอฝ่ายยืนยันว่าจะใช้ฐานใด
 * - SSI: ฐานมาตรฐานคือผู้ป่วย/หัตถการที่อยู่ในการเฝ้าระวัง ไม่ใช่ผู้ป่วยหลังผ่าตัดทั้งหมดใน ICU
 *   ตอนนี้ใช้คู่ตัวตั้ง/ตัวหารของ ICU เพื่อให้หน่วยตรงกัน แต่ยังไม่ตรงนิยามเฝ้าระวัง SSI
 * - อัตราตาย: ฐานมาตรฐานของอัตราตายโรงพยาบาลคือ (จำหน่าย + ตาย)
 *   ตอนนี้ใช้จำหน่ายอย่างเดียว จึงรอยืนยันก่อนเผยแพร่
 */
const REAL_RATE_DEFS: RateDef[] = [
  {
    id: 'icu_vap',
    group: 'icu',
    label: 'VAP rate',
    formula: 'VAP ÷ วันใส่ท่อช่วยหายใจ × 1,000',
    units: ['ICU'],
    num: ['icu_vap'],
    den: ['icu_vent_days'],
    scale: 1000,
    unitLabel: 'ต่อ 1,000 วัน',
    openMetric: 'icu_vap',
    direction: 'lower',
    note: 'ปอดอักเสบจากการใช้เครื่องช่วยหายใจ',
    definitionStatus: 'pending',
    definitionNote: 'รอยืนยันว่าชีต ICU นับ “วันใส่ท่อ” เป็นวันอุปกรณ์จริง และนับ VAP เฉพาะผู้ใส่ท่อ',
  },
  {
    id: 'icu_clabsi',
    group: 'icu',
    label: 'CLABSI rate',
    formula: 'CLABSI ÷ วัน On C-Line × 1,000',
    units: ['ICU'],
    num: ['icu_clabsi'],
    den: ['icu_cline_days'],
    scale: 1000,
    unitLabel: 'ต่อ 1,000 วัน',
    openMetric: 'icu_clabsi',
    direction: 'lower',
    note: 'การติดเชื้อในกระแสเลือดจากสายสวนกลาง',
    definitionStatus: 'pending',
    definitionNote: 'รอยืนยันว่าตัวส่วนคือวันOn C-Line (ไม่ใช่จำนวนผู้ป่วยที่ใส่สาย)',
  },
  {
    id: 'icu_cauti',
    group: 'icu',
    label: 'CAUTI rate',
    formula: 'CAUTI ÷ วันใส่สายสวนปัสสาวะ × 1,000',
    units: ['ICU'],
    num: ['icu_cauti'],
    den: ['icu_catheter_days'],
    scale: 1000,
    unitLabel: 'ต่อ 1,000 วัน',
    openMetric: 'icu_cauti',
    direction: 'lower',
    note: 'การติดเชื้อทางเดินปัสสาวะจากการใส่สายสวน',
    definitionStatus: 'pending',
    definitionNote: 'รอยืนยันจำนวนวันใส่สายสวนรายเดือนว่าครบทุกเดือนหรือไม่',
  },
  {
    id: 'icu_ssi',
    group: 'icu',
    label: 'SSI rate (ฐาน ICU)',
    formula: 'SSI ÷ ผู้ป่วยหลังผ่าตัด (ICU) × 100',
    units: ['ICU'],
    num: ['icu_ssi'],
    den: ['icu_postop_patients'],
    scale: 100,
    unitLabel: '%',
    openMetric: 'icu_ssi',
    direction: 'lower',
    note: 'การติดเชื้อในแผลผ่าตัด — ฐานยังไม่ตรงนิยามเฝ้าระวัง',
    definitionStatus: 'pending',
    definitionNote:
      'นิยามมาตรฐาน SSI ใช้ฐาน “ผู้ป่วย/หัตถการที่เฝ้าระวัง” แยกตามชนิดผ่าตัด ไม่ใช่ผู้ป่วยหลังผ่าตัดทั้งหมดใน ICU — ต้องยืนยันว่าชีต ICU เก็บ SSI ของหอใดและเฝ้าระวังหัตถการใด',
  },
  {
    id: 'ipd_readmit',
    group: 'ipd',
    label: 'Readmit rate',
    formula: 'Readmit ÷ ผู้ป่วยจำหน่าย (W.5+W.6) × 100',
    units: ['W5', 'W6'],
    num: ['readmit'],
    den: ['discharge'],
    scale: 100,
    unitLabel: '%',
    openMetric: 'readmit',
    direction: 'lower',
    note: 'ผู้ป่วยกลับมารักษาซ้ำภายใน 28 วัน',
    definitionStatus: 'pending',
    definitionNote:
      'ต้องยืนยันกรอบเวลา Readmit (28 วัน หรือตามที่ฝ่ายกำหนด) และฐานจำหน่ายเฉพาะ W.5+W.6 เพราะ NS ไม่มีข้อมูล Readmit',
  },
  {
    id: 'ipd_death',
    group: 'ipd',
    label: 'อัตราตาย (W.5+W.6)',
    formula: 'เสียชีวิต ÷ ผู้ป่วยจำหน่าย (W.5+W.6) × 100',
    units: ['W5', 'W6'],
    num: ['death'],
    den: ['discharge'],
    scale: 100,
    unitLabel: '%',
    openMetric: 'death',
    direction: 'lower',
    note: 'เฉพาะหอที่มีข้อมูลจำหน่ายทั้งตัวตั้งและตัวหาร',
    definitionStatus: 'pending',
    definitionNote:
      'อัตราตายโรงพยาบาลมาตรฐานหารด้วย (จำหน่าย + ตาย) เพราะผู้ที่เสียชีวิตอาจไม่ถูกนับในช่องจำหน่าย — ต้องยืนยันว่าชีตนี้รวมผู้ตายไว้แล้วหรือไม่',
  },
  {
    id: 'icu_death',
    group: 'ipd',
    label: 'อัตราตาย (ICU)',
    formula: 'เสียชีวิต ÷ จำหน่าย (ICU) × 100',
    units: ['ICU'],
    num: ['icu_dead'],
    den: ['icu_discharge'],
    scale: 100,
    unitLabel: '%',
    openMetric: 'icu_dead',
    direction: 'lower',
    note: 'ใช้คู่ตัวตั้ง/ตัวหารของ ICU เดียวกัน',
    definitionStatus: 'pending',
    definitionNote:
      'ฐานควรเป็น (จำหน่าย + ตาย) ของ ICU — ปัจจุบันใช้จำหน่ายอย่างเดียว และตัวหารเดือนส่วนใหญ่เป็น 0 จึงยังสรุปไม่ได้',
  },
  {
    id: 'ob_csection',
    group: 'ob',
    label: 'สัดส่วนทารกผ่าตัดคลอด',
    formula: 'ทารกผ่าตัดคลอด ÷ ทารกเกิดมีชีพทั้งหมด × 100',
    units: ['LR'],
    num: ['lr_newborn_csection'],
    den: ['lr_newborn_vaginal', 'lr_newborn_csection'],
    scale: 100,
    unitLabel: '%',
    openMetric: 'lr_newborn_csection',
    direction: 'lower',
    note: 'ฐานเป็นจำนวนทารก ไม่ใช่จำนวนมารดา',
    definitionStatus: 'pending',
    definitionNote:
      'ฐานที่ถูกต้องขึ้นกับว่าจะรายงานระดับใด: อัตราผ่าตัดคลอดระดับมารดา = มารดาที่ผ่าตัด ÷ ผู้คลอดทั้งหมด (มี lr_deliveries) ส่วนที่แสดงตอนนี้คือระดับทารก (ทารกผ่าตัดคลอด ÷ ทารกเกิดมีชีพ) — รอฝ่ายยืนยันก่อนเปลี่ยนชื่อเป็น “อัตราผ่าตัดคลอด”',
  },
  {
    id: 'ob_lbw',
    group: 'ob',
    label: 'ทารกน้ำหนัก <2,500 ก.',
    formula: '(ครบกำหนด + ก่อนกำหนด) ÷ ทารกเกิดมีชีพทั้งหมด × 100',
    units: ['LR'],
    num: ['lr_lbw_term', 'lr_lbw_preterm'],
    den: ['lr_newborn_vaginal', 'lr_newborn_csection'],
    scale: 100,
    unitLabel: '%',
    openMetric: 'lr_lbw_term',
    direction: 'lower',
    note: 'รวมทั้งครบกำหนดและก่อนกำหนด',
    definitionStatus: 'pending',
    definitionNote:
      'ต้องยืนยันว่าตัวตั้งของทั้งสองช่องไม่ทับซ้อนกัน (ครบกำหนด/ก่อนกำหนดเป็นกลุ่มแยก) และฐานคือทารกเกิดมีชีพทั้งหมด',
  },
  {
    id: 'ob_vacuum',
    group: 'ob',
    label: 'ใช้ Vacuum',
    formula: 'ทารกคลอดด้วย Vacuum ÷ ทารกคลอดทางช่องคลอด × 100',
    units: ['LR'],
    num: ['lr_vacuum'],
    den: ['lr_newborn_vaginal'],
    scale: 100,
    unitLabel: '%',
    openMetric: 'lr_vacuum',
    direction: 'lower',
    note: 'ตัวหารคือทารกคลอดทางช่องคลอด',
    definitionStatus: 'pending',
    definitionNote: 'รอยืนยันว่าจำนวน Vacuum เป็น “ราย” ที่อยู่ในกลุ่มคลอดทางช่องคลอดเดียวกัน',
  },
  {
    id: 'ob_forceps',
    group: 'ob',
    label: 'ใช้ Forceps',
    formula: 'ทารกคลอดด้วย Forceps ÷ ทารกคลอดทางช่องคลอด × 100',
    units: ['LR'],
    num: ['lr_forceps'],
    den: ['lr_newborn_vaginal'],
    scale: 100,
    unitLabel: '%',
    openMetric: 'lr_forceps',
    direction: 'lower',
    note: 'ตัวหารคือทารกคลอดทางช่องคลอด',
    definitionStatus: 'pending',
    definitionNote: 'รอยืนยันว่าจำนวน Forceps เป็น “ราย” ที่อยู่ในกลุ่มคลอดทางช่องคลอดเดียวกัน',
  },
];

/**
 * โหมดข้อมูลทดสอบ: ชุดทดสอบมีตัวตั้ง/ตัวหารครบทุกเดือนและกำหนดเกณฑ์เป้าหมายไว้แล้ว
 * จึงถือว่านิยามconfirmed สำหรับชุดทดสอบ ส่วนข้อมูลจริงยังคง “รอยืนยันนิยาม”
 */
export const RATE_DEFS: RateDef[] = IS_SAMPLE_DATA
  ? REAL_RATE_DEFS.map((def): RateDef => ({
      ...def,
      definitionStatus: 'confirmed',
      definitionNote: `นิยามตรงกับสูตรที่ใช้ในชุดทดสอบ: ${def.formula}`,
    }))
  : REAL_RATE_DEFS;

type BenchEntry = number | { value: number; source?: string; confirmed?: boolean };
interface BenchFile {
  meta?: { source?: string; confirmed?: boolean; note?: string };
  targets?: Record<string, BenchEntry>;
  beds?: Record<string, BenchEntry>;
}

const BENCH = (IS_SAMPLE_DATA ? sampleBench : bench) as BenchFile;

function benchValue(entry: BenchEntry | undefined): number | null {
  if (typeof entry === 'number') return Number.isFinite(entry) ? entry : null;
  if (entry && typeof entry.value === 'number' && Number.isFinite(entry.value)) return entry.value;
  return null;
}

function benchConfirmed(entry: BenchEntry | undefined): boolean {
  if (typeof entry === 'number') return true;
  if (!entry) return false;
  // ค่าแบบตัวเลขล้วนในชุดตัวอย่างถือว่าเป็นค่าที่ตั้งไว้สำหรับทดสอบ
  return entry.confirmed === true;
}

export const BEDS: Record<string, number> = Object.fromEntries(
  Object.entries(BENCH.beds ?? {})
    .map(([unit, entry]) => [unit, benchValue(entry)] as const)
    .filter(([, v]) => v !== null),
) as Record<string, number>;

/** เตียงใช้คำนวณได้เมื่อฝ่ายการพยาบาลยืนยันแล้ว (โหมดข้อมูลทดสอบถือว่ายืนยันไว้สำหรับทดสอบ) */
function bedConfirmed(unit: string): boolean {
  return IS_SAMPLE_DATA || benchConfirmed(BENCH.beds?.[unit]);
}

/** เกณฑ์เป้าหมายยังไม่ยืนยัน — ห้ามนำมาแสดงผลผ่าน/ไม่ผ่านเหมือนเป็นค่าจริง */
export function isTargetPending(rateId: string): boolean {
  const entry = BENCH.targets?.[rateId];
  return entry !== undefined && !IS_SAMPLE_DATA && !benchConfirmed(entry);
}

export function targetFor(rateId: string): number | null {
  return benchValue(BENCH.targets?.[rateId]);
}

/** รายการค่าเตียง/เป้าหมายที่ยังไม่ได้รับการยืนยันจากฝ่ายการพยาบาล */
export function unconfirmedBenchmarks(): { beds: string[]; targets: string[]; fromSample: boolean } {
  if (IS_SAMPLE_DATA) return { beds: [], targets: [], fromSample: true };
  const beds = Object.keys(BENCH.beds ?? {}).filter((unit) => !benchConfirmed(BENCH.beds?.[unit]));
  const targets = Object.keys(BENCH.targets ?? {}).filter((id) => !benchConfirmed(BENCH.targets?.[id]));
  return { beds, targets, fromSample: BENCH.meta?.source === 'sample' };
}

/** อ่านค่าหนึ่งช่อง (หน่วย, ตัวชี้วัด, งวด) — แยกออกมาเพื่อให้เทสต์ฉีดข้อมูลจำลองได้ */
export type CellReader = (unit: string, metric: string, period: string) => number | null;

export const datasetReader: CellReader = (unit, metric, period) => {
  const row = cell(unit, metric, period);
  return row ? row[3] : null;
};

export interface RateValue {
  def: RateDef;
  num: number | null;
  den: number | null;
  value: number | null;
  /** จำนวนเดือนในช่วงที่เลือกซึ่งมีตัวส่วน */
  months: number;
  /** จำนวนเดือนที่ไม่มีตัวส่วนเลย */
  missingMonths: number;
  target: number | null;
  passes: boolean | null;
  /** มีเกณฑ์เป้าหมายแต่ยังไม่ได้รับการยืนยัน จึงยังไม่ตัดสินผ่าน/ไม่ผ่าน */
  targetPending: boolean;
  /** ตัวส่วนน้อยกว่า 30 จึงยังไม่ควรสรุปเป็นอัตรา */
  smallN: boolean;
}

function collect(units: string[], metricIds: string[], periods: string[], read: CellReader) {
  const perPeriod: { total: number; present: number }[] = [];
  for (const p of periods) {
    let total = 0;
    let present = 0;
    for (const id of metricIds) {
      for (const u of units) {
        const value = read(u, id, p);
        if (value === null || value === undefined) continue;
        total += value;
        present += 1;
      }
    }
    perPeriod.push({ total, present });
  }
  return perPeriod;
}

/**
 * คำนวณอัตราจากผลรวมของช่วงที่เลือก (ไม่เฉลี่ยอัตรารายเดือน)
 * @param read อ่านค่าช่องข้อมูล (ดีฟอลต์คือชุดข้อมูลจริง)
 * @param targetOverride เกณฑ์เป้าหมาย (undefined = ใช้จาก benchmarks.json)
 */
export function computeRate(
  def: RateDef,
  periods: string[],
  read: CellReader = datasetReader,
  targetOverride?: number | null,
): RateValue {
  const numSeries = collect(def.units, def.num, periods, read);
  const denSeries = collect(def.units, def.den, periods, read);
  // ตัวตั้งของเดือนที่ไม่มีตัวหารต้องไม่ถูกนับ ไม่งั้นอัตราจะสูงเกินจริง
  const numPresent = periods.some((_, i) => denSeries[i].present > 0 && numSeries[i].present > 0);
  const num = numPresent
    ? periods.reduce((sum, _, i) => (denSeries[i].present > 0 ? sum + numSeries[i].total : sum), 0)
    : null;
  const months = denSeries.filter((d) => d.present > 0).length;
  const missingMonths = periods.length - months;
  const den = months > 0 ? denSeries.reduce((a, d) => a + d.total, 0) : null;
  const value = num !== null && den !== null && den > 0 ? (num / den) * def.scale : null;
  const rawTarget = targetOverride === undefined ? targetFor(def.id) : targetOverride;
  const targetPending = targetOverride === undefined && rawTarget !== null && isTargetPending(def.id);
  const target = targetPending ? null : rawTarget;
  const passes =
    target === null || value === null ? null : def.direction === 'lower' ? value <= target : value >= target;
  return {
    def,
    num,
    den,
    value,
    months,
    missingMonths,
    target,
    passes,
    targetPending,
    smallN: den !== null && den > 0 && den < 30,
  };
}

export function computeRates(group: RateGroup, periods: string[]): RateValue[] {
  return RATE_DEFS.filter((d) => d.group === group).map((d) => computeRate(d, periods));
}

/** อัตราทั้งหมดที่คำนวณได้ในช่วงที่เลือก (ใช้สรุปสถานะข้อมูล) */
export function everyRateComputable(periods: string[]): RateValue[] {
  return RATE_DEFS.map((d) => computeRate(d, periods));
}

export type RateSort = 'priority' | 'high' | 'low';

export const RATE_SORT_LABEL: Record<RateSort, string> = {
  priority: 'ความสำคัญ (ต้องตรวจก่อน)',
  high: 'ค่ามาก → น้อย',
  low: 'ค่าน้อย → มาก',
};

/** ลำดับความสำคัญ: คำนวณไม่ได้ → ไม่ผ่านเกณฑ์ → ตัวส่วนน้อย → ปกติ */
export function priorityOf(row: { value: number | null; passes: boolean | null; smallN: boolean }): number {
  if (row.value === null) return 0;
  if (row.passes === false) return 1;
  if (row.smallN) return 2;
  return 3;
}

export function sortRateRows<T extends { value: number | null; passes: boolean | null; smallN: boolean; label: string }>(
  rows: T[],
  mode: RateSort,
): T[] {
  const copy = [...rows];
  if (mode === 'high') return copy.sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
  if (mode === 'low') return copy.sort((a, b) => (a.value ?? Infinity) - (b.value ?? Infinity));
  return copy.sort((a, b) => {
    const diff = priorityOf(a) - priorityOf(b);
    if (diff !== 0) return diff;
    return (b.value ?? -1) - (a.value ?? -1);
  });
}

export interface BedOccupancy {
  unit: string;
  label: string;
  beds: number | null;
  bedDays: number | null;
  /** จำนวนวันเตียงที่เปิดรับบริการในช่วงที่เลือก */
  bedCapacity: number | null;
  value: number | null;
}

const BED_UNITS: { unit: string; label: string; metric: string }[] = [
  { unit: 'W5', label: 'W.5', metric: 'ward_bed_days' },
  { unit: 'W6', label: 'W.6', metric: 'ward_bed_days' },
  { unit: 'NS', label: 'NS', metric: 'ward_bed_days' },
  { unit: 'W4', label: 'W.4', metric: 'ward_bed_days' },
  { unit: 'ICU', label: 'ICU', metric: 'icu_bed_days' },
];

function daysIn(period: string): number {
  const [y, m] = period.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

/**
 * อัตราครองเตียง ต้องมีจำนวนเตียงที่เปิดใช้ต่อหอ (apps/web/src/data/benchmarks.json → beds)
 * ถ้ายังไม่มีจำนวนเตียง จะคืน null เพื่อไม่ให้คำนวณเกินข้อมูล
 */
export function occupancyRows(
  periods: string[],
  read: CellReader = datasetReader,
  requireConfirmedBeds = !IS_SAMPLE_DATA,
  bedsMap: Record<string, number> = BEDS,
): BedOccupancy[] {
  const days = periods.reduce((a, p) => a + daysIn(p), 0);
  return BED_UNITS.map((b) => {
    const rawBeds = typeof bedsMap[b.unit] === 'number' && bedsMap[b.unit] > 0 ? bedsMap[b.unit] : null;
    const beds = rawBeds !== null && (!requireConfirmedBeds || bedConfirmed(b.unit)) ? rawBeds : null;
    let bedDays = 0;
    let present = 0;
    for (const p of periods) {
      const v = read(b.unit, b.metric, p);
      if (v === null || v === undefined) continue;
      bedDays += v;
      present += 1;
    }
    const capacity = beds === null || days === 0 ? null : beds * days;
    return {
      unit: b.unit,
      label: b.label,
      beds,
      bedDays: present ? bedDays : null,
      bedCapacity: capacity,
      value: capacity && present ? (bedDays / capacity) * 100 : null,
    };
  });
}

/** ตรวจสิทธิ์: อัตราที่ใช้ตัวชี้วัดหมวดคุณภาพเห็นได้เฉพาะผู้รับผิดชอบข้อมูลและผู้บริหาร */
export function rateVisible(role: RoleId, def: RateDef): boolean {
  if (role === 'data' || role === 'exec') return true;
  return [...def.num, ...def.den].every((id) => {
    const metric = METRIC_MAP.get(id);
    return !metric || metric.category !== 'quality';
  });
}
