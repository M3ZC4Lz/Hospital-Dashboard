import { DATA, METRIC_MAP, periodRange } from './model';

export interface DataTargetItem {
  unitId: string;
  metricId: string;
  label?: string;
}

export interface DataQuery {
  unitId: string;
  metricId: string;
  period: string;
  periods?: string[];
  unitIds?: string[];
  items?: DataTargetItem[];
  aggregate?: 'sum';
  comparePreviousYear?: boolean;
}

export const TABLE_PARAMS = ['tunit', 'tmetric', 'tperiod', 'tfrom', 'tto', 'tunits', 'tsum', 'tcompare', 'titems'] as const;

const UNIT_IDS = new Set(DATA.units.map((u) => u.id));
const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function validPeriod(value: string | null): value is string {
  return value !== null && PERIOD_RE.test(value);
}

/** อ่านตัวชี้วัด/หน่วยงาน/งวดจาก query string (pure สำหรับทดสอบ) */
export function parseTableQuery(search: string): DataQuery | null {
  const params = new URLSearchParams(search);
  const unitId = params.get('tunit');
  const metricId = params.get('tmetric');
  const period = params.get('tperiod');
  if (!unitId || !metricId || !validPeriod(period) || !METRIC_MAP.has(metricId)) return null;
  if (unitId !== 'ALL' && !UNIT_IDS.has(unitId)) return null;

  const query: DataQuery = { unitId, metricId, period };
  if (params.get('tsum') === '1') query.aggregate = 'sum';
  if (params.get('tcompare') === '1') query.comparePreviousYear = true;
  const items = (params.get('titems') ?? '').split(',').map((part) => {
    const [unitId, metricId] = part.split('|');
    return { unitId, metricId };
  }).filter((it) => UNIT_IDS.has(it.unitId) && METRIC_MAP.has(it.metricId));
  if (items.length) query.items = items;
  const from = params.get('tfrom');
  const to = params.get('tto');
  if (validPeriod(from) && validPeriod(to)) {
    const periods = periodRange(from, to);
    if (periods.length) query.periods = periods;
  }
  const tunits = params.get('tunits');
  if (tunits) {
    const unitIds = [...new Set(tunits.split(',').filter((u) => UNIT_IDS.has(u)))];
    if (unitIds.length > 1) query.unitIds = unitIds;
  }
  return query;
}

/** สร้าง URL query params สำหรับตารางที่เปิดอยู่ */
export function buildTableSearchParams(query: DataQuery | null): URLSearchParams {
  const params = new URLSearchParams();
  if (!query) return params;
  params.set('tunit', query.unitId);
  params.set('tmetric', query.metricId);
  params.set('tperiod', query.period);
  if (query.aggregate === 'sum') params.set('tsum', '1');
  if (query.comparePreviousYear) params.set('tcompare', '1');
  if (query.items?.length) params.set('titems', query.items.map((it) => `${it.unitId}|${it.metricId}`).join(','));
  if (query.periods && query.periods.length > 0) {
    const sorted = [...query.periods].sort();
    params.set('tfrom', sorted[0]);
    params.set('tto', sorted[sorted.length - 1]);
  }
  if (query.unitIds && query.unitIds.length > 1) {
    params.set('tunits', query.unitIds.join(','));
  }
  return params;
}

/** อ่านตัวชี้วัด/หน่วยงาน/งวดจาก URL เพื่อเปิดตารางตรงได้ทันที */
export function readTableQuery(): DataQuery | null {
  return parseTableQuery(window.location.search);
}

/** อัปเดต URL ให้แชร์/บุ๊กมาร์กตารางที่เปิดอยู่ได้ */
export function syncTableUrl(query: DataQuery | null) {
  const url = new URL(window.location.href);
  TABLE_PARAMS.forEach((key) => url.searchParams.delete(key));
  const params = buildTableSearchParams(query);
  params.forEach((value, key) => url.searchParams.set(key, value));
  window.history.replaceState(null, '', url);
}

export function tableUrl(query: DataQuery) {
  const url = new URL(window.location.href);
  TABLE_PARAMS.forEach((key) => url.searchParams.delete(key));
  const params = buildTableSearchParams(query);
  params.forEach((value, key) => url.searchParams.set(key, value));
  return url.toString();
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}
