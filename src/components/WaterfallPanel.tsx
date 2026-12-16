import { AltTable, ChartTableSwitch } from './Charts';
import { PanelHead } from './PanelHead';
import { cell, nf, niceCeil, periodShort } from '../lib/model';

const BED_UNITS = [
  { unit: 'W5', label: 'W.5', metric: 'ward_bed_days' },
  { unit: 'W6', label: 'W.6', metric: 'ward_bed_days' },
  { unit: 'NS', label: 'NS', metric: 'ward_bed_days' },
  { unit: 'ICU', label: 'ICU', metric: 'icu_bed_days' },
  { unit: 'W4', label: 'W.4', metric: 'ward_bed_days' },
];

interface Step {
  id: string;
  label: string;
  from: number;
  to: number;
  kind: 'total' | 'delta';
  value: number;
}

/** องค์ประกอบหรือการเปลี่ยนแปลงของวันนอนแบบ waterfall */
export function WaterfallPanel({
  periods,
  selectedId,
  onSelect,
}: {
  periods: string[];
  selectedId?: string | null;
  onSelect?: (id: string) => void;
}) {
  const first = periods[0];
  const last = periods[periods.length - 1];
  const single = first === last;
  const steps: Step[] = [];
  let note = '';

  if (single) {
    for (const u of BED_UNITS) {
      const v = cell(u.unit, u.metric, first)?.[3] ?? null;
      if (v === null) continue;
      steps.push({ id: u.unit, label: u.label, from: 0, to: v, kind: 'delta', value: v });
    }
    const total = steps.reduce((a, s) => a + s.value, 0);
    if (steps.length) steps.push({ id: 'total', label: 'รวม', from: 0, to: total, kind: 'total', value: total });
  } else {
    const entries: { unit: string; label: string; start: number; end: number }[] = [];
    let missing = 0;
    for (const u of BED_UNITS) {
      const a = cell(u.unit, u.metric, first)?.[3] ?? null;
      const b = cell(u.unit, u.metric, last)?.[3] ?? null;
      if (a === null || b === null) {
        if (a !== null || b !== null) missing += 1;
        continue;
      }
      entries.push({ unit: u.unit, label: u.label, start: a, end: b });
    }
    if (entries.length) {
      const start = entries.reduce((a, e) => a + e.start, 0);
      steps.push({ id: 'start', label: 'เริ่ม', from: 0, to: start, kind: 'total', value: start });
      let run = start;
      for (const e of entries) {
        const delta = e.end - e.start;
        steps.push({ id: e.unit, label: e.label, from: run, to: run + delta, kind: 'delta', value: delta });
        run += delta;
      }
      steps.push({ id: 'end', label: 'รวม', from: 0, to: run, kind: 'total', value: run });
      if (missing) note = ` · ไม่รวม ${missing} หน่วยที่ข้อมูลไม่ครบสองงวด`;
    }
  }

  const title = single
    ? `องค์ประกอบวันนอน ${periodShort(first)}`
    : `การเปลี่ยนแปลงวันนอน ${periodShort(first)}–${periodShort(last)}`;
  const startValue = steps.length ? (single ? 0 : steps[0].value) : 0;
  const endValue = steps.length ? steps[steps.length - 1].value : 0;

  if (!steps.length) {
    return (
      <section className="panel w12">
        <PanelHead th={title} right={<span className="panel-chip">ไม่มีข้อมูล</span>} />
        <div className="empty-panel">
          <strong>ไม่มีข้อมูลวันนอนในช่วงนี้</strong>
          <span>ค่า — ไม่ใช่ศูนย์</span>
        </div>
      </section>
    );
  }

  const W = 880;
  const H = 300;
  const padL = 64;
  const padR = 22;
  const padT = 26;
  const padB = 54;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const positions = [0, ...steps.flatMap((s) => [s.from, s.to])];
  const lo = Math.min(...positions);
  const hi = Math.max(...positions);
  const min = lo < 0 ? -niceCeil(-lo) : 0;
  const max = niceCeil(Math.max(1, hi));
  const y = (v: number) => padT + ((max - v) / (max - min)) * plotH;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => min + (max - min) * t);
  const slot = plotW / steps.length;
  const barW = Math.max(12, Math.min(46, slot * 0.56));
  const barLeft = (i: number) => padL + i * slot + (slot - barW) / 2;

  return (
    <section className="panel w12">
      <PanelHead
        th={title}
        right={<span className="panel-chip">เริ่ม {nf(startValue)} → รวม {nf(endValue)} วัน</span>}
      />
      <ChartTableSwitch
        label={title}
        chart={
      <div className="waterfall-wrap">
        <svg
          className="waterfall"
          viewBox={`0 0 ${W} ${H}`}
          role={onSelect ? 'group' : 'img'}
          aria-label={`${title}: เริ่ม ${nf(startValue)} วัน รวม ${nf(endValue)} วัน`}
          preserveAspectRatio="xMidYMid meet"
        >
          <title>{`${title}: เริ่ม ${nf(startValue)} วัน รวม ${nf(endValue)} วัน`}</title>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} className={Math.abs(t) < 0.001 ? 'axis' : 'grid'} />
              <text x={padL - 12} y={y(t) + 4} className="axis-label" textAnchor="end">{nf(Math.round(t))}</text>
            </g>
          ))}
          {steps.map((s, i) => {
            const x0 = barLeft(i);
            const top = y(Math.max(s.from, s.to));
            const bottom = y(Math.min(s.from, s.to));
            const height = Math.max(bottom - top, s.kind === 'delta' ? 2 : 0);
            const fill = s.kind === 'total' ? '#0f766e' : s.value > 0 ? '#15803d' : s.value < 0 ? '#dc2626' : '#94a3b8';
            const labelText =
              s.kind === 'total'
                ? nf(s.value)
                : s.value > 0
                  ? `+${nf(s.value)}`
                  : s.value < 0
                    ? `−${nf(Math.abs(s.value))}`
                    : '0';
            const cx = x0 + barW / 2;
            return (
              <g key={s.id}>
                {i < steps.length - 1 ? (
                  <line
                    x1={x0 + barW}
                    x2={barLeft(i + 1)}
                    y1={y(s.to)}
                    y2={y(s.to)}
                    className="wf-connector"
                  />
                ) : null}
                <rect
                  x={x0}
                  y={top}
                  width={barW}
                  height={Math.max(height, 2)}
                  fill={fill}
                  rx={2}
                  className={`wf-bar${selectedId === s.id ? ' selected' : ''}`}
                  role={onSelect ? 'button' : undefined}
                  tabIndex={onSelect ? 0 : undefined}
                  aria-label={`${s.label}: ${labelText} วัน`}
                  aria-pressed={onSelect ? selectedId === s.id : undefined}
                  style={onSelect ? { cursor: 'pointer' } : undefined}
                  onClick={onSelect ? () => onSelect(s.id) : undefined}
                  onKeyDown={
                    onSelect
                      ? (e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onSelect(s.id);
                          }
                        }
                      : undefined
                  }
                >
                  <title>{`${s.label}: ${labelText} วัน`}</title>
                </rect>
                <text x={cx} y={Math.max(top - 7, 12)} className="wf-value" textAnchor="middle">{labelText}</text>
                <text x={cx} y={H - 16} className="axis-label" textAnchor="middle">{s.label}</text>
              </g>
            );
          })}
        </svg>
      </div>
        }
        table={
          <AltTable
            open
            caption={title}
            columns={['รายการ', 'ค่า (วัน)', 'ยอดสะสม (วัน)']}
            highlight={selectedId ?? undefined}
            onSelectRow={onSelect}
            rows={steps.map((s) => ({
              key: s.id,
              cells: [
                s.label,
                s.kind === 'total' ? nf(s.value) : s.value > 0 ? `+${nf(s.value)}` : s.value < 0 ? `−${nf(Math.abs(s.value))}` : '0',
                nf(s.to),
              ],
            }))}
          />
        }
      />
      <p className="caption">
        แท่งเขียว = เพิ่ม · แท่งแดง = ลด · เส้นประ = ยอดสะสม{note}
      </p>
    </section>
  );
}
