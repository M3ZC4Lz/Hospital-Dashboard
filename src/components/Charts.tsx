import { Fragment, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import type { Status } from '../lib/model';
import { niceCeil, nf, periodShort } from '../lib/model';

/**
 * Roving tabindex: ทั้งกลุ่มมี tab stop เดียว และเลื่อนด้วยปุ่มลูกศร
 * ลดจำนวน tab stops ของกราฟที่มีหลายจุด/หลายช่อง
 */
function useRovingFocus(count: number) {
  const [rawActive, setRawActive] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const active = count > 0 ? Math.min(rawActive, count - 1) : 0;

  const move = (next: number) => {
    if (!count) return;
    const target = Math.max(0, Math.min(count - 1, next));
    setRawActive(target);
    ref.current?.querySelectorAll<HTMLElement>('[data-roving]')[target]?.focus();
  };

  const onKeyDown = (e: ReactKeyboardEvent, index: number, cols = 1) => {
    const next: number | undefined = {
      ArrowLeft: index - 1,
      ArrowRight: index + 1,
      ArrowUp: index - cols,
      ArrowDown: index + cols,
      Home: 0,
      End: count - 1,
    }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    if (e.key !== 'Home' && e.key !== 'End' && (next < 0 || next >= count)) return;
    move(next);
  };

  return { ref, active, setActive: setRawActive, onKeyDown, move };
}

export interface TrendPoint {
  period: string;
  value: number | null;
  status: Status;
}

export interface TrendSeries {
  label: string;
  points: TrendPoint[];
  dashed?: boolean;
  color?: string;
}

export type TrendSelection = { period: string; seriesIndex?: number } | string | null;

interface TrendChartProps {
  series: TrendSeries[];
  periods: string[];
  selected?: TrendSelection;
  onSelect?: (period: string) => void;
  onSelectPoint?: (period: string, seriesIndex: number) => void;
  formatValue?: (v: number) => string;
  label: string;
  area?: boolean;
}

function trendSelected(selected: TrendSelection | undefined, period: string, si: number): boolean {
  if (!selected) return false;
  if (typeof selected === 'string') return selected === period && si === 0;
  if (selected.period !== period) return false;
  return selected.seriesIndex === undefined ? si === 0 : selected.seriesIndex === si;
}

export function TrendChart({
  series,
  periods,
  selected,
  onSelect,
  onSelectPoint,
  formatValue,
  label,
  area,
}: TrendChartProps) {
  const W = 880;
  const H = 330;
  const padL = 74;
  const padR = 26;
  const padT = 22;
  const padB = 46;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const values = series.flatMap((s) => s.points.map((p) => p.value)).filter((v): v is number => v !== null);
  const max = niceCeil(values.length ? Math.max(...values) : 1);
  const step = periods.length > 1 ? plotW / (periods.length - 1) : 0;
  const x = (i: number) => (periods.length > 1 ? padL + i * step : padL + plotW / 2);
  const y = (v: number) => padT + plotH - (v / max) * plotH;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const fmt = formatValue ?? ((v: number) => nf(v));
  const primary = series[0];
  const gaps = periods
    .map((_, i) => (primary && primary.points[i] && primary.points[i].value === null ? i : -1))
    .filter((i) => i >= 0);

  const clickPos = new Map<string, number>();
  series.forEach((s, si) => {
    s.points.forEach((pt, i) => {
      if (pt.value === null) return;
      if (onSelectPoint || (onSelect && si === 0)) {
        clickPos.set(`${si}:${i}`, clickPos.size);
      }
    });
  });
  const roving = useRovingFocus(clickPos.size);
  const selectedPeriod =
    selected && typeof selected === 'object'
      ? selected.period
      : typeof selected === 'string'
        ? selected
        : null;

  return (
    <div className="trend-wrap" ref={roving.ref}>
      <svg className="trend" viewBox={`0 0 ${W} ${H}`} role={clickPos.size ? 'group' : 'img'} aria-label={label} preserveAspectRatio="xMidYMid meet">
        <title>{label}</title>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} className="grid" />
            <text x={padL - 12} y={y(t) + 4} className="axis-label" textAnchor="end">
              {max < 4 ? fmt(t) : fmt(Math.round(t))}
            </text>
          </g>
        ))}
        {periods.map((p, i) => {
          const labelEvery = Math.max(1, Math.ceil(periods.length / 12));
          if (i % labelEvery !== 0 && i !== periods.length - 1 && selectedPeriod !== p) return null;
          return (
            <text
              key={p}
              x={x(i)}
              y={H - 16}
              className="axis-label"
              textAnchor="middle"
              style={{ fontWeight: selectedPeriod === p ? 700 : 400 }}
            >
              {periodShort(p)}
            </text>
          );
        })}
        {gaps.map((i) => (
          <rect
            key={`gap-${periods[i]}`}
            className="gap-band"
            x={x(i) - (step || plotW) / 2}
            y={padT}
            width={step || plotW}
            height={plotH}
          />
        ))}
        {series.map((s, si) => {
          const color = s.color ?? (si === 0 ? '#0f766e' : '#cbd5e1');
          let d = '';
          let started = false;
          s.points.forEach((pt, i) => {
            if (pt.value === null) {
              started = false;
              return;
            }
            d += `${started ? 'L' : 'M'}${x(i)},${y(pt.value)} `;
            started = true;
          });
          const pts = s.points.flatMap((pt, i) => (pt.value === null ? [] : [[x(i), y(pt.value)]]));
          const areaD = pts.length
            ? `M${pts[0][0]},${y(0)} ${pts.map((p) => `L${p[0]},${p[1]}`).join(' ')} L${pts[pts.length - 1][0]},${y(0)} Z`
            : '';
          return (
            <g key={s.label}>
              {area && si === 0 && areaD ? <path d={areaD} fill={color} opacity={0.15} stroke="none" /> : null}
              <path
                d={d}
                fill="none"
                stroke={color}
                strokeWidth={si === 0 ? 2.6 : 1.8}
                strokeDasharray={s.dashed ? '7 6' : undefined}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {s.points.map((pt, i) => {
                if (pt.value === null) return null;
                const pos = clickPos.get(`${si}:${i}`);
                const isSelected = trendSelected(selected, pt.period, si);
                return (
                  <g key={pt.period}>
                    <circle cx={x(i)} cy={y(pt.value)} r={si === 0 ? 4 : 3} fill="#fff" stroke={color} strokeWidth={2} />
                    {pos !== undefined ? (
                      <circle
                        cx={x(i)}
                        cy={y(pt.value)}
                        r={12}
                        fill="transparent"
                        tabIndex={roving.active === pos ? 0 : -1}
                        data-roving
                        role="button"
                        aria-label={`${s.label} ${periodShort(pt.period)} ${fmt(pt.value)}`}
                        aria-pressed={isSelected}
                        style={{ cursor: 'pointer' }}
                        onClick={() => {
                          roving.setActive(pos);
                          if (onSelectPoint) onSelectPoint(pt.period, si);
                          else if (onSelect) onSelect(pt.period);
                        }}
                        onFocus={() => roving.setActive(pos)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            if (onSelectPoint) onSelectPoint(pt.period, si);
                            else if (onSelect) onSelect(pt.period);
                            return;
                          }
                          roving.onKeyDown(e, pos);
                        }}
                      />
                    ) : null}
                    {isSelected ? (
                      <circle cx={x(i)} cy={y(pt.value)} r={9} fill="none" stroke={color} strokeWidth={2.5} className="chart-selected-ring" />
                    ) : null}
                  </g>
                );
              })}
            </g>
          );
        })}
        <line x1={padL} x2={W - padR} y1={y(0)} y2={y(0)} className="axis" />
      </svg>
      {gaps.length ? <p className="caption gap-note">แถบเทา = งวดที่ยังไม่มีข้อมูล (ไม่ใช่ศูนย์)</p> : null}
    </div>
  );
}

