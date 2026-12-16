import { describe, expect, it } from 'vitest';
import { cloneWidget, insertAfterWidget } from '../pages/builder/presets';
import type { Widget } from '../pages/builder/presets';
import { popSnapshot, pushSnapshot } from './builderHistory';
import type { BuilderSnapshot } from './builderHistory';

const base: Widget = {
  id: 'w-original',
  kind: 'kpi',
  layout: { x: 10, y: 10, w: 30, h: 20 },
  title: 'ผู้รับบริการ',
  metricId: 'hosp_visitors_visit',
  unitId: 'HOSP',
  from: '2026-01',
  to: '2026-12',
  compare: true,
  text: '',
  unitIds: ['W5', 'W6'],
  metricIds: ['hosp_visitors_visit'],
  denomId: 'service_person',
  accent: '#0f766e',
};

describe('cloneWidget', () => {
  it('creates a new id and preserves all fields', () => {
    const clone = cloneWidget(base, [base]);
    expect(clone.id).not.toBe(base.id);
    expect(clone).toEqual({
      ...base,
      id: clone.id,
      layout: { ...clone.layout },
    });
    expect(clone.layout.w).toBe(base.layout.w);
    expect(clone.layout.h).toBe(base.layout.h);
    expect(clone.unitIds).toEqual(['W5', 'W6']);
    expect(clone.metricIds).toEqual(['hosp_visitors_visit']);
    expect(clone.denomId).toBe('service_person');
    expect(clone.accent).toBe('#0f766e');
  });

  it('offsets by 2% and clamps to the page edge', () => {
    const edge: Widget = {
      ...base,
      layout: { x: 60, y: 75, w: 30, h: 20 },
    };
    const clone = cloneWidget(edge, [edge]);
    expect(clone.layout).toEqual({ x: 62, y: 77, w: 30, h: 20 });
    expect(clone.layout.x + clone.layout.w).toBeLessThanOrEqual(100);
    expect(clone.layout.y + clone.layout.h).toBeLessThanOrEqual(100);
  });

  it('moves further when the offset spot overlaps another widget', () => {
    const blocker: Widget = {
      ...base,
      id: 'w-blocker',
      layout: { x: 11, y: 11, w: 3, h: 3 },
    };
    const clone = cloneWidget(base, [base, blocker]);
    expect(clone.layout.x).toBe(14);
    expect(clone.layout.y).toBe(14);
  });
});

describe('insertAfterWidget', () => {
  it('inserts after the target id', () => {
    const a = { ...base, id: 'a' };
    const b = { ...base, id: 'b' };
    const c = { ...base, id: 'c' };
    const result = insertAfterWidget([a, b], 'a', c);
    expect(result.map((w) => w.id)).toEqual(['a', 'c', 'b']);
  });

  it('appends when the target is missing or null', () => {
    const a = { ...base, id: 'a' };
    const c = { ...base, id: 'c' };
    expect(insertAfterWidget([a], null, c).map((w) => w.id)).toEqual(['a', 'c']);
    expect(insertAfterWidget([a], 'missing', c).map((w) => w.id)).toEqual(['a', 'c']);
  });
});

describe('builder history stack', () => {
  const snap = (id: string): BuilderSnapshot => ({
    activePageId: id,
    pages: [{ id, name: id, widgets: [] }],
  });

  it('trims the oldest entries above the limit', () => {
    let stack: BuilderSnapshot[] = [];
    for (const id of ['1', '2', '3', '4']) stack = pushSnapshot(stack, snap(id), 3);
    expect(stack.map((s) => s.activePageId)).toEqual(['2', '3', '4']);
  });

  it('pops the last snapshot and handles an empty stack', () => {
    const { snapshot, rest } = popSnapshot([snap('1'), snap('2')]);
    expect(snapshot?.activePageId).toBe('2');
    expect(rest.map((s) => s.activePageId)).toEqual(['1']);
    expect(popSnapshot([])).toEqual({ snapshot: null, rest: [] });
  });
});
