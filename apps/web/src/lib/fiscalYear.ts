/** ปีงบประมาณไทยจากงวด YYYY-MM (ต.ค. เป็นต้นไปนับเป็นปีงบประมาณถัดไป) */
export function thaiFiscalYearOf(period: string): number {
  const [y, m] = period.split('-').map(Number);
  const be = y + 543;
  return m >= 10 ? be + 1 : be;
}

function clampRange(
  start: string,
  end: string,
  availablePeriods: string[],
): { from: string; to: string } | null {
  const matched = availablePeriods.filter((p) => p >= start && p <= end);
  if (!matched.length) return null;
  return { from: matched[0], to: matched[matched.length - 1] };
}

/** ช่วงงวดของปีงบประมาณ พ.ศ. (ต.ค. ปีก่อน – ก.ย. ปีงบประมาณ) จำกัดตามงวดที่มีจริง */
export function fiscalYearRange(beYear: number, availablePeriods: string[]): { from: string; to: string } | null {
  const endCe = beYear - 543;
  return clampRange(`${endCe - 1}-10`, `${endCe}-09`, availablePeriods);
}

/** ช่วงงวดของปีปฏิทิน พ.ศ. (ม.ค. – ธ.ค.) จำกัดตามงวดที่มีจริง */
export function calendarYearRange(beYear: number, availablePeriods: string[]): { from: string; to: string } | null {
  const ce = beYear - 543;
  return clampRange(`${ce}-01`, `${ce}-12`, availablePeriods);
}