export interface BarItem {
  id: string;
  label: string;
  value: number;
  sublabel?: string;
}

export function BarChart({
  items,
  selected,
  onSelect,
  formatValue,
  label,
}: {
  items: BarItem[];
  selected?: string | null;
  onSelect: (id: string) => void;
  formatValue: (v: number) => string;
  label: string;
}) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <div className="bars" role="group" aria-label={label}>
      {items.map((item) => (
        <button
          type="button"
          key={item.id}
          className={`bar-row${selected === item.id ? ' selected' : ''}`}
          onClick={() => onSelect(item.id)}
          aria-pressed={selected === item.id}
        >
          <span className="bar-label">
            {item.label}
            {item.sublabel ? <em>{item.sublabel}</em> : null}
          </span>
          <span className="bar-track">
            <span className="bar-fill" style={{ width: `${Math.max((item.value / max) * 100, item.value > 0 ? 2 : 0)}%` }} />
          </span>
          <span className="bar-value">{formatValue(item.value)}</span>
        </button>
      ))}
    </div>
  );
}

export interface GroupedSeries {
  label: string;
  color: string;
  points: (number | null)[];
}

export type GroupedSelection =
  | { category: string; seriesIndex?: number }
  | string
  | null;

function categorySelected(selected: GroupedSelection | undefined, category: string): boolean {
  if (!selected) return false;
  return typeof selected === 'string' ? selected === category : selected.category === category;
}

