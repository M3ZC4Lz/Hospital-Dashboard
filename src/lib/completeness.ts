import type { Row, Status } from './model';

export interface CompletenessCell {
  unit: string;
  period: string;
  expected: number;
  filled: number;
  pending: number;
  notApplicable: number;
  state: 'complete' | 'partial' | 'empty' | 'not_open';
}

const FILLED: ReadonlySet<Status> = new Set<Status>(['ok', 'zero', 'check']);

/** รายการงวดย้อนหลัง count เดือน รวม end */
export function recentPeriods(end: string, count: number): string[] {
  const [year, month] = end.split('-').map(Number);
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(year, month - 1 - i, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}

/**
 * ตารางความครบถ้วน หน่วยงาน × งวด
 * expected = ตัวชี้วัดที่หน่วยนั้นเคยส่งค่าหรือระบุว่าไม่มีข้อมูล (ไม่นับรายการที่ "ไม่เกี่ยวข้อง" ทุกงวด)
 */
export function completenessMatrix(
  rows: Row[],
  units: string[],
  periods: string[],
  startsAt: Record<string, string> = {},
): CompletenessCell[] {
  const expected = new Map<string, Set<string>>();
  const statuses = new Map<string, Map<string, Status>>();

  for (const [period, unit, metric, , status] of rows) {
    if (status !== 'na') {
      let set = expected.get(unit);
      if (!set) {
        set = new Set<string>();
        expected.set(unit, set);
      }
      set.add(metric);
    }
    const cellKey = `${unit}|${period}`;
    let forPeriod = statuses.get(cellKey);
    if (!forPeriod) {
      forPeriod = new Map<string, Status>();
      statuses.set(cellKey, forPeriod);
    }
    forPeriod.set(metric, status);
  }

  const out: CompletenessCell[] = [];
  for (const unit of units) {
    const metrics = expected.get(unit) ?? new Set<string>();
    const start = startsAt[unit];
    for (const period of periods) {
      if (start && period < start) {
        out.push({
          unit,
          period,
          expected: metrics.size,
          filled: 0,
          pending: 0,
          notApplicable: 0,
          state: 'not_open',
        });
        continue;
      }
      const cells = statuses.get(`${unit}|${period}`) ?? new Map<string, Status>();
      let filled = 0;
      let notApplicable = 0;
      for (const metric of metrics) {
        const status = cells.get(metric);
        if (status && FILLED.has(status)) filled += 1;
        else if (status === 'na') notApplicable += 1;
      }
      const pending = metrics.size - filled - notApplicable;
      out.push({
        unit,
        period,
        expected: metrics.size,
        filled,
        pending: Math.max(0, pending),
        notApplicable,
        state: filled === 0 ? 'empty' : pending > 0 ? 'partial' : 'complete',
      });
    }
  }
  return out;
}

/** งวดล่าสุดที่หน่วยนั้นมีข้อมูล */
export function latestFilled(cells: CompletenessCell[], unit: string): string | null {
  let latest: string | null = null;
  for (const cell of cells) {
    if (cell.unit === unit && cell.filled > 0 && (latest === null || cell.period > latest)) latest = cell.period;
  }
  return latest;
}
