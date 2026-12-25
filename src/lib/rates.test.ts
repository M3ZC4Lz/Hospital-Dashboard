import { describe, expect, it } from 'vitest';
import { BEDS, RATE_DEFS, computeRate, occupancyRows, priorityOf, rateVisible, sortRateRows, targetFor, unconfirmedBenchmarks } from './rates';
import { IS_SAMPLE_DATA } from './model';
import type { CellReader, RateDef } from './rates';

const base: RateDef = {
  id: 'test_rate',
  group: 'icu',
  label: 'ทดสอบ',
  formula: 'ตัวตั้ง ÷ ตัวหาร × 100',
  units: ['ICU'],
  num: ['num_metric'],
  den: ['den_metric'],
  scale: 100,
  unitLabel: '%',
  openMetric: 'num_metric',
  direction: 'lower',
  note: '',
  definitionStatus: 'pending',
  definitionNote: 'รอยืนยัน',
};

const makeDef = (over: Partial<RateDef> = {}): RateDef => ({ ...base, ...over });

const reader = (cells: Record<string, number>): CellReader => (unit, metric, period) =>
  cells[`${unit}|${metric}|${period}`] ?? null;

describe('computeRate — ตัวหารและข้อมูลขาด', () => {
  it('คำนวณอัตราต่อ 1,000 หน่วยได้ถูกต้อง', () => {
    const def = makeDef({ scale: 1000, unitLabel: 'ต่อ 1,000 วัน' });
    const read = reader({
      'ICU|num_metric|2026-01': 2,
      'ICU|den_metric|2026-01': 400,
    });
    const r = computeRate(def, ['2026-01'], read, null);
    expect(r.value).toBe(5);
    expect(r.den).toBe(400);
    expect(r.num).toBe(2);
  });

  it('ตัวหารเป็นศูนย์ → คำนวณไม่ได้ ไม่ใช่ศูนย์ และไม่ตัดสินเกณฑ์', () => {
    const read = reader({
      'ICU|num_metric|2026-01': 3,
      'ICU|den_metric|2026-01': 0,
    });
    const r = computeRate(makeDef(), ['2026-01'], read, 2);
    expect(r.den).toBe(0);
    expect(r.value).toBeNull();
    expect(r.passes).toBeNull();
    expect(r.smallN).toBe(false);
  });

  it('ไม่มีตัวหารเลย → den เป็น null, นับเดือนที่ขาด และไม่สรุปค่า', () => {
    const read = reader({ 'ICU|num_metric|2026-01': 3 });
    const r = computeRate(makeDef(), ['2026-01', '2026-02'], read);
    expect(r.den).toBeNull();
    expect(r.months).toBe(0);
    expect(r.missingMonths).toBe(2);
    expect(r.value).toBeNull();
  });

  it('ข้อมูลขาดบางเดือน → ใช้เฉพาะเดือนที่มี และรายงานจำนวนเดือนที่ขาด', () => {
    const read = reader({
      'ICU|num_metric|2026-01': 1,
      'ICU|den_metric|2026-01': 50,
      'ICU|num_metric|2026-02': 2,
      'ICU|den_metric|2026-02': 50,
      'ICU|num_metric|2026-03': 5, // มีตัวตั้งแต่ไม่มีตัวหาร
    });
    const r = computeRate(makeDef(), ['2026-01', '2026-02', '2026-03'], read);
    expect(r.months).toBe(2);
    expect(r.missingMonths).toBe(1);
    expect(r.num).toBe(3);
    expect(r.den).toBe(100);
    expect(r.value).toBe(3);
  });

  it('ตัวตั้งหายทั้งช่วง → ไม่คำนวณ แม้มีตัวหาร', () => {
    const read = reader({ 'ICU|den_metric|2026-01': 100 });
    const r = computeRate(makeDef(), ['2026-01'], read);
    expect(r.num).toBeNull();
    expect(r.value).toBeNull();
  });

  it('ตัวส่วนน้อยกว่า 30 ถูกทำเครื่องหมาย smallN', () => {
    const read = reader({
      'ICU|num_metric|2026-01': 1,
      'ICU|den_metric|2026-01': 20,
    });
    expect(computeRate(makeDef(), ['2026-01'], read).smallN).toBe(true);
    const read30 = reader({
      'ICU|num_metric|2026-01': 1,
      'ICU|den_metric|2026-01': 30,
    });
    expect(computeRate(makeDef(), ['2026-01'], read30).smallN).toBe(false);
  });
});