function segmentSelected(selected: GroupedSelection | StackSelection | undefined, category: string, si: number): boolean {
  if (!selected || typeof selected === 'string') return false;
  if (selected.category !== category) return false;
  return selected.seriesIndex === undefined || selected.seriesIndex === si;
}

/** กราฟแท่งแนวตั้งแบบกลุ่ม ใช้เปรียบเทียบหลายชุดข้อมูลในแต่ละหมวด */
export function GroupedBarChart({
  categories,
  categoryLabel,
  series,
  selected,
  onSelect,
  onSelectBar,
  formatValue,
  label,
}: {
  categories: string[];
  categoryLabel: (id: string) => string;
  series: GroupedSeries[];
  selected?: GroupedSelection;
  onSelect?: (id: string) => void;
  onSelectBar?: (categoryId: string, seriesIndex: number) => void;
  formatValue: (v: number) => string;
  label: string;
}) {
  const W = 880;
  const H = 320;
  const padL = 74;
  const padR = 22;
  const padT = 18;
  const padB = 50;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const values = series.flatMap((s) => s.points).filter((v): v is number => v !== null);
  const max = niceCeil(values.length ? Math.max(...values) : 1);
  const y = (v: number) => padT + plotH - (v / max) * plotH;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const groupW = plotW / Math.max(categories.length, 1);
  const gap = 3;
  const barW = Math.max(3, Math.min(24, (groupW * 0.68 - gap * (series.length - 1)) / series.length));
  const clusterW = series.length * barW + gap * (series.length - 1);
  const fmt = formatValue;

  const clickPos = new Map<string, number>();
  if (onSelectBar) {
    categories.forEach((_, i) => {
      series.forEach((s, si) => {
        if (s.points[i] !== null) clickPos.set(`${i}:${si}`, clickPos.size);
      });
    });
  }
  const groupClickable = !onSelectBar && Boolean(onSelect);
  const roving = useRovingFocus(groupClickable ? categories.length : clickPos.size);

  return (
    <div className="grouped-wrap" ref={roving.ref}>
      <svg className="grouped" viewBox={`0 0 ${W} ${H}`} role={onSelectBar || onSelect ? 'group' : 'img'} aria-label={label} preserveAspectRatio="xMidYMid meet">
        <title>{label}</title>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} className="grid" />
            <text x={padL - 12} y={y(t) + 4} className="axis-label" textAnchor="end">{fmt(Math.round(t))}</text>
          </g>
        ))}
        {categories.map((c, i) => {
          const gx = padL + i * groupW;
          return (
            <g key={c}>
              {categorySelected(selected, c) ? <rect x={gx + 1} y={padT} width={groupW - 2} height={plotH} fill="#eef5fd" rx={4} /> : null}
              {series.map((s, si) => {
                const v = s.points[i];
                if (v === null) return null;
                const bx = gx + (groupW - clusterW) / 2 + si * (barW + gap);
                const by = y(v);
                const height = Math.max(padT + plotH - by, 0);
                const pos = clickPos.get(`${i}:${si}`);
                const isSel = segmentSelected(selected, c, si);
                return (
                  <Fragment key={s.label}>
                    <rect
                      x={bx}
                      y={by}
                      width={barW}
                      height={height}
                      fill={s.color}
                      rx={2}
                      className={`chart-bar${isSel ? ' selected' : ''}`}
                    >
                      <title>{`${categoryLabel(c)} · ${s.label}: ${fmt(v)}`}</title>
                    </rect>
                    {pos !== undefined && onSelectBar ? (
                      <rect
                        x={bx + barW / 2 - Math.max(barW, 18) / 2}
                        y={by}
                        width={Math.max(barW, 18)}
                        height={Math.max(height, 4)}
                        fill="transparent"
                        tabIndex={roving.active === pos ? 0 : -1}
                        data-roving
                        role="button"
                        aria-label={`${categoryLabel(c)} · ${s.label}: ${fmt(v)}`}
                        aria-pressed={isSel}
                        style={{ cursor: 'pointer' }}
                        onClick={() => {
                          roving.setActive(pos);
                          onSelectBar(c, si);
                        }}
                        onFocus={() => roving.setActive(pos)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onSelectBar(c, si);
                            return;
                          }
                          roving.onKeyDown(e, pos);
                        }}
                      />
                    ) : null}
                  </Fragment>
                );
              })}
              <text x={gx + groupW / 2} y={H - 16} className="axis-label" textAnchor="middle">{categoryLabel(c)}</text>
              {groupClickable && onSelect ? (
                <rect
                  x={gx}
                  y={padT}
                  width={groupW}
                  height={plotH}
                  fill="transparent"
                  tabIndex={roving.active === i ? 0 : -1}
                  data-roving
                  role="button"
                  aria-label={`เปิด ${categoryLabel(c)}`}
                  style={{ cursor: 'pointer' }}
                  onClick={() => {
                    roving.setActive(i);
                    onSelect(c);
                  }}
                  onFocus={() => roving.setActive(i)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelect(c);
                      return;
                    }
                    roving.onKeyDown(e, i);
                  }}
                />
              ) : null}
            </g>
          );
        })}
        <line x1={padL} x2={W - padR} y1={y(0)} y2={y(0)} className="axis" />
      </svg>
      <div className="bar-legend">
        {series.map((s, si) => (
          <span key={s.label}>
            <i style={{ background: s.color }} />
            {s.label}
            {typeof selected === 'object' && selected?.seriesIndex === si ? <b className="legend-selected"> ●</b> : null}
          </span>
        ))}
      </div>
    </div>
  );
}

