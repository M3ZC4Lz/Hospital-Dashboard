import { useEffect, useState } from 'react';
import { apiFetch } from './api';

export interface ConflictTask {
  owner: string;
  dueAt: string | null;
  note: string | null;
  assignedBy: string;
  assignedAt: string;
  updatedAt?: string;
}

export type TaskMap = Record<string, ConflictTask>;

const STORAGE_KEY = 'nursing.conflict-tasks.v1';
const EVENT = 'nursing:tasks';

function isTask(value: unknown): value is ConflictTask {
  return Boolean(value) && typeof (value as ConflictTask).owner === 'string';
}

export function loadTasks(): TaskMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(parsed).filter(([, value]) => isTask(value))) as TaskMap;
  } catch {
    return {};
  }
}

function saveTasks(tasks: TaskMap): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  window.dispatchEvent(new Event(EVENT));
}

export function hydrateTasks(tasks: TaskMap): void {
  saveTasks(tasks);
}

export function isFileMode(): boolean {
  return localStorage.getItem('nursing.dataSource') === 'file';
}

/** สถานะกำหนดส่ง เทียบกับวันนี้ (YYYY-MM-DD) */
export function dueState(dueAt: string | null | undefined, today = new Date()): 'none' | 'overdue' | 'soon' | 'later' {
  if (!dueAt) return 'none';
  const pad = (n: number) => String(n).padStart(2, '0');
  const now = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  if (dueAt < now) return 'overdue';
  const soon = new Date(today.getTime() + 3 * 24 * 60 * 60 * 1000);
  const limit = `${soon.getFullYear()}-${pad(soon.getMonth() + 1)}-${pad(soon.getDate())}`;
  return dueAt <= limit ? 'soon' : 'later';
}

/** กำหนดส่งเริ่มต้น: วันนี้ + 7 วัน (รูปแบบ YYYY-MM-DD) */
export function defaultDueDate(days = 7, today = new Date()): string {
  const d = new Date(today.getTime() + days * 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function useConflictTasks() {
  const [tasks, setTasks] = useState<TaskMap>(() => loadTasks());

  useEffect(() => {
    const sync = () => setTasks(loadTasks());
    window.addEventListener(EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const assign = async (key: string, input: { owner: string; dueAt: string | null; note: string } | null): Promise<void> => {
    const next = { ...loadTasks() };
    if (isFileMode()) {
      if (input) {
        next[key] = { ...input, assignedBy: 'ไฟล์สำรอง', assignedAt: new Date().toISOString() };
      } else {
        delete next[key];
      }
    } else {
      const path = `/api/conflicts/${encodeURIComponent(key)}/task`;
      if (input) {
        next[key] = await apiFetch<ConflictTask>(path, {
          method: 'PUT',
          body: JSON.stringify(input),
        });
      } else {
        await apiFetch(path, { method: 'DELETE' });
        delete next[key];
      }
    }
    saveTasks(next);
    setTasks(next);
  };

  return { tasks, assign };
}