describe('computeRate — เกณฑ์ผ่าน/ไม่ผ่าน', () => {
  it('ยิ่งน้อยยิ่งดี: 4% ผ่านเกณฑ์ 5%, 6% ไม่ผ่าน', () => {
    const read = (num: number) =>
      reader({ 'ICU|num_metric|2026-01': num, 'ICU|den_metric|2026-01': 100 });
    expect(computeRate(makeDef(), ['2026-01'], read(4), 5).passes).toBe(true);
    expect(computeRate(makeDef(), ['2026-01'], read(6), 5).passes).toBe(false);
  });

  it('ยิ่งมากยิ่งดี: 80% ไม่ผ่านเกณฑ์ 90%, 95% ผ่าน', () => {
    const def = makeDef({ direction: 'higher' });
    const read = (num: number) =>
      reader({ 'ICU|num_metric|2026-01': num, 'ICU|den_metric|2026-01': 100 });
    expect(computeRate(def, ['2026-01'], read(80), 90).passes).toBe(false);
    expect(computeRate(def, ['2026-01'], read(95), 90).passes).toBe(true);
  });

  it('ยังไม่กำหนดเกณฑ์ → passes เป็น null (ไม่ถือว่าผ่านหรือไม่ผ่าน)', () => {
    const read = reader({ 'ICU|num_metric|2026-01': 9, 'ICU|den_metric|2026-01': 100 });
    const r = computeRate(makeDef(), ['2026-01'], read, null);
    expect(r.target).toBeNull();
    expect(r.passes).toBeNull();
  });

  it('ค่าตรงเกณฑ์พอดีถือว่าผ่าน', () => {
    const read = reader({ 'ICU|num_metric|2026-01': 5, 'ICU|den_metric|2026-01': 100 });
    expect(computeRate(makeDef(), ['2026-01'], read, 5).passes).toBe(true);
  });
});

describe('computeRate — ตัวตั้ง/ตัวหารหลายตัวชี้วัด', () => {
  it('รวมตัวตั้งและตัวหารจากหลายตัวชี้วัด (ฐานแบบอัตราผ่าตัดคลอด)', () => {
    const def = makeDef({
      group: 'ob',
      units: ['LR'],
      num: ['lr_newborn_csection'],
      den: ['lr_newborn_vaginal', 'lr_newborn_csection'],
    });
    const read = reader({
      'LR|lr_newborn_csection|2026-10': 3,
      'LR|lr_newborn_vaginal|2026-10': 1,
    });
    const r = computeRate(def, ['2026-10'], read);
    expect(r.num).toBe(3);
    expect(r.den).toBe(4);
    expect(r.value).toBe(75);
  });

  it('รวมข้ามหน่วยงานตามที่นิยามระบุ (W.5 + W.6)', () => {
    const def = makeDef({
      group: 'ipd',
      units: ['W5', 'W6'],
      num: ['readmit'],
      den: ['discharge'],
    });
    const read = reader({
      'W5|readmit|2026-01': 2,
      'W6|readmit|2026-01': 1,
      'W5|discharge|2026-01': 60,
      'W6|discharge|2026-01': 40,
    });
    const r = computeRate(def, ['2026-01'], read);
    expect(r.num).toBe(3);
    expect(r.den).toBe(100);
    expect(r.value).toBe(3);
  });
});

describe('การจัดเรียง', () => {
  const row = (label: string, value: number | null, passes: boolean | null, smallN = false) => ({
    label,
    value,
    passes,
    smallN,
  });

  it('โหมดความสำคัญ: คำนวณไม่ได้ → ไม่ผ่านเกณฑ์ → ตัวส่วนน้อย → ปกติ', () => {
    const rows = [
      row('ปกติ', 5, null),
      row('ตัวส่วนน้อย', 4, null, true),
      row('ไม่ผ่าน', 9, false),
      row('คำนวณไม่ได้', null, null),
    ];
    expect(sortRateRows(rows, 'priority').map((r) => r.label)).toEqual([
      'คำนวณไม่ได้',
      'ไม่ผ่าน',
      'ตัวส่วนน้อย',
      'ปกติ',
    ]);
  });

  it('โหมดค่ามาก→น้อย และน้อย→มาก โดยค่าที่คำนวณไม่ได้ไปท้ายสุด', () => {
    const rows = [row('ก', 3, null), row('ข', null, null), row('ค', 8, null)];
    expect(sortRateRows(rows, 'high').map((r) => r.label)).toEqual(['ค', 'ก', 'ข']);
    expect(sortRateRows(rows, 'low').map((r) => r.label)).toEqual(['ก', 'ค', 'ข']);
  });

  it('priorityOf ให้ค่าตามสถานะ', () => {
    expect(priorityOf({ value: null, passes: null, smallN: false })).toBe(0);
    expect(priorityOf({ value: 1, passes: false, smallN: false })).toBe(1);
    expect(priorityOf({ value: 1, passes: null, smallN: true })).toBe(2);
    expect(priorityOf({ value: 1, passes: true, smallN: false })).toBe(3);
  });
});