export interface DumbbellRow {
  id: string;
  label: string;
  current: number | null;
  previous: number | null;
}

export type DumbbellSelection = { id: string; kind?: 'current' | 'previous' } | string | null;

function dumbbellRowSelected(selected: DumbbellSelection | undefined, id: string): boolean {
  if (!selected) return false;
  return typeof selected === 'string' ? selected === id : selected.id === id;
}

/** แถวจุดสองค่าต่อหนึ่งหมวด ใช้เทียบปีนี้กับปีก่อน (slope / dumbbell) */
export function DumbbellChart({
  rows,
  currentLabel,
  previousLabel,
  selected,
  onSelect,
  onSelectPoint,
  formatValue,
  label,
}: {
  rows: DumbbellRow[];
  currentLabel: string;
  previousLabel: string;
  selected?: DumbbellSelection;
  onSelect?: (id: string) => void;
  onSelectPoint?: (id: string, kind: 'current' | 'previous') => void;
  formatValue: (v: number) => string;
  label: string;
}) {
  const W = 520;
  const padL = 58;
  const padR = 18;
  const padT = 18;
  const padB = 28;
  const rowH = 24;
  const plotW = W - padL - padR;
  const plotH = Math.max(rowH, rows.length * rowH);
  const H = padT + plotH + padB;
  const values = rows.flatMap((r) => [r.current, r.previous]).filter((v): v is number => v !== null);
  const max = niceCeil(values.length ? Math.max(...values) : 1);
  const x = (v: number) => padL + (v / max) * plotW;
  const ticks = [0, 0.5, 1].map((t) => t * max);

  const pointPos = new Map<string, number>();
  if (onSelectPoint) {
    rows.forEach((r) => {
      if (r.previous !== null) pointPos.set(`${r.id}:previous`, pointPos.size);
      if (r.current !== null) pointPos.set(`${r.id}:current`, pointPos.size);
    });
  }
  const rowClickable = !onSelectPoint && Boolean(onSelect);
  const roving = useRovingFocus(rowClickable ? rows.length : pointPos.size);

  return (
    <div className="grouped-wrap" ref={roving.ref}>
      <svg className="grouped dumbbell" viewBox={`0 0 ${W} ${H}`} role={onSelectPoint || onSelect ? 'group' : 'img'} aria-label={label} preserveAspectRatio="xMidYMid meet">
        <title>{label}</title>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={padT} y2={padT + plotH} className="grid" />
            <text x={x(t)} y={H - 8} className="axis-label" textAnchor="middle">{formatValue(Math.round(t))}</text>
          </g>
        ))}
        {rows.map((r, i) => {
          const cy = padT + i * rowH + rowH / 2;
          const prevPos = pointPos.get(`${r.id}:previous`);
          const curPos = pointPos.get(`${r.id}:current`);
          const prevSel = typeof selected === 'object' && selected?.id === r.id && selected.kind === 'previous';
          const curSel = (typeof selected === 'object' && selected?.id === r.id && selected.kind === 'current');
          return (
            <g key={r.id}>
              {dumbbellRowSelected(selected, r.id) ? <rect x={0} y={padT + i * rowH} width={W} height={rowH} fill="#f0fdfa" rx={3} /> : null}
              <line x1={padL} x2={W - padR} y1={cy} y2={cy} className="grid" />
              <text x={padL - 8} y={cy + 4} className="axis-label" textAnchor="end">{r.label}</text>
              {r.current !== null && r.previous !== null ? (
                <line x1={x(r.previous)} x2={x(r.current)} y1={cy} y2={cy} className="dumbbell-link" />
              ) : null}
              {r.previous !== null ? (
                <circle cx={x(r.previous)} cy={cy} r={4.5} className="dumbbell-prev">
                  <title>{`${r.label} · ${previousLabel}: ${formatValue(r.previous)}`}</title>
                </circle>
              ) : null}
              {r.current !== null ? (
                <circle cx={x(r.current)} cy={cy} r={4.5} className="dumbbell-cur">
                  <title>{`${r.label} · ${currentLabel}: ${formatValue(r.current)}`}</title>
                </circle>
              ) : null}
              {r.current === null && r.previous === null ? (
                <text x={padL + 6} y={cy + 4} className="axis-label">—</text>
              ) : null}
              {prevSel ? (
                <circle cx={x(r.previous!)} cy={cy} r={9} fill="none" stroke="#475569" strokeWidth={2.5} className="chart-selected-ring" />
              ) : null}
              {curSel ? (
                <circle cx={x(r.current!)} cy={cy} r={9} fill="none" stroke="#0f766e" strokeWidth={2.5} className="chart-selected-ring" />
              ) : null}
              {onSelectPoint && prevPos !== undefined && r.previous !== null ? (
                <circle
                  cx={x(r.previous)}
                  cy={cy}
                  r={11}
                  fill="transparent"
                  tabIndex={roving.active === prevPos ? 0 : -1}
                  data-roving
                  role="button"
                  aria-label={`${r.label} · ${previousLabel}: ${formatValue(r.previous)}`}
                  aria-pressed={prevSel}
                  style={{ cursor: 'pointer' }}
                  onClick={() => {
                    roving.setActive(prevPos);
                    onSelectPoint(r.id, 'previous');
                  }}
                  onFocus={() => roving.setActive(prevPos)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectPoint(r.id, 'previous');
                      return;
                    }
                    roving.onKeyDown(e, prevPos);
                  }}
                />
              ) : null}
              {onSelectPoint && curPos !== undefined && r.current !== null ? (
                <circle
                  cx={x(r.current)}
                  cy={cy}
                  r={11}
                  fill="transparent"
                  tabIndex={roving.active === curPos ? 0 : -1}
                  data-roving
                  role="button"
                  aria-label={`${r.label} · ${currentLabel}: ${formatValue(r.current)}`}
                  aria-pressed={curSel}
                  style={{ cursor: 'pointer' }}
                  onClick={() => {
                    roving.setActive(curPos);
                    onSelectPoint(r.id, 'current');
                  }}
                  onFocus={() => roving.setActive(curPos)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectPoint(r.id, 'current');
                      return;
                    }
                    roving.onKeyDown(e, curPos);
                  }}
                />
              ) : null}
              {rowClickable && onSelect ? (
                <rect
                  x={0}
                  y={padT + i * rowH}
                  width={W}
                  height={rowH}
                  fill="transparent"
                  tabIndex={roving.active === i ? 0 : -1}
                  data-roving
                  role="button"
                  aria-label={`เปิด ${r.label}`}
                  style={{ cursor: 'pointer' }}
                  onClick={() => {
                    roving.setActive(i);
                    onSelect(r.id);
                  }}
                  onFocus={() => roving.setActive(i)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelect(r.id);
                      return;
                    }
                    roving.onKeyDown(e, i);
                  }}
                />
              ) : null}
            </g>
          );
        })}
      </svg>
      <div className="bar-legend">
        <span><i style={{ background: '#0f766e' }} />{currentLabel}</span>
        <span><i style={{ background: '#94a3b8' }} />{previousLabel}</span>
        <span className="legend-note">เส้นเชื่อม = ผลต่าง · ไม่มีจุด = ไม่มีข้อมูลหรือถูกปกปิด</span>
      </div>
    </div>
  );
}

