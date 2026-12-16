import { describe, expect, it } from 'vitest';
import { buildDonutArcs } from './donutMath';

describe('buildDonutArcs', () => {
  it('marks a single item as a full circle', () => {
    const arcs = buildDonutArcs([{ id: 'a', label: 'A', value: 100, color: '#0f766e' }], 80, 80, 66, 42);
    expect(arcs).toHaveLength(1);
    expect(arcs[0].isFullCircle).toBe(true);
    expect(arcs[0].pct).toBe(100);
    expect(arcs[0].path.startsWith('M')).toBe(true);
    expect(arcs[0].path.endsWith('Z')).toBe(true);
  });

  it('builds contiguous arcs summing to 100 percent', () => {
    const arcs = buildDonutArcs(
      [
        { id: 'a', label: 'A', value: 60, color: '#0f766e' },
        { id: 'b', label: 'B', value: 40, color: '#16a34a' },
      ],
      80,
      80,
      66,
      42,
    );
    expect(arcs).toHaveLength(2);
    expect(arcs[0].pct + arcs[1].pct).toBeCloseTo(100);
    expect(arcs[1].startAngle).toBeCloseTo(arcs[0].endAngle);
    for (const arc of arcs) {
      expect(arc.path.startsWith('M')).toBe(true);
      expect(arc.path.endsWith('Z')).toBe(true);
    }
  });

  it('filters out zero and negative values', () => {
    const arcs = buildDonutArcs(
      [
        { id: 'a', label: 'A', value: 0, color: '#0f766e' },
        { id: 'b', label: 'B', value: -5, color: '#16a34a' },
        { id: 'c', label: 'C', value: 10, color: '#115e59' },
      ],
      80,
      80,
      66,
      42,
    );
    expect(arcs.map((a) => a.id)).toEqual(['c']);
  });
});
