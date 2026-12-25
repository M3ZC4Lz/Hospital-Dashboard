import { apiFetch } from './api';

export interface QueuedEntry {
  id: string;
  period: string;
  unit: string;
  reason?: string;
  confirmWarnings: boolean;
  values: unknown[];
  queuedAt: string;
}

const KEY = 'nursing.entry.queue.v1';

/** รวมคิว: หนึ่งรายการต่องวด+หน่วย (บันทึกใหม่ทับของเก่า) */
export function mergeQueue(queue: QueuedEntry[], next: QueuedEntry): QueuedEntry[] {
  return [...queue.filter((item) => item.period !== next.period || item.unit !== next.unit), next];
}

export function loadQueue(): QueuedEntry[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is QueuedEntry =>
        Boolean(item) &&
        typeof (item as QueuedEntry).period === 'string' &&
        typeof (item as QueuedEntry).unit === 'string' &&
        Array.isArray((item as QueuedEntry).values),
    );
  } catch {
    return [];
  }
}

export function saveQueue(queue: QueuedEntry[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(queue));
  } catch {
    /* พื้นที่เต็ม — เก็บร่างเดิมไว้ */
  }
}

export function enqueue(entry: Omit<QueuedEntry, 'id' | 'queuedAt'>): QueuedEntry[] {
  const next: QueuedEntry = {
    ...entry,
    id: `${entry.period}|${entry.unit}`,
    queuedAt: new Date().toISOString(),
  };
  const queue = mergeQueue(loadQueue(), next);
  saveQueue(queue);
  return queue;
}

export function dropQueued(id: string): QueuedEntry[] {
  const queue = loadQueue().filter((item) => item.id !== id);
  saveQueue(queue);
  return queue;
}

async function defaultSend(item: QueuedEntry): Promise<void> {
  await apiFetch('/api/entries', {
    method: 'PUT',
    body: JSON.stringify({
      period: item.period,
      unit: item.unit,
      reason: item.reason || undefined,
      confirmWarnings: item.confirmWarnings,
      values: item.values,
    }),
  });
}

/** ส่งคิวทั้งหมดตามลำดับ — หยุดเมื่อเจอข้อผิดพลาดที่ไม่ใช่เครือข่าย */
export async function flushQueue(
  send: (item: QueuedEntry) => Promise<void> = defaultSend,
): Promise<{ sent: number; remaining: number; flushed: { period: string; unit: string }[]; error?: string }> {
  let queue = loadQueue();
  const flushed: { period: string; unit: string }[] = [];
  for (const item of [...queue]) {
    try {
      await send(item);
      queue = dropQueued(item.id);
      flushed.push({ period: item.period, unit: item.unit });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'ส่งไม่สำเร็จ';
      return { sent: flushed.length, remaining: queue.length, flushed, error: message };
    }
  }
  return { sent: flushed.length, remaining: 0, flushed };
}