export interface StackSeries {
  label: string;
  color: string;
  points: (number | null)[];
}

export type StackSelection = { category: string; seriesIndex?: number } | string | null;

/** กราฟแท่งแนวตั้งแบบซ้อน ใช้ดูองค์ประกอบรวมในแต่ละช่วง */
export function StackedBarChart({
  categories,
  categoryLabel,
  series,
  selected,
  onSelect,
  onSelectSegment,
  formatValue,
  label,
}: {
  categories: string[];
  categoryLabel: (id: string) => string;
  series: StackSeries[];
  selected?: StackSelection;
  onSelect?: (id: string) => void;
  onSelectSegment?: (categoryId: string, seriesIndex: number) => void;
  formatValue: (v: number) => string;
  label: string;
}) {
  const W = 880;
  const H = 320;
  const padL = 74;
  const padR = 22;
  const padT = 18;
  const padB = 50;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const totals = categories.map((_, i) => series.reduce((a, s) => a + (s.points[i] ?? 0), 0));
  const emptyColumns = categories.map((_, i) => series.every((s) => s.points[i] === null));
  const max = niceCeil(Math.max(1, ...totals));
  const y = (v: number) => padT + plotH - (v / max) * plotH;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const groupW = plotW / Math.max(categories.length, 1);
  const barW = Math.max(6, Math.min(34, groupW * 0.52));
  const fmt = formatValue;

  const segPos = new Map<string, number>();
  if (onSelectSegment) {
    categories.forEach((_, i) => {
      series.forEach((s, si) => {
        const v = s.points[i];
        if (v !== null && v > 0) segPos.set(`${i}:${si}`, segPos.size);
      });
    });
  }
  const groupClickable = !onSelectSegment && Boolean(onSelect);
  const roving = useRovingFocus(groupClickable ? categories.length : segPos.size);

  return (
    <div className="stacked-wrap" ref={roving.ref}>
      <svg className="stacked" viewBox={`0 0 ${W} ${H}`} role={onSelectSegment || onSelect ? 'group' : 'img'} aria-label={label} preserveAspectRatio="xMidYMid meet">
        <title>{label}</title>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} className="grid" />
            <text x={padL - 12} y={y(t) + 4} className="axis-label" textAnchor="end">{fmt(Math.round(t))}</text>
          </g>
        ))}
        {categories.map((c, i) => {
          const gx = padL + i * groupW;
          const bx = gx + (groupW - barW) / 2;
          let acc = 0;
          return (
            <g key={c}>
              {emptyColumns[i] ? (
                <rect className="gap-band" x={gx + 1} y={padT} width={Math.max(groupW - 2, 2)} height={plotH} rx={3} />
              ) : null}
              {categorySelected(selected, c) ? <rect x={gx + 1} y={padT} width={groupW - 2} height={plotH} fill="#eef5fd" rx={4} /> : null}
              {series.map((s, si) => {
                const v = s.points[i];
                if (v === null || v <= 0) return null;
                const base = acc;
                acc += v;
                const top = y(acc);
                const height = y(base) - top;
                const pos = segPos.get(`${i}:${si}`);
                const isSel = segmentSelected(selected, c, si);
                return (
                  <Fragment key={s.label}>
                    <rect
                      x={bx}
                      y={top}
                      width={barW}
                      height={Math.max(height, 0)}
                      fill={s.color}
                      rx={1.5}
                      className={`chart-bar${isSel ? ' selected' : ''}`}
                    >
                      <title>{`${categoryLabel(c)} · ${s.label}: ${fmt(v)}`}</title>
                    </rect>
                    {pos !== undefined && onSelectSegment ? (
                      <rect
                        x={bx}
                        y={top}
                        width={barW}
                        height={Math.max(height, 4)}
                        fill="transparent"
                        tabIndex={roving.active === pos ? 0 : -1}
                        data-roving
                        role="button"
                        aria-label={`${categoryLabel(c)} · ${s.label}: ${fmt(v)}`}
                        aria-pressed={isSel}
                        style={{ cursor: 'pointer' }}
                        onClick={() => {
                          roving.setActive(pos);
                          onSelectSegment(c, si);
                        }}
                        onFocus={() => roving.setActive(pos)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onSelectSegment(c, si);
                            return;
                          }
                          roving.onKeyDown(e, pos);
                        }}
                      />
                    ) : null}
                  </Fragment>
                );
              })}
              <text x={gx + groupW / 2} y={H - 16} className="axis-label" textAnchor="middle">{categoryLabel(c)}</text>
              {groupClickable && onSelect ? (
                <rect
                  x={gx}
                  y={padT}
                  width={groupW}
                  height={plotH}
                  fill="transparent"
                  tabIndex={roving.active === i ? 0 : -1}
                  data-roving
                  role="button"
                  aria-label={`เปิด ${categoryLabel(c)}`}
                  style={{ cursor: 'pointer' }}
                  onClick={() => {
                    roving.setActive(i);
                    onSelect(c);
                  }}
                  onFocus={() => roving.setActive(i)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelect(c);
                      return;
                    }
                    roving.onKeyDown(e, i);
                  }}
                />
              ) : null}
            </g>
          );
        })}
        <line x1={padL} x2={W - padR} y1={y(0)} y2={y(0)} className="axis" />
      </svg>
      <div className="bar-legend">
        {series.map((s) => (
          <span key={s.label}><i style={{ background: s.color }} />{s.label}</span>
        ))}
        {emptyColumns.some(Boolean) ? <span className="legend-note">แถบเทา = เดือนที่ไม่มีข้อมูล</span> : null}
      </div>
    </div>
  );
}

