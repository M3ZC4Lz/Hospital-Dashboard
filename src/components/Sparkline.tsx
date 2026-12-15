import { niceCeil } from '../lib/model';

interface Props {
  values: (number | null)[];
  label: string;
  width?: number;
  height?: number;
}

/** กราฟเส้นเล็กในตาราง — ค่า null คือไม่มีข้อมูลหรือถูกปกปิด จะเว้นเส้นไว้ */
export function Sparkline({ values, label, width = 96, height = 28 }: Props) {
  const PAD = 3;
  const max = niceCeil(Math.max(1, ...values.map((v) => v ?? 0)));
  const step = values.length > 1 ? (width - PAD * 2) / (values.length - 1) : 0;
  const x = (i: number) => (values.length > 1 ? PAD + i * step : width / 2);
  const y = (v: number) => height - PAD - (v / max) * (height - PAD * 2);
  let d = '';
  let started = false;
  const dots: [number, number][] = [];
  values.forEach((v, i) => {
    if (v === null) {
      started = false;
      return;
    }
    const px = x(i);
    const py = y(v);
    d += `${started ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)} `;
    started = true;
    dots.push([px, py]);
  });
  const last = dots[dots.length - 1];

  return (
    <svg
      className="sparkline"
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      role="img"
      aria-label={label}
    >
      <title>{label}</title>
      <line x1={PAD} x2={width - PAD} y1={height - PAD} y2={height - PAD} className="spark-base" />
      {d ? <path d={d} className="spark-line" /> : null}
      {last ? <circle cx={last[0]} cy={last[1]} r={2.4} className="spark-dot" /> : null}
    </svg>
  );
}
