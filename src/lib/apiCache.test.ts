import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('./api', () => ({ apiFetch }));

import {
  cachedApiGet,
  invalidateAfterEntrySave,
  invalidateAfterPeriodLock,
  invalidateApiCache,
} from './apiCache';

beforeEach(() => {
  apiFetch.mockReset();
  invalidateApiCache();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('cachedApiGet', () => {
  test('ยิงคำขอครั้งเดียวและคืนค่าแคชภายในอายุ TTL', async () => {
    apiFetch.mockResolvedValueOnce({ rows: [1] });
    const first = await cachedApiGet('/api/records?from=2026-01', 8_000);
    const second = await cachedApiGet('/api/records?from=2026-01', 8_000);
    expect(first).toEqual({ rows: [1] });
    expect(second).toEqual({ rows: [1] });
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(apiFetch).toHaveBeenCalledWith('/api/records?from=2026-01');
  });

  test('ยิงใหม่เมื่อแคชหมดอายุ', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-24T00:00:00Z'));
    apiFetch.mockResolvedValueOnce({ v: 1 }).mockResolvedValueOnce({ v: 2 });
    expect(await cachedApiGet('/api/entries?period=2026-11&unit=W5', 5_000)).toEqual({ v: 1 });
    vi.advanceTimersByTime(4_999);
    expect(await cachedApiGet('/api/entries?period=2026-11&unit=W5', 5_000)).toEqual({ v: 1 });
    expect(apiFetch).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2);
    expect(await cachedApiGet('/api/entries?period=2026-11&unit=W5', 5_000)).toEqual({ v: 2 });
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });

  test('ยุบคำขอซ้ำที่วิ่งพร้อมกันให้เหลือคำขอเดียว', async () => {
    let resolve!: (value: unknown) => void;
    apiFetch.mockImplementationOnce(() => new Promise((r) => { resolve = r; }));
    const p1 = cachedApiGet('/api/periods', 60_000);
    const p2 = cachedApiGet('/api/periods', 60_000);
    expect(apiFetch).toHaveBeenCalledTimes(1);
    resolve({ periods: [] });
    await expect(p1).resolves.toEqual({ periods: [] });
    await expect(p2).resolves.toEqual({ periods: [] });
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  test('แยกแคชตาม path และ query ที่ต่างกัน', async () => {
    apiFetch.mockResolvedValueOnce({ unit: 'W5' }).mockResolvedValueOnce({ unit: 'W6' });
    await cachedApiGet('/api/entries?period=2026-11&unit=W5');
    const w6 = await cachedApiGet('/api/entries?period=2026-11&unit=W6');
    expect(w6).toEqual({ unit: 'W6' });
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });

  test('คำขอที่ล้มเหลวไม่ถูกแคช รอบถัดไปยิงใหม่ได้', async () => {
    apiFetch.mockRejectedValueOnce(new Error('network'));
    await expect(cachedApiGet('/api/periods')).rejects.toThrow('network');
    apiFetch.mockResolvedValueOnce({ periods: ['2026-10'] });
    await expect(cachedApiGet('/api/periods')).resolves.toEqual({ periods: ['2026-10'] });
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });
});

describe('invalidateApiCache', () => {
  test('ล้างเฉพาะ path ที่ขึ้นต้นด้วย prefix และคงแคชอื่นไว้', async () => {
    apiFetch.mockResolvedValue({ ok: true });
    await cachedApiGet('/api/records?from=2026-01', 8_000);
    await cachedApiGet('/api/entries?period=2026-11&unit=W5', 8_000);
    await cachedApiGet('/api/periods', 60_000);
    await cachedApiGet('/api/units', 60_000);
    expect(apiFetch).toHaveBeenCalledTimes(4);

    invalidateApiCache(['/api/records', '/api/entries']);

    await cachedApiGet('/api/units', 60_000);
    await cachedApiGet('/api/periods', 60_000);
    expect(apiFetch).toHaveBeenCalledTimes(4);

    await cachedApiGet('/api/records?from=2026-01', 8_000);
    await cachedApiGet('/api/entries?period=2026-11&unit=W5', 8_000);
    expect(apiFetch).toHaveBeenCalledTimes(6);
  });

  test('ไม่ส่ง prefix = ล้างทุก path', async () => {
    apiFetch.mockResolvedValue({ ok: true });
    await cachedApiGet('/api/records?from=2026-01');
    await cachedApiGet('/api/periods', 60_000);
    invalidateApiCache();
    await cachedApiGet('/api/records?from=2026-01');
    await cachedApiGet('/api/periods', 60_000);
    expect(apiFetch).toHaveBeenCalledTimes(4);
  });
});

describe('การล้างแคชหลังแก้ข้อมูล', () => {
  test('invalidateAfterEntrySave ล้าง entries records periods แต่ไม่แตะ units', async () => {
    apiFetch.mockResolvedValue({ ok: true });
    const entriesPath = '/api/entries?period=2026-11&unit=W5';
    const recordsPath = '/api/records?from=2026-01&to=2026-12&limit=5000';
    await cachedApiGet(entriesPath, 5_000);
    await cachedApiGet(recordsPath, 8_000);
    await cachedApiGet('/api/periods', 60_000);
    await cachedApiGet('/api/units', 60_000);
    expect(apiFetch).toHaveBeenCalledTimes(4);

    invalidateAfterEntrySave();

    await cachedApiGet('/api/units', 60_000);
    expect(apiFetch).toHaveBeenCalledTimes(4);
    await cachedApiGet(entriesPath, 5_000);
    await cachedApiGet(recordsPath, 8_000);
    await cachedApiGet('/api/periods', 60_000);
    expect(apiFetch).toHaveBeenCalledTimes(7);
  });

  test('invalidateAfterPeriodLock ล้าง periods entries records แต่ไม่แตะ units', async () => {
    apiFetch.mockResolvedValue({ ok: true });
    await cachedApiGet('/api/periods', 60_000);
    await cachedApiGet('/api/entries?period=2026-10&unit=W5', 5_000);
    await cachedApiGet('/api/records?from=2026-01&to=2026-12', 8_000);
    await cachedApiGet('/api/units', 60_000);
    expect(apiFetch).toHaveBeenCalledTimes(4);

    invalidateAfterPeriodLock();

    await cachedApiGet('/api/units', 60_000);
    expect(apiFetch).toHaveBeenCalledTimes(4);
    await cachedApiGet('/api/periods', 60_000);
    await cachedApiGet('/api/entries?period=2026-10&unit=W5', 5_000);
    await cachedApiGet('/api/records?from=2026-01&to=2026-12', 8_000);
    expect(apiFetch).toHaveBeenCalledTimes(7);
  });
});
