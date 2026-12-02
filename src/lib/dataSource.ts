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
}

let source: DataSourceKind = 'file';
let updatedAt = '';
const MODE_KEY = 'nursing.dataSource';

export function isFileMode(): boolean {
  return localStorage.getItem(MODE_KEY) === 'file';
}

export function switchToFileData(): void {
  localStorage.setItem(MODE_KEY, 'file');
  window.location.reload();
}

export function switchToLiveData(): void {
  localStorage.removeItem(MODE_KEY);
  window.location.reload();
}

export function dataSourceInfo(): { source: DataSourceKind; updatedAt: string } {
  return { source, updatedAt };
}

export function mergePeriods(a: string[], b: string[]): string[] {
  return [...new Set([...a, ...b])].sort();
}

export async function loadRemoteDataset(timeoutMs = 3000): Promise<Dataset | null> {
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
    return data;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}