describe('นิยามที่เพิ่งใส่ — ต้องมีป้ายรอยืนยัน', () => {
  it('ทุกอัตรามี definitionNote อธิบายฐานที่ต้องยืนยัน', () => {
    for (const def of RATE_DEFS) {
      expect(def.definitionNote.trim().length).toBeGreaterThan(0);
      expect(['pending', 'confirmed']).toContain(def.definitionStatus);
    }
  });

  it('อัตราผ่าตัดคลอดและ SSI ยังรอยืนยันนิยาม', () => {
    const csection = RATE_DEFS.find((d) => d.id === 'ob_csection');
    const ssi = RATE_DEFS.find((d) => d.id === 'icu_ssi');
    expect(csection?.definitionStatus).toBe('pending');
    expect(ssi?.definitionStatus).toBe('pending');
  });

  it('ฐานของอัตราผ่าตัดคลอดคือทารก (ช่องคลอด + ผ่าตัดคลอด)', () => {
    const csection = RATE_DEFS.find((d) => d.id === 'ob_csection')!;
    expect(csection.den).toEqual(['lr_newborn_vaginal', 'lr_newborn_csection']);
    expect(csection.label).toContain('ทารก');
  });

  it('ฐานของ SSI คือผู้ป่วยหลังผ่าตัดของ ICU และมีหมายเหตุว่ายังไม่ตรงนิยามเฝ้าระวัง', () => {
    const ssi = RATE_DEFS.find((d) => d.id === 'icu_ssi')!;
    expect(ssi.den).toEqual(['icu_postop_patients']);
    expect(ssi.definitionNote).toContain('เฝ้าระวัง');
  });
});

describe('สิทธิ์และอัตราครองเตียง', () => {
  it('พยาบาลไม่เห็นอัตราที่อิงตัวชี้วัดหมวดคุณภาพ แต่ผู้บริหารและผู้รับผิดชอบข้อมูลเห็น', () => {
    const vap = RATE_DEFS.find((d) => d.id === 'icu_vap')!;
    const csection = RATE_DEFS.find((d) => d.id === 'ob_csection')!;
    expect(rateVisible('nurse', vap)).toBe(false);
    expect(rateVisible('exec', vap)).toBe(true);
    expect(rateVisible('data', vap)).toBe(true);
    expect(rateVisible('nurse', csection)).toBe(true);
  });

  it('จำนวนเตียงที่ยังไม่ยืนยันต้องไม่ถูกนำมาคำนวณอัตราครองเตียง', () => {
    const read = reader({
      'W5|ward_bed_days|2026-01': 300,
      'ICU|icu_bed_days|2026-01': 20,
    });
    const rows = occupancyRows(['2026-01'], read);
    const w5 = rows.find((r) => r.unit === 'W5')!;
    expect(w5.bedDays).toBe(300);
    if (IS_SAMPLE_DATA) {
      expect(w5.beds).toBeGreaterThan(0);
      expect(w5.value).toBeCloseTo((300 / (w5.beds! * 31)) * 100, 4);
    } else {
      expect(w5.beds).toBeNull();
      expect(w5.value).toBeNull();
    }
    expect(rows.find((r) => r.unit === 'W6')?.value).toBeNull();
  });

  it('สูตรอัตราครองเตียงยังคำนวณถูกเมื่อใช้จำนวนเตียง (โหมดทดสอบ/ยืนยันแล้ว)', () => {
    const read = reader({
      'W5|ward_bed_days|2026-01': 300,
      'ICU|icu_bed_days|2026-01': 20,
    });
    const rows = occupancyRows(['2026-01'], read, false, { W5: 28 });
    const w5 = rows.find((r) => r.unit === 'W5')!;
    expect(w5.bedDays).toBe(300);
    expect(w5.beds).toBe(28);
    expect(w5.value).toBeCloseTo((300 / (28 * 31)) * 100, 4);
    expect(rows.find((r) => r.unit === 'W6')?.value).toBeNull();
  });

  it('เกณฑ์เป้าหมายที่ยังไม่ยืนยันต้องไม่ตัดสินผ่าน/ไม่ผ่าน', () => {
    const vap = RATE_DEFS.find((d) => d.id === 'icu_vap')!;
    const read = reader({
      'ICU|icu_vap|2026-01': 4,
      'ICU|icu_vent_days|2026-01': 100,
    });
    const r = computeRate(vap, ['2026-01'], read);
    if (IS_SAMPLE_DATA) {
      expect(r.target).toBeGreaterThan(0);
      expect(r.targetPending).toBe(false);
    } else {
      // โหมดจริงยังไม่มีการกำหนดเกณฑ์เป้าหมาย
      expect(r.target).toBeNull();
      expect(r.targetPending).toBe(false);
      expect(r.passes).toBeNull();
    }
  });

  it('โหมดใช้งานจริงไม่มีจำนวนเตียงหรือเกณฑ์เป้าหมายตัวอย่างปะปน', () => {
    const status = unconfirmedBenchmarks();
    if (!IS_SAMPLE_DATA) {
      expect(BEDS).toEqual({});
      expect(targetFor('icu_vap')).toBeNull();
      expect(status.beds).toEqual([]);
      expect(status.targets).toEqual([]);
      expect(status.fromSample).toBe(false);
    } else {
      expect(BEDS.W5).toBeGreaterThan(0);
      expect(targetFor('icu_vap')).toBeGreaterThan(0);
    }
  });
});
