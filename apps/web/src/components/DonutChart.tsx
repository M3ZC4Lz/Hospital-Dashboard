import { nf } from '../lib/model';
import { buildDonutArcs } from '../lib/donutMath';

export interface DonutItem {
  id: string;
  label: string;
  value: number;
  color: string;
}

export const CHART_COLORS = ['#0f766e', '#5eead4', '#16a34a', '#0d9488', '#94a3b8', '#dc2626', '#99f6e4', '#115e59'];

export function DonutChart({
  items,
  onSelect,
  label,
  selected,
  centerValue,
  centerSub,
}: {
  items: DonutItem[];
  onSelect: (id: string) => void;
  label: string;
  selected?: string | null;
  centerValue?: string;
  centerSub?: string;
}) {
  const positive = items.filter((i) => i.value > 0);
  const total = positive.reduce((a, b) => a + b.value, 0);
  const arcs = buildDonutArcs(positive, 80, 80, 68, 44);
  const displayTotal = total || 1;
  return (
    <div className="donut-wrap">
      <div className="donut donut-svg" role="group" aria-label={label}>
        <svg viewBox="0 0 160 160" aria-hidden="false">
          <title>{label}</title>
          {arcs.length === 0 ? (
            <circle cx="80" cy="80" r="56" fill="none" stroke="#e7edf4" strokeWidth="24" />
          ) : null}
          {arcs.map((arc) => {
            const isSelected = selected === arc.id;
            return (
              <path
                key={arc.id}
                d={arc.path}
                fill={arc.color}
                className={`donut-slice${isSelected ? ' selected' : ''}`}
                role="button"
                tabIndex={0}
                aria-label={`${arc.label} ${nf(arc.value)} (${nf(arc.pct, 1)}%)`}
                aria-pressed={isSelected}
                onClick={() => onSelect(arc.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelect(arc.id);
                  }
                }}
              >
                <title>{`${arc.label}: ${nf(arc.value)} (${nf(arc.pct, 1)}%)`}</title>
              </path>
            );
          })}
        </svg>
        <span className="donut-center" aria-hidden="true">
          {centerValue ?? nf(displayTotal)}
          <em>{centerSub ?? 'รวม'}</em>
        </span>
      </div>
      <div className="donut-legend">
        {positive.map((i) => (
          <button
            type="button"
            key={i.id}
            onClick={() => onSelect(i.id)}
            className={`donut-row${selected === i.id ? ' selected' : ''}`}
            aria-pressed={selected === i.id}
          >
            <i style={{ background: i.color }} />
            <span>{i.label}</span>
            <b>{nf(i.value)}</b>
            <em>{nf((i.value / displayTotal) * 100, 1)}%</em>
          </button>
        ))}
      </div>
    </div>
  );
}