export interface GaugeItem {
  id: string;
  label: string;
  value: number | null;
  note?: string;
  color?: string;
  onClick?: () => void;
}

/** มาตรวัดอัตรา 0–100% */
export function GaugeChart({
  items,
  label,
  selectedId,
}: {
  items: GaugeItem[];
  label: string;
  selectedId?: string | null;
}) {
  const R = 48;
  const C = 2 * Math.PI * R;
  return (
    <div className="gauge-grid" role="group" aria-label={label}>
      {items.map((item) => {
        const pct = item.value === null ? 0 : Math.max(0, Math.min(100, item.value));
        const color = item.color ?? '#0f766e';
        const isSel = selectedId === item.id;
        const content = (
          <>
            <svg viewBox="0 0 120 120" aria-hidden="true">
              <circle cx="60" cy="60" r={R} fill="none" stroke="#e7eef9" strokeWidth="11" />
              <circle
                cx="60"
                cy="60"
                r={R}
                fill="none"
                stroke={color}
                strokeWidth="11"
                strokeLinecap="round"
                strokeDasharray={`${(pct / 100) * C} ${C}`}
                transform="rotate(-90 60 60)"
              />
              <text x="60" y="57" textAnchor="middle" className="gauge-value">
                {item.value === null ? '—' : `${nf(item.value, 1)}`}
              </text>
              <text x="60" y="74" textAnchor="middle" className="gauge-sub">{item.value === null ? '' : '%'}</text>
            </svg>
            <b>{item.label}</b>
            {item.note ? <em>{item.note}</em> : null}
          </>
        );
        return item.onClick ? (
          <button
            type="button"
            key={item.id}
            className={`gauge${isSel ? ' selected' : ''}`}
            title={`${item.label} · เปิดตารางข้อมูล`}
            aria-pressed={isSel}
            onClick={item.onClick}
          >
            {content}
          </button>
        ) : (
          <div key={item.id} className={`gauge${isSel ? ' selected' : ''}`}>{content}</div>
        );
      })}
    </div>
  );
}

