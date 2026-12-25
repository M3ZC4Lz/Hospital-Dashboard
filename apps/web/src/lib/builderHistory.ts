import type { BuilderPage, PageSettings } from '../pages/builder/presets';

export interface BuilderSnapshot {
  pages: BuilderPage[];
  activePageId: string;
  page?: PageSettings;
}

export function pushSnapshot(
  stack: BuilderSnapshot[],
  snapshot: BuilderSnapshot,
  limit = 50,
): BuilderSnapshot[] {
  const next = [...stack, snapshot];
  return next.length > limit ? next.slice(next.length - limit) : next;
}

export function popSnapshot(stack: BuilderSnapshot[]): {
  snapshot: BuilderSnapshot | null;
  rest: BuilderSnapshot[];
} {
  if (stack.length === 0) return { snapshot: null, rest: stack };
  return { snapshot: stack[stack.length - 1], rest: stack.slice(0, -1) };
}
