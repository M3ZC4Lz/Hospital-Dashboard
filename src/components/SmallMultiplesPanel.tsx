import { useEffect, useMemo, useState } from 'react';
import { AltTable, ChartTableSwitch } from './Charts';
import { PanelHead } from './PanelHead';
import {
  DATA,
  METRIC_MAP,
  canViewMetric,
  cell,
  display,
  niceCeil,
  periodShort,
  statusLabel,
  unitsWithMetric,
} from '../lib/model';
import type { Metric, RoleId, Status } from '../lib/model';

const W = 180;
const H = 48;
const PAD = 4;

interface Props {
  role: RoleId;
  currentMetricId: string;
  periods: string[];
  threshold: number;
  selectedUnitId: string | null;
  inspectedUnitId?: string | null;
  onSelectUnit: (unitId: string) => void;
  onInspectUnit?: (unitId: string, metricId: string) => void;
}

/** กราฟเส้นเล็กหลายช่องของหน่วยงานทั้งหมดในตัวชี้วัดเดียว ใช้สเกลค่าเดียวกัน */
export function SmallMultiplesPanel({
  role,
  currentMetricId,
  periods,
  threshold,
  selectedUnitId,
  inspectedUnitId,
  onSelectUnit,
  onInspectUnit,
}: Props) {
  const shared = useMemo(
    () =>
      DATA.metrics.filter(
        (m) =>
          canViewMetric(role, m) &&
          unitsWithMetric(m.id).filter((id) => id !== 'HOSP').length > 1,
      ),
    [role],
  );
  const [metricId, setMetricId] = useState(() => {
    const match = shared.find((m) => m.id === currentMetricId);
    return match?.id ?? shared.find((m) => m.id === 'service_person')?.id ?? shared[0]?.id ?? currentMetricId;
  });

  // เปลี่ยนตามตัวชี้วัดหลักเมื่อตัวชี้วัดนั้นเทียบข้ามหน่วยงานได้
  useEffect(() => {
    if (shared.some((m) => m.id === currentMetricId)) setMetricId(currentMetricId);
  }, [currentMetricId, shared]);

  const metric: Metric = METRIC_MAP.get(metricId) ?? shared[0] ?? DATA.metrics[0];
  if (!shared.length) return null;

  const units = unitsWithMetric(metric.id)
    .filter((id) => id !== 'HOSP')
    .map((id) => DATA.units.find((u) => u.id === id))
    .filter((u): u is NonNullable<typeof u> => Boolean(u));

  const rows = units.map((unit) => {
    const points = periods.map((period) => {
      const row = cell(unit.id, metric.id, period);
      const value = row ? row[3] : null;
      const status: Status = row ? row[4] : 'awaiting';
      const shown = display(metric, value, status, threshold);
      return {
        period,
        status,
        value,
        text: shown.text,
        plot: shown.suppressed ? null : value,
      };
    });
    return { unit, points };
  });

  // ซ่อนการ์ดเมื่อทุกหน่วยงานไม่มีข้อมูลในช่วงเวลาที่เลือก
  if (!rows.some((r) => r.points.some((p) => p.value !== null))) return null;

  const max = niceCeil(
    Math.max(1, ...rows.flatMap((r) => r.points.map((p) => p.plot ?? 0))),
  );
  const x = (i: number) => (periods.length > 1 ? PAD + (i * (W - PAD * 2)) / (periods.length - 1) : W / 2);
  const y = (v: number) => H - PAD - (v / max) * (H - PAD * 2);
  const rangeLabel =
    periods.length > 1 ? `${periodShort(periods[0])}–${periodShort(periods[periods.length - 1])}` : periodShort(periods[0]);

  return (
    <section className="panel w12 small-multiples-panel">
      <PanelHead
        th={`แนวโน้มทุกหน่วยงาน: ${metric.name}`}
        right={
          <div className="panel-controls">
            <select
              value={metric.id}
              onChange={(e) => setMetricId(e.target.value)}
              aria-label="ตัวชี้วัดสำหรับเทียบทุกหน่วยงาน"
            >
              {shared.map((m) => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
            <span className="panel-chip">{metric.unit} · {units.length} หน่วยงาน</span>
          </div>
        }
      />
      <ChartTableSwitch
        label={`แนวโน้ม ${metric.name} ของทุกหน่วยงาน`}
        chart={
      <div className="small-multiples" role="group" aria-label={`แนวโน้ม ${metric.name} ของทุกหน่วยงาน`}>
        {rows.map(({ unit, points }) => {
          const latest = points[points.length - 1];
          const latestText = latest.value === null ? '—' : latest.text;
          let d = '';
          let started = false;
          const dots: { cx: number; cy: number; last: boolean }[] = [];
          let lastDot = -1;
          points.forEach((p, i) => {
            if (p.plot === null) {
              started = false;
              return;
            }
            d += `${started ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.plot).toFixed(1)} `;
            started = true;
            dots.push({ cx: x(i), cy: y(p.plot), last: false });
            lastDot = dots.length - 1;
          });
          if (lastDot >= 0) dots[lastDot].last = true;

          return (
            <div
              key={unit.id}
              className={`sm-card${selectedUnitId === unit.id ? ' selected' : ''}${inspectedUnitId === unit.id ? ' inspected' : ''}`}
            >
              <button
                type="button"
                className="sm-open"
                aria-label={`${unit.short}: ${metric.name} ล่าสุด ${latestText}${latest.value === null || latest.text.startsWith('<') ? '' : ` ${metric.unit}`} (${statusLabel(latest.status)})`}
                title={`${unit.name} · ${metric.name} · ${rangeLabel}`}
                onClick={() => {
                  if (onInspectUnit) onInspectUnit(unit.id, metric.id);
                  else onSelectUnit(unit.id);
                }}
              >
              <span className="sm-head">
                <b>{unit.short}</b>
                <span className="sm-latest">
                  {latestText}
                  {latest.value !== null && !latest.text.startsWith('<') ? <em>{metric.unit}</em> : null}
                </span>
              </span>
              <svg className="sm-chart" viewBox={`0 0 ${W} ${H}`} aria-hidden="true" focusable="false">
                <line x1={PAD} x2={W - PAD} y1={H - PAD} y2={H - PAD} className="sm-base" />
                {points.map((p, i) =>
                  p.plot === null ? (
                    <line
                      key={p.period}
                      x1={x(i) - 3}
                      x2={x(i) + 3}
                      y1={H - PAD}
                      y2={H - PAD}
                      className="sm-gap"
                    />
                  ) : null,
                )}
                {d ? <path d={d} className="sm-line" /> : null}
                {dots.map((dot, i) => (
                  <circle
                    key={i}
                    cx={dot.cx}
                    cy={dot.cy}
                    r={dot.last ? 2.6 : 1.5}
                    className={dot.last ? 'sm-dot last' : 'sm-dot'}
                  />
                ))}
              </svg>
              </button>
              <button
                type="button"
                className="sm-filter no-print"
                aria-pressed={selectedUnitId === unit.id}
                aria-label={`กรองเฉพาะ ${unit.short}`}
                title={`กรองเฉพาะ ${unit.short}`}
                onClick={() => onSelectUnit(unit.id)}
              >
                กรอง
              </button>
            </div>
          );
        })}
      </div>
        }
        table={
          <AltTable
            open
            caption={`${metric.name} · ${rangeLabel}`}
            columns={['หน่วยงาน', ...periods.map(periodShort)]}
            highlight={inspectedUnitId ?? undefined}
            onSelectRow={(unitId) => {
              if (onInspectUnit) onInspectUnit(unitId, metric.id);
              else onSelectUnit(unitId);
            }}
            rows={rows.map(({ unit, points }) => ({
              key: unit.id,
              cells: [unit.short, ...points.map((p) => p.text)],
            }))}
          />
        }
      />
      <p className="caption">
        {rangeLabel} · เส้นขาด = ไม่มีข้อมูล (—) หรือถูกปกปิด (&lt;N) ไม่ใช่ศูนย์ · สเกลเดียวกันทุกช่อง
      </p>
    </section>
  );
}