/** ตารางความหนาแน่น (heatmap) สำหรับค่าหลายมิติ */
export function Heatmap({
  rows,
  columns,
  valueFor,
  onSelect,
  selected,
  formatValue,
  label,
  color = '#0f766e',
}: {
  rows: { id: string; label: string }[];
  columns: { id: string; label: string }[];
  valueFor: (rowId: string, columnId: string) => number | null;
  onSelect?: (rowId: string, columnId: string) => void;
  selected?: { rowId: string; colId: string } | null;
  formatValue: (v: number) => string;
  label: string;
  color?: string;
}) {
  // เก็บค่าไว้รอบเดียว แล้วใช้ทั้งคำนวณสี ตำแหน่ง roving และตรวจช่องว่าง
  const filled = rows.flatMap((r) =>
    columns.flatMap((c) => {
      const v = valueFor(r.id, c.id);
      return v === null ? [] : [{ r, c, v }];
    }),
  );
  const max = Math.max(1, ...filled.map((cell) => cell.v));
  const valueAt = new Map<string, number>(
    filled.map((cell): [string, number] => [`${cell.r.id}|${cell.c.id}`, cell.v]),
  );
  const posOf = new Map<string, number>(
    filled.map((cell, i): [string, number] => [`${cell.r.id}|${cell.c.id}`, i]),
  );
  const rowIdx = new Map(rows.map((r, i) => [r.id, i] as const));
  const colIdx = new Map(columns.map((c, i) => [c.id, i] as const));
  const roving = useRovingFocus(onSelect ? filled.length : 0);

  // ขึ้น/ลง = ไปแถวถัดไปที่มีข้อมูล แล้วเลือกคอลัมน์ที่ใกล้เดิมที่สุด
  const onCellKey = (e: ReactKeyboardEvent, rowId: string, colId: string, pos: number) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') {
      roving.onKeyDown(e, pos, columns.length);
      return;
    }
    e.preventDefault();
    const step = e.key === 'ArrowDown' ? 1 : -1;
    const r0 = rowIdx.get(rowId) ?? 0;
    const c0 = colIdx.get(colId) ?? 0;
    for (let r = r0 + step; r >= 0 && r < rows.length; r += step) {
      let next: number | undefined;
      let dist = Infinity;
      for (const cell of filled) {
        if (rowIdx.get(cell.r.id) !== r) continue;
        const d = Math.abs((colIdx.get(cell.c.id) ?? 0) - c0);
        if (d < dist) {
          dist = d;
          next = posOf.get(`${cell.r.id}|${cell.c.id}`);
        }
      }
      if (next !== undefined) {
        roving.move(next);
        return;
      }
    }
  };
  return (
    <div className="heatmap-wrap">
      <div
        className="heatmap"
        ref={roving.ref}
        role="group"
        aria-label={label}
        style={{ gridTemplateColumns: `76px repeat(${columns.length}, minmax(0, 1fr))` }}
      >
        <span />
        {columns.map((c) => (
          <span key={c.id} className="heat-head">{c.label}</span>
        ))}
        {rows.map((r) => (
          <Fragment key={r.id}>
            <span className="heat-label">{r.label}</span>
            {columns.map((c) => {
              const key = `${r.id}|${c.id}`;
              const v = valueAt.get(key);
              if (v === undefined) {
                return <span key={c.id} className="heat-cell empty">—</span>;
              }
              const pos = posOf.get(key) ?? 0;
              const ratio = v / max;
              // พื้นหลังเข้มขึ้นเมื่อค่าสูง: ใช้ตัวอักษรขาวเฉพาะเมื่อสีเข้มพอ (คอนทราสต์ผ่าน AA)
              const dark = ratio > 0.45;
              const n = parseInt(color.replace('#', ''), 16);
              const style = {
                background: dark
                  ? `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`
                  : `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${0.08 + ratio * 0.8})`,
                color: dark ? '#ffffff' : '#1e293b',
              };
              const isSel = selected?.rowId === r.id && selected?.colId === c.id;
              return (
                <button
                  type="button"
                  key={c.id}
                  className={`heat-cell${isSel ? ' selected' : ''}`}
                  style={style}
                  title={`${r.label} · ${c.label}: ${formatValue(v)}`}
                  tabIndex={roving.active === pos ? 0 : -1}
                  data-roving
                  aria-pressed={onSelect ? isSel : undefined}
                  onFocus={() => roving.setActive(pos)}
                  onKeyDown={(e) => onCellKey(e, r.id, c.id, pos)}
                  onClick={onSelect ? () => { roving.setActive(pos); onSelect(r.id, c.id); } : undefined}
                  disabled={!onSelect}
                >
                  {formatValue(v)}
                </button>
              );
            })}
          </Fragment>
        ))}
      </div>
      <div className="heat-legend">
        <span>น้อย</span>
        <i />
        <span>มาก</span>
        <em>ค่าสูงสุด {formatValue(max)}</em>
      </div>
    </div>
  );
}

