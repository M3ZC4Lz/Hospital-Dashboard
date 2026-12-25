import { AltTable, ChartTableSwitch, TrendChart } from './Charts';
import type { TrendSeries } from './Charts';
import { Icon } from './Icons';
import { PanelHead } from './PanelHead';
import { DATA, canViewCategory, display, nf, periodLabel, statusLabel } from '../lib/model';
import type { Metric, RoleId, UnitInfo, Status } from '../lib/model';

export interface TrendRow {
  unitId: string;
  source: string;
  period: string;
  value: number | null;
  status: Status;
}

interface Props {
  role: RoleId;
  metric: Metric;
  unit: UnitInfo;
  metricOptions: Metric[];
  metricId: string;
  unitId: string;
  compare: boolean;
  trend: TrendSeries[];
  periods: string[];
  selectedPeriod: string | null;
  selectedPoint?: { period: string; seriesIndex?: number } | string | null;
  selectedRow: TrendRow | undefined;
  threshold: number;
  onMetricChange: (id: string) => void;
  onUnitChange: (id: string) => void;
  onCompareChange: (v: boolean) => void;
  onSelectPeriod: (period: string) => void;
  onSelectPoint?: (period: string, seriesIndex: number) => void;
  effectiveUnitShort: (id: string) => string;
}

export function TrendPanel({
  role,
  metric,
  unit,
  metricOptions,
  metricId,
  unitId,
  compare,
  trend,
  periods,
  selectedPeriod,
  selectedPoint,
  selectedRow,
  threshold,
  onMetricChange,
  onUnitChange,
  onCompareChange,
  onSelectPeriod,
  onSelectPoint,
  effectiveUnitShort,
}: Props) {
  const hasData = trend.some((s) => s.points.some((p) => p.value !== null));
  return (
    <>
        <section className="panel w7">
          <PanelHead
            th="แนวโน้มจำนวนผู้รับบริการ"
            right={
              <div className="panel-controls">
                <select value={metricId} onChange={(e) => { onMetricChange(e.target.value); }} aria-label="ตัวชี้วัด">
                  {metricOptions.length === 0 ? (
                    <option value={metric.id}>{metric.name}</option>
                  ) : (
                    Object.entries(DATA.categories)
                      .filter(([id]) => canViewCategory(role, id))
                      .map(([id, label]) => {
                        const opts = metricOptions.filter((m) => m.category === id);
                        if (!opts.length) return null;
                        return (
                          <optgroup key={id} label={label}>
                            {opts.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                          </optgroup>
                        );
                      })
                  )}
                </select>
                <select value={unitId} onChange={(e) => onUnitChange(e.target.value)} aria-label="หน่วยงาน">
                  {DATA.units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
                <label className="check-inline">
                  <input type="checkbox" checked={compare} onChange={(e) => onCompareChange(e.target.checked)} />
                  เทียบปีก่อน
                </label>
              </div>
            }
          />
          {!hasData ? (
            <div className="empty-panel">
              <strong>ไม่พบข้อมูลในช่วงเวลาที่เลือก</strong>
              <span>ลองเปลี่ยนช่วงเวลาหรือหน่วยงานด้านบน</span>
            </div>
          ) : (
          <ChartTableSwitch
            label={`แนวโน้ม ${metric.name} ของ ${unit.name}`}
            chart={
              <>
                <div className="chart-legend">
                  {trend.map((s) => (
                    <span key={s.label} className="legend-item">
                      <i className={s.dashed ? 'swatch dashed' : 'swatch'} /> {s.label}
                    </span>
                  ))}
                  <span className="legend-note">{metric.unit} · {unit.short}</span>
                </div>
                <TrendChart
                  series={trend}
                  periods={periods}
                  selected={selectedPoint ?? selectedPeriod}
                  onSelect={onSelectPeriod}
                  onSelectPoint={onSelectPoint}
                  formatValue={(v) => nf(v)}
                  label={`แนวโน้ม ${metric.name} ของ ${unit.name}`}
                />
                {selectedRow ? (
                  <div className="point-detail">
                    <Icon name="chart" size={14} />
                    <span>{periodLabel(selectedRow.period)}</span>
                    <b>{display(metric, selectedRow.value, selectedRow.status, threshold).text} {metric.unit}</b>
                    <span className="muted">{effectiveUnitShort(selectedRow.unitId)} · {selectedRow.source} · {statusLabel(selectedRow.status)}</span>
                  </div>
                ) : null}
              </>
            }
            table={
              <AltTable
                open
                caption={`${metric.name} · ${unit.short}`}
                columns={['ช่วงเวลา', 'ค่า', 'หน่วย', 'สถานะ']}
                highlight={selectedPeriod ?? undefined}
                onSelectRow={onSelectPeriod}
                rows={trend[0].points.map((p) => ({
                  key: p.period,
                  cells: [periodLabel(p.period), display(metric, p.value, p.status, threshold).text, metric.unit, statusLabel(p.status)],
                }))}
              />
            }
          />
          )}
        </section>
    </>
  );
}
