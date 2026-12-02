import { nf } from '../lib/model';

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
}: {
  items: DonutItem[];
  onSelect: (id: string) => void;
  label: string;
}) {
  const positive = items.filter((i) => i.value > 0);
  const total = positive.reduce((a, b) => a + b.value, 0) || 1;
  let acc = 0;
  const stops = positive
    .map((i) => {
      const from = (acc / total) * 100;
      acc += i.value;
      return `${i.color} ${from}% ${(acc / total) * 100}%`;
    })
    .join(', ');
  return (
    <div className="donut-wrap">
      <div className="donut" style={{ background: positive.length ? `conic-gradient(${stops})` : '#e7edf4' }} role="img" aria-label={label}>
        <span>{nf(total)}<em>รวม</em></span>
      </div>
      <div className="donut-legend">
        {positive.map((i) => (
          <button type="button" key={i.id} onClick={() => onSelect(i.id)} className="donut-row">
            <i style={{ background: i.color }} />
            <span>{i.label}</span>
            <b>{nf(i.value)}</b>
            <em>{nf((i.value / total) * 100, 1)}%</em>
          </button>
        ))}
      </div>
    </div>
  );
}