export function AltTable({
  caption,
  columns,
  rows,
  highlight,
  open = true,
  onSelectRow,
}: {
  caption: string;
  columns: string[];
  rows: { key: string; cells: (string | number)[] }[];
  highlight?: string | null;
  open?: boolean;
  onSelectRow?: (key: string) => void;
}) {
  return (
    <details className="alt-table" open={open}>
      <summary>ตารางข้อมูลทางเลือกของกราฟ · {caption}</summary>
      <div className="table-scroll">
        <table className="data compact">
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.key}
                className={`${highlight === r.key ? 'highlight selected' : ''}${onSelectRow ? ' row-click' : ''}`.trim() || undefined}
                tabIndex={onSelectRow ? 0 : undefined}
                aria-label={onSelectRow ? `เปิดข้อมูลอ้างอิงแถว ${r.key}` : undefined}
                onClick={onSelectRow ? () => onSelectRow(r.key) : undefined}
                onKeyDown={
                  onSelectRow
                    ? (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectRow(r.key);
                        }
                      }
                    : undefined
                }
              >
                {r.cells.map((c, i) => (
                  <td key={i} className={typeof c === 'number' || /^[\d,.<]+$/.test(String(c)) ? 'num' : undefined}>
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** สลับมุมมองกราฟกับตารางข้อมูลทางเลือก ใช้ตารางเดิมของกราฟนั้น */
export function ChartTableSwitch({
  label,
  chart,
  table,
}: {
  label: string;
  chart: ReactNode;
  table: ReactNode;
}) {
  const [mode, setMode] = useState<'chart' | 'table'>('chart');
  return (
    <>
      <div className="chart-view-switch no-print" role="group" aria-label={`มุมมองกราฟหรือตาราง: ${label}`}>
        <button
          type="button"
          aria-pressed={mode === 'chart'}
          onClick={() => setMode('chart')}
        >
          กราฟ
        </button>
        <button
          type="button"
          aria-pressed={mode === 'table'}
          onClick={() => setMode('table')}
        >
          ตาราง
        </button>
      </div>
      {mode === 'chart' ? chart : table}
    </>
  );
}
