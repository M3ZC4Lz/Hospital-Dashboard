import { apiFetch } from './api';

interface CacheEntry {
  promise: Promise<unknown>;
  at: number;
}

const cache = new Map<string, CacheEntry>();

/** GET แบบแคชสั้น ๆ และยุบคำขอซ้ำที่วิ่งพร้อมกัน (key = path เต็มรวม query) */
export function cachedApiGet<T>(path: string, ttlMs = 8_000): Promise<T> {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < ttlMs) return hit.promise as Promise<T>;
  const promise = apiFetch<T>(path);
  const entry: CacheEntry = { promise, at: Date.now() };
  cache.set(path, entry);
  promise.catch(() => {
    if (cache.get(path) === entry) cache.delete(path);
  });
  return promise;
}

/** ล้างแคชหลังแก้ข้อมูล: ไม่ส่ง prefix = ล้างทั้งหมด */
export function invalidateApiCache(prefixes?: string | string[]): void {
  if (!prefixes) {
    cache.clear();
    return;
  }
  const list = Array.isArray(prefixes) ? prefixes : [prefixes];
  for (const key of [...cache.keys()]) {
    if (list.some((prefix) => key.startsWith(prefix))) cache.delete(key);
  }
}

/** ล้างแคชหลังบันทึกงวด: ค่าที่กรอก ตารางข้อมูล และรายการงวด (กรณีสร้างงวดใหม่) */
export function invalidateAfterEntrySave(): void {
  invalidateApiCache(['/api/entries', '/api/records', '/api/periods']);
}

/** ล้างแคชหลังล็อก/ปลดล็อกงวด: รายการงวด ค่าที่กรอก และตารางข้อมูล */
export function invalidateAfterPeriodLock(): void {
  invalidateApiCache(['/api/periods', '/api/entries', '/api/records']);
}
