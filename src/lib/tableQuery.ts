import { DATA, METRIC_MAP } from './model';

export interface DataQuery {
  unitId: string;
  metricId: string;
  period: string;
}

export const TABLE_PARAMS = ['tunit', 'tmetric', 'tperiod'] as const;

const UNIT_IDS = new Set(DATA.units.map((u) => u.id));

/** อ่านตัวชี้วัด/หน่วยงาน/งวดจาก URL เพื่อเปิดตารางตรงได้ทันที */
export function readTableQuery(): DataQuery | null {
  const params = new URLSearchParams(window.location.search);
  const unitId = params.get('tunit');
  const metricId = params.get('tmetric');
  const period = params.get('tperiod');
  if (!unitId || !metricId || !period || !METRIC_MAP.has(metricId)) return null;
  if (unitId !== 'ALL' && !UNIT_IDS.has(unitId)) return null;
  const hasRow = DATA.rows.some(
    (r) => r[2] === metricId && r[0] === period && (unitId === 'ALL' || r[1] === unitId),
  );
  return hasRow ? { unitId, metricId, period } : null;
}

/** อัปเดต URL ให้แชร์/บุ๊กมาร์กตารางที่เปิดอยู่ได้ */
export function syncTableUrl(query: DataQuery | null) {
  const url = new URL(window.location.href);
  TABLE_PARAMS.forEach((key) => url.searchParams.delete(key));
  if (query) {
    url.searchParams.set('tunit', query.unitId);
    url.searchParams.set('tmetric', query.metricId);
    url.searchParams.set('tperiod', query.period);
  }
  window.history.replaceState(null, '', url);
}

export function tableUrl(query: DataQuery) {
  const url = new URL(window.location.href);
  url.searchParams.set('tunit', query.unitId);
  url.searchParams.set('tmetric', query.metricId);
  url.searchParams.set('tperiod', query.period);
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
