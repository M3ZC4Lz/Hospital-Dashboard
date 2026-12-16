export type EntryFlag = 'ok' | 'zero' | 'no_data' | 'na';

export interface EntryDraftItem {
  value: string;
  flag: EntryFlag;
}

export type EntryDraft = Record<string, EntryDraftItem>;

export interface EntryValue {
  metric: string;
  value: number | null;
  flag: EntryFlag;
}

export const ENTRY_FLAG_LABEL: Record<EntryFlag, string> = {
  ok: 'มีค่า',
  zero: 'ศูนย์',
  no_data: 'ไม่มีข้อมูล',
  na: 'ไม่เกี่ยวข้อง',
};

export function buildEntryPayload(draft: EntryDraft): { metric: string; value: number | null; flag: EntryFlag }[] {
  return Object.entries(draft).map(([metric, item]) => {
    const flag = item.flag;
    const numeric = item.value.trim() === '' ? null : Number(item.value);
    return {
      metric,
      value: flag === 'ok' && numeric !== null && Number.isFinite(numeric) ? numeric : null,
      flag,
    };
  });
}

export function findEmptyOkMetrics(draft: EntryDraft): string[] {
  return Object.entries(draft)
    .filter(([, item]) => item.flag === 'ok' && item.value.trim() === '')
    .map(([metric]) => metric);
}

export function entryProgress(metricIds: string[], values: EntryValue[]): { filled: number; total: number; missing: string[] } {
  const map = new Map(values.map((v) => [v.metric, v]));
  const missing = metricIds.filter((id) => {
    const v = map.get(id);
    return !v || (v.value === null && v.flag === 'ok');
  });
  return { filled: metricIds.length - missing.length, total: metricIds.length, missing };
}

export function isPeriodEditable(role: string, period: string, today = new Date()): boolean {
  if (role === 'data') {
    const bkk = new Date(today.getTime() + 7 * 60 * 60 * 1000);
    return period <= `${bkk.getUTCFullYear()}-${String(bkk.getUTCMonth() + 1).padStart(2, '0')}`;
  }
  if (role !== 'nurse') return false;
  const bkk = new Date(today.getTime() + 7 * 60 * 60 * 1000);
  const y = bkk.getUTCFullYear();
  const m = bkk.getUTCMonth() + 1;
  const cur = `${y}-${String(m).padStart(2, '0')}`;
  const pm = m === 1 ? 12 : m - 1;
  const py = m === 1 ? y - 1 : y;
  const prev = `${py}-${String(pm).padStart(2, '0')}`;
  return period === cur || period === prev;
}
