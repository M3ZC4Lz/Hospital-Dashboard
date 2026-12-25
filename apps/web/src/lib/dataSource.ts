import { apiFetch } from './api';
import { hydrateRegistry } from './conflicts';
import type { Registry } from './conflicts';
import { hydrateTasks } from './tasks';
import type { TaskMap } from './tasks';
import { applyDataset } from './model';
import type { Dataset } from './model';

export type DataSourceKind = 'api' | 'file';

interface RemoteDataset extends Dataset {
  updatedAt?: string;
  entriesVersion?: string;
  decisions?: Registry;
  tasks?: TaskMap;
  driver?: 'postgres' | 'sqlite';
}

let source: DataSourceKind = 'file';
let updatedAt = '';
let driver: 'postgres' | 'sqlite' | '' = '';
const MODE_KEY = 'nursing.dataSource';

/** ไฟล์สำรองใช้ได้เฉพาะโหมดพัฒนา/ข้อมูลทดสอบ — โหมดจริงใช้ PostgreSQL เท่านั้น */
export const CAN_USE_FILE_MODE = import.meta.env.DEV || import.meta.env.VITE_DATASET === 'sample';

export function isFileMode(): boolean {
  return CAN_USE_FILE_MODE && localStorage.getItem(MODE_KEY) === 'file';
}

export function switchToFileData(): void {
  localStorage.setItem(MODE_KEY, 'file');
  window.location.reload();
}

export function switchToLiveData(): void {
  localStorage.removeItem(MODE_KEY);
  window.location.reload();
}

export function dataSourceInfo(): { source: DataSourceKind; updatedAt: string; driver: 'postgres' | 'sqlite' | '' } {
  return { source, updatedAt, driver };
}

export function mergePeriods(a: string[], b: string[]): string[] {
  return [...new Set([...a, ...b])].sort();
}

export async function loadRemoteDataset(timeoutMs = 30000): Promise<Dataset | null> {
  if (isFileMode()) return null;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const data = await apiFetch<RemoteDataset>('/api/dataset', { signal: controller.signal });
    if (!Array.isArray(data.rows) || !Array.isArray(data.metrics)) return null;
    applyDataset(data);
    if (data.decisions) hydrateRegistry(data.decisions);
    if (data.tasks) hydrateTasks(data.tasks);
    source = 'api';
    updatedAt = data.updatedAt ?? '';
    driver = data.driver === 'postgres' ? 'postgres' : 'sqlite';
    return data;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}
