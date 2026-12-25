import { useEffect, useState } from 'react';
import { apiFetch } from './api';
import { IS_SAMPLE_DATA, setPendingCells } from './model';

export type DecisionStatus = 'primary' | 'reference' | 'excluded';
export type Severity = 'high' | 'medium' | 'info';

export interface ConflictMeta {
  unit: string;
  metric: string;
  period: string;
}

export interface Check {
  id: string;
  title: string;
  description: string;
  severity: Severity;
  method: string;
  columns: string[];
  items: string[][];
  keys: string[];
  metas: (ConflictMeta | null)[];
  count: number;
}

export interface SheetRole {
  sheet: string;
  role: string;
  note: string;
}

export interface QualityData {
  sheetRoles: SheetRole[];
  statusCounts: { status: string; label: string; count: number }[];
  checks: Check[];
  conflictCount: number;
  unparsed: { sheet: string; row: number; value: string }[];
}

// โหลดข้อมูลคุณภาพสำรองด้วย dynamic import เพื่อไม่ให้ติดไปใน main bundle
const qualityJson = IS_SAMPLE_DATA
  ? (await import('../data/sample/quality.json')).default
  : (await import('../data/quality.json')).default;

export const QUALITY = qualityJson as unknown as QualityData;

export interface Decision {
  status: DecisionStatus;
  reviewer: string;
  reason: string;
  decidedAt: string;
}

export type Registry = Record<string, Decision>;

export const DECISIONS_KEY = 'nursing.conflict-decisions.v1';
const EVENT = 'nursing:conflicts';

export const DECISION_LABEL: Record<DecisionStatus, string> = {
  primary: 'ยืนยันค่าจากแหล่งหลัก',
  reference: 'ยืนยันค่าจากแหล่งเทียบ',
  excluded: 'ยกเว้น / ไม่เผยแพร่รายการนี้',
};

export interface ConflictItem {
  key: string;
  checkId: string;
  checkTitle: string;
  severity: Severity;
  cells: string[];
  meta: ConflictMeta | null;
}

export const ALL_CONFLICTS: ConflictItem[] = QUALITY.checks.flatMap((check) =>
  check.items.map((cells, i) => ({
    key: check.keys[i],
    checkId: check.id,
    checkTitle: check.title,
    severity: check.severity,
    cells,
    meta: check.metas[i] ?? null,
  })),
);

export function loadRegistry(): Registry {
  try {
    const raw = localStorage.getItem(DECISIONS_KEY);
    return raw ? (JSON.parse(raw) as Registry) : {};
  } catch {
    return {};
  }
}

/** ช่องข้อมูลที่ยังมีความขัดแย้งไม่ได้รับการยืนยัน ซึ่งต้องไม่แสดงเป็นตัวเลข */
const TOTAL_ONLY_CHECKS = new Set(['invalid-totals', 'totals-verified']);

export function pendingCellKeys(registry: Registry): Set<string> {
  const keys = new Set<string>();
  for (const c of ALL_CONFLICTS) {
    if (registry[c.key] || !c.meta || TOTAL_ONLY_CHECKS.has(c.checkId)) continue;
    keys.add(`${c.meta.unit}|${c.meta.metric}|${c.meta.period}`);
  }
  return keys;
}

function applyRegistry(registry: Registry): Registry {
  setPendingCells(pendingCellKeys(registry));
  return registry;
}

applyRegistry(loadRegistry());

export function saveRegistry(registry: Registry): void {
  localStorage.setItem(DECISIONS_KEY, JSON.stringify(registry));
  applyRegistry(registry);
  window.dispatchEvent(new Event(EVENT));
}

/** ใช้เมื่อโหลดข้อมูลจากเซิร์ฟเวอร์: decisions ของเซิร์ฟเวอร์เป็นแหล่งจริง */
export function hydrateRegistry(registry: Registry): void {
  saveRegistry(registry);
}

export function useConflictRegistry() {
  const [registry, setRegistry] = useState<Registry>(() => loadRegistry());

  useEffect(() => {
    const sync = () => setRegistry(applyRegistry(loadRegistry()));
    window.addEventListener(EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const decide = async (key: string, decision: Decision | null): Promise<void> => {
    const next = { ...loadRegistry() };
    const fileMode = localStorage.getItem('nursing.dataSource') === 'file';
    if (!fileMode) {
      const path = `/api/conflicts/${encodeURIComponent(key)}/decision`;
      if (decision) {
        const saved = await apiFetch<Decision & { key: string }>(path, {
          method: 'PUT',
          body: JSON.stringify({ status: decision.status, reason: decision.reason }),
        });
        next[key] = {
          status: saved.status,
          reviewer: saved.reviewer,
          reason: saved.reason,
          decidedAt: saved.decidedAt,
        };
      } else {
        await apiFetch(path, { method: 'DELETE' });
        delete next[key];
      }
    } else if (decision) {
      next[key] = decision;
    } else {
      delete next[key];
    }
    saveRegistry(next);
    setRegistry(next);
  };

  return { registry, decide };
}

export function isResolved(registry: Registry, key: string): boolean {
  return Boolean(registry[key]);
}

/** รายการตรวจที่เป็นข้อมูลประกอบ/นิยาม ไม่บล็อกการเผยแพร่ค่า */
export const INFORMATIONAL_CHECK_IDS = new Set([
  'invalid-totals',
  'totals-verified',
  'month-values',
  'quarter-conflicts',
  'quarter-summary-errors',
  'subitem-overflow',
  'ward4-conflict',
  'rate-recompute',
  'suspicious-zero',
  'trend-outliers',
]);

export function isBlockingConflict(conflict: ConflictItem): boolean {
  return !INFORMATIONAL_CHECK_IDS.has(conflict.checkId);
}

export function unresolvedConflicts(registry: Registry, severity?: Severity): ConflictItem[] {
  return ALL_CONFLICTS.filter((c) => !registry[c.key] && (!severity || c.severity === severity));
}

export function blockingUnresolved(registry: Registry, severity?: Severity): ConflictItem[] {
  return unresolvedConflicts(registry, severity).filter(isBlockingConflict);
}

/** ความขัดแย้งที่ยังไม่ยืนยันและเกี่ยวข้องกับตัวชี้วัด/หน่วยงานที่กำลังดู */
export function relatedUnresolved(
  registry: Registry,
  metricIds: string[],
  unitIds?: string[],
): ConflictItem[] {
  return ALL_CONFLICTS.filter((c) => {
    if (registry[c.key] || !c.meta) return false;
    if (INFORMATIONAL_CHECK_IDS.has(c.checkId)) return false;
    if (!metricIds.includes(c.meta.metric)) return false;
    if (unitIds && unitIds.length && !unitIds.includes(c.meta.unit)) return false;
    return true;
  });
}
