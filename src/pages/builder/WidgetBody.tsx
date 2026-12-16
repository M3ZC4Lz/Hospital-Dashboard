import { BarChart, GaugeChart, GroupedBarChart, Heatmap, StackedBarChart, TrendChart } from '../../components/Charts';
import type { TrendSeries } from '../../components/Charts';
import { RateList, rateRows } from '../../components/AnalysisPanels';
import { RATE_DEFS, RATE_GROUP_LABEL } from '../../lib/rates';
import type { RateGroup } from '../../lib/rates';
import { DonutChart } from '../../components/DonutChart';
import { Icon } from '../../components/Icons';
import {
  DATA,
  METRIC_MAP,
  cell,
  display,
  nf,
  periodLabel,
  periodRange,
  periodShort,
  shiftPeriod,
  statusLabel,
  unitsWithMetric,
  valueOf,
} from '../../lib/model';
import type { Metric, RoleId, Status } from '../../lib/model';
import { GRAY_SERIES } from './presets';
import type { SourceTarget, Widget } from './presets';

export function WidgetBody({
  widget,
  metric,
  threshold,
  role,
  onOpen,
}: {
  widget: Widget;
  metric: Metric;
  threshold: number;
  role: RoleId;
  onOpen: (t: SourceTarget) => void;
}) {
  const unit = DATA.units.find((u) => u.id === widget.unitId) ?? DATA.units[0];

  if (widget.kind === 'kpi') {
    const row = cell(widget.unitId, metric.id, widget.to);
    const value = row ? row[3] : null;
    const status = (row ? row[4] : 'no_data') as Status;
    const shown = display(metric, value, status, threshold);
    const prev = cell(widget.unitId, metric.id, shiftPeriod(widget.to, -12));
    const prevValue = prev ? prev[3] : null;
    const pct = value !== null && prevValue ? ((value - prevValue) / prevValue) * 100 : null;
    return (
      <button type="button" className="widget-kpi" onClick={() => onOpen({ unitId: widget.unitId, metricId: metric.id, period: widget.to })}>
        <span className="wk-value">
          {shown.text}
          <em>{metric.unit}</em>
        </span>
        <span className="wk-meta">
          {periodLabel(widget.to)} · {unit.short}
          {pct !== null ? <b className={pct >= 0 ? 'up' : 'down'}>{pct >= 0 ? ' ▲' : ' ▼'} {nf(Math.abs(pct), 1)}%</b> : null}
        </span>
        <span className="wk-src">
          <Icon name="file" size={13} /> {row ? DATA.sources[row[5]].sheet : unit.sourceSheet} · ดูที่มา
        </span>
      </button>
    );
  }

  if (widget.kind === 'trend') {
    const periods = periodRange(widget.from, widget.to);
    const series: TrendSeries[] = [
      {
        label: `พ.ศ. ${Number(periods[0].slice(0, 4)) + 543}`,
        color: widget.accent ?? 'var(--w-accent, #374151)',
        points: periods.map((p) => {
          const row = cell(widget.unitId, metric.id, p);
          return { period: p, value: row ? row[3] : null, status: (row ? row[4] : 'awaiting') as Status };
        }),
      },
    ];
    if (widget.compare) {
      const before = periods.map((p) => shiftPeriod(p, -12));
      if (before.some((p) => cell(widget.unitId, metric.id, p))) {
        series.push({
          label: `พ.ศ. ${Number(before[0].slice(0, 4)) + 543}`,
          dashed: true,
          points: periods.map((p, i) => {
            const row = cell(widget.unitId, metric.id, before[i]);
            return { period: p, value: row ? row[3] : null, status: (row ? row[4] : 'awaiting') as Status };
          }),
        });
      }
    }
    return (
      <>
        <div className="chart-legend">
          {series.map((s) => (
            <span key={s.label} className="legend-item">
              <i
                className={s.dashed ? 'swatch dashed' : 'swatch'}
                style={s.dashed ? undefined : { background: s.color ?? 'var(--w-accent, #374151)' }}
              />{' '}
              {s.label}
            </span>
          ))}
          <span className="legend-note">{metric.unit} · {unit.short}</span>
        </div>
        <div className="widget-chart">
          <TrendChart
            series={series}
            periods={periods}
            onSelect={(p) => onOpen({ unitId: widget.unitId, metricId: metric.id, period: p })}
            formatValue={(v) => nf(v)}
            label={`${metric.name} · ${unit.short}`}
          />
        </div>
        <p className="caption">คลิกจุดเพื่อเปิดตาราง</p>
      </>
    );
  }

  if (widget.kind === 'bar') {
    const items = unitsWithMetric(metric.id)
      .filter((id) => DATA.units.some((u) => u.id === id))
      .map((id) => {
        const u = DATA.units.find((x) => x.id === id)!;
        return { id, label: u.short, value: valueOf(id, metric.id, widget.to) ?? 0 };
      })
      .filter((d) => d.value > 0);
    return (
      <>
        <p className="mini-period">{periodLabel(widget.to)} · {metric.name}</p>
        <div className="widget-bars">
          <BarChart
            items={items}
            onSelect={(id) => onOpen({ unitId: id, metricId: metric.id, period: widget.to })}
            formatValue={(v) => nf(v)}
            label={`${metric.name} แยกหน่วยงาน`}
          />
        </div>
        <p className="caption">คลิกแท่งเพื่อเปิดตาราง</p>
      </>
    );
  }

  if (widget.kind === 'grouped') {
    const periods = periodRange(widget.from, widget.to);
    const before = periods.map((p) => shiftPeriod(p, -12));
    const current = periods.map((p) => cell(widget.unitId, metric.id, p)?.[3] ?? null);
    const previous = before.map((p) => cell(widget.unitId, metric.id, p)?.[3] ?? null);
    if (widget.compare && !previous.some((v) => v !== null)) {
      return <div className="lock-inline">ไม่มีข้อมูลปีก่อนสำหรับตัวชี้วัดนี้</div>;
    }
    return (
      <>
        <div className="widget-chart">
          <GroupedBarChart
            categories={periods}
            categoryLabel={periodShort}
            series={[
              {
                label: `พ.ศ. ${Number(periods[0].slice(0, 4)) + 543}`,
                color: widget.accent ?? GRAY_SERIES[0],
                points: current,
              },
              ...(widget.compare
                ? [{
                    label: `พ.ศ. ${Number(before[0].slice(0, 4)) + 543}`,
                    color: '#cbd5e1',
                    points: previous,
                  }]
                : []),
            ]}
            onSelect={(p) => onOpen({ unitId: widget.unitId, metricId: metric.id, period: p })}
            formatValue={(v) => nf(v)}
            label={`เปรียบเทียบ ${metric.name} กับปีก่อน`}
          />
        </div>
        <p className="caption">คลิกเดือนเพื่อเปิดตาราง</p>
      </>
    );
  }

  if (widget.kind === 'stacked') {
    const periods = periodRange(widget.from, widget.to);
    const defs = [
      { label: 'W.5', color: widget.accent ?? GRAY_SERIES[0], unit: 'W5', metric: 'ward_bed_days' },
      { label: 'W.6', color: GRAY_SERIES[2], unit: 'W6', metric: 'ward_bed_days' },
      { label: 'NS', color: GRAY_SERIES[1], unit: 'NS', metric: 'ward_bed_days' },
      { label: 'ICU', color: GRAY_SERIES[3], unit: 'ICU', metric: 'icu_bed_days' },
      { label: 'W.4', color: GRAY_SERIES[4], unit: 'W4', metric: 'ward_bed_days' },
    ];
    return (
      <>
        <div className="widget-chart">
          <StackedBarChart
            categories={periods}
            categoryLabel={periodShort}
            series={defs.map((s) => ({
              label: s.label,
              color: s.color,
              points: periods.map((p) => cell(s.unit, s.metric, p)?.[3] ?? null),
            }))}
            onSelect={(p) => onOpen({ unitId: 'W5', metricId: 'ward_bed_days', period: p })}
            formatValue={(v) => nf(v)}
            label="วันนอนรายเดือนแยกตามหอผู้ป่วย"
          />
        </div>
        <p className="caption">คลิกเดือนเพื่อเปิดตาราง W.5</p>
      </>
    );
  }

  if (widget.kind === 'heatmap') {
    const periods = periodRange(widget.from, widget.to);
    const rows = [
      { id: 'W5', label: 'W.5', metric: 'ward_bed_days' },
      { id: 'W6', label: 'W.6', metric: 'ward_bed_days' },
      { id: 'NS', label: 'NS', metric: 'ward_bed_days' },
      { id: 'ICU', label: 'ICU', metric: 'icu_bed_days' },
      { id: 'W4', label: 'W.4', metric: 'ward_bed_days' },
    ];
    return (
      <>
        <Heatmap
          rows={rows.map((r) => ({ id: r.id, label: r.label }))}
          columns={periods.map((p) => ({ id: p, label: periodShort(p) }))}
          valueFor={(rowId, period) => {
            const row = rows.find((r) => r.id === rowId);
            return row ? cell(row.id, row.metric, period)?.[3] ?? null : null;
          }}
          onSelect={(rowId, period) => {
            const row = rows.find((r) => r.id === rowId);
            if (row) onOpen({ unitId: row.id, metricId: row.metric, period });
          }}
          formatValue={(v) => nf(v)}
          label="ความหนาแน่นวันนอนรายหอผู้ป่วยและเดือน"
          color={widget.accent}
        />
        <p className="caption">คลิกช่องเพื่อเปิดตาราง · — = ไม่มีข้อมูล</p>
      </>
    );
  }

  if (widget.kind === 'gauge') {
    const p = widget.to;
    const num = (u: string, mid: string) => cell(u, mid, p)?.[3] ?? null;
    const er = num('ER', 'service_person');
    const erAdmit = num('ER', 'er_admit_specialty');
    const opd1 = num('OPD1', 'service_person');
    const opd1Admit = num('OPD1', 'opd1_admit_specialty');
    const icu = num('ICU', 'icu_bed_days');
    const ward = ['W5', 'W6', 'NS', 'W4'].reduce((a, u) => a + (num(u, 'ward_bed_days') ?? 0), 0);
    const bedTotal = icu === null ? ward || null : icu + ward;
    return (
      <>
        <GaugeChart
          label="อัตราสำคัญของโรงพยาบาล"
          items={[
            {
              id: 'er',
              label: 'ER admit rate',
              value: er && erAdmit !== null ? (erAdmit / er) * 100 : null,
              note: `${periodLabel(p)} · รับไว้รักษา ÷ ผู้ป่วย ER`,
              color: GRAY_SERIES[0],
              onClick: () => onOpen({ unitId: 'ER', metricId: 'er_admit_specialty', period: p }),
            },
            {
              id: 'opd1',
              label: 'OPD 1 admit rate',
              value: opd1 && opd1Admit !== null ? (opd1Admit / opd1) * 100 : null,
              note: `${periodLabel(p)} · Admit ÷ ผู้ป่วย OPD 1`,
              color: widget.accent ?? GRAY_SERIES[1],
              onClick: () => onOpen({ unitId: 'OPD1', metricId: 'opd1_admit_specialty', period: p }),
            },
            {
              id: 'icu',
              label: 'สัดส่วนวันนอน ICU',
              value: icu !== null && bedTotal ? (icu / bedTotal) * 100 : null,
              note: `${periodLabel(p)} · ICU ÷ วันนอนรวม`,
              color: widget.accent ?? GRAY_SERIES[3],
              onClick: () => onOpen({ unitId: 'ICU', metricId: 'icu_bed_days', period: p }),
            },
          ]}
        />
        <p className="caption">คลิกมาตรวัดเพื่อเปิดตาราง</p>
      </>
    );
  }

  if (widget.kind === 'area') {
    const periods = periodRange(widget.from, widget.to);
    const series: TrendSeries[] = [
      {
        label: metric.name,
        color: widget.accent ?? 'var(--w-accent, #374151)',
        points: periods.map((p) => {
          const row = cell(widget.unitId, metric.id, p);
          return { period: p, value: row ? row[3] : null, status: (row ? row[4] : 'awaiting') as Status };
        }),
      },
    ];
    return (
      <>
        <div className="chart-legend">
          <span className="legend-note">{metric.unit} · {unit.short}</span>
        </div>
        <div className="widget-chart">
          <TrendChart
            series={series}
            periods={periods}
            area
            onSelect={(p) => onOpen({ unitId: widget.unitId, metricId: metric.id, period: p })}
            formatValue={(v) => nf(v)}
            label={`${metric.name} · ${unit.short} (พื้นที่)`}
          />
        </div>
        <p className="caption">คลิกจุดเพื่อเปิดตาราง</p>
      </>
    );
  }

  if (widget.kind === 'multiline') {
    const periods = periodRange(widget.from, widget.to);
    const ids = widget.metricIds?.length ? widget.metricIds : [widget.metricId];
    const byMetric = ids.length > 1;
    const entries = byMetric
      ? ids.map((mid) => ({ label: METRIC_MAP.get(mid)?.name ?? mid, unitId: widget.unitId, metricId: mid }))
      : (widget.unitIds?.length ? widget.unitIds : [widget.unitId]).map((uid) => ({
          label: DATA.units.find((u) => u.id === uid)?.short ?? uid,
          unitId: uid,
          metricId: ids[0],
        }));
    const series: TrendSeries[] = entries.map((e, i) => ({
      label: e.label,
      color: widget.accent && i === 0 ? widget.accent : GRAY_SERIES[i % GRAY_SERIES.length],
      points: periods.map((p) => {
        const row = cell(e.unitId, e.metricId, p);
        return { period: p, value: row ? row[3] : null, status: (row ? row[4] : 'awaiting') as Status };
      }),
    }));
    return (
      <>
        <div className="chart-legend">
          {series.map((s) => (
            <span key={s.label} className="legend-item">
              <i className="swatch" style={{ background: s.color, height: 3 }} /> {s.label}
            </span>
          ))}
          <span className="legend-note">{byMetric ? unit.short : metric.unit}</span>
        </div>
        <div className="widget-chart">
          <TrendChart
            series={series}
            periods={periods}
            onSelect={(p) => onOpen({ unitId: entries[0].unitId, metricId: entries[0].metricId, period: p })}
            formatValue={(v) => nf(v)}
            label={byMetric ? `หลายตัวชี้วัด · ${unit.short}` : `${metric.name} หลายหน่วยงาน`}
          />
        </div>
        <p className="caption">คลิกจุดเพื่อเปิดตาราง</p>
      </>
    );
  }

  if (widget.kind === 'donut') {
    const p = widget.to;
    const uids = widget.unitIds?.length ? widget.unitIds : [widget.unitId];
    const items = uids
      .map((uid, i) => ({
        id: uid,
        label: DATA.units.find((u) => u.id === uid)?.short ?? uid,
        value: valueOf(uid, metric.id, p) ?? 0,
        color: widget.accent && i === 0 ? widget.accent : GRAY_SERIES[i % GRAY_SERIES.length],
      }))
      .filter((d) => d.value > 0);
    return (
      <>
        <p className="mini-period">{periodLabel(p)} · {metric.name}</p>
        <div className="widget-chart">
          <DonutChart
            items={items}
            label={`สัดส่วน ${metric.name} ตามหน่วยงาน`}
            onSelect={(uid) => onOpen({ unitId: uid, metricId: metric.id, period: p })}
          />
        </div>
        <p className="caption">คลิกเพื่อเปิดตาราง</p>
      </>
    );
  }

  if (widget.kind === 'rates') {
    const periods = periodRange(widget.from, widget.to);
    const groups: RateGroup[] = ['icu', 'ipd', 'ob'];
    const blocks = groups
      .map((group) => ({
        group,
        rows: rateRows(
          RATE_DEFS.filter((d) => d.group === group),
          periods,
          role,
          (metricId, unitId) => onOpen({ unitId, metricId, period: widget.to }),
        ),
      }))
      .filter((b) => b.rows.length > 0);
    if (!blocks.length) {
      return <div className="lock-inline"><Icon name="shield" size={16} /> ต้องมีสิทธิ์ผู้รับผิดชอบข้อมูลเพื่อดูอัตราคุณภาพ</div>;
    }
    return (
      <>
        {blocks.map((b) => (
          <div key={b.group} className="rate-group">
            <p className="mini-period">{RATE_GROUP_LABEL[b.group]}</p>
            <RateList rows={b.rows} compact />
          </div>
        ))}
        <p className="caption">— = คำนวณไม่ได้ · คลิกแถวเพื่อเปิดตาราง</p>
      </>
    );
  }

  if (widget.kind === 'rate') {
    const p = widget.to;
    const denom = METRIC_MAP.get(widget.denomId ?? '') ?? null;
    if (!denom) return <div className="lock-inline">เลือกตัวหารของอัตราในการตั้งค่า</div>;
    const uids = widget.unitIds?.length ? widget.unitIds : [widget.unitId];
    const items = uids.map((uid, i) => {
      const num = valueOf(uid, metric.id, p);
      const den = valueOf(uid, denom.id, p);
      return {
        id: uid,
        label: DATA.units.find((u) => u.id === uid)?.short ?? uid,
        value: num !== null && den ? (num / den) * 100 : null,
        note: `${periodLabel(p)} · ${metric.name} ÷ ${denom.name}`,
        color: widget.accent && i === 0 ? widget.accent : GRAY_SERIES[i % GRAY_SERIES.length],
        onClick: () => onOpen({ unitId: uid, metricId: metric.id, period: p }),
      };
    });
    return (
      <>
        <div className="widget-chart">
          <GaugeChart label={`${metric.name} ÷ ${denom.name}`} items={items} />
        </div>
        <p className="caption">คลิกเพื่อเปิดตาราง</p>
      </>
    );
  }

  const periods = periodRange(widget.from, widget.to);
  return (
    <div className="widget-table">
      <table className="data compact">
        <thead>
          <tr>
            <th>ช่วงเวลา</th>
            <th className="right">ค่า</th>
            <th>สถานะ</th>
            <th>แหล่งข้อมูล</th>
          </tr>
        </thead>
        <tbody>
          {periods.map((p) => {
            const row = cell(widget.unitId, metric.id, p);
            const shown = display(metric, row ? row[3] : null, (row ? row[4] : 'no_data') as Status, threshold);
            return (
              <tr key={p} onClick={() => onOpen({ unitId: widget.unitId, metricId: metric.id, period: p })}>
                <td>{periodLabel(p)}</td>
                <td className={`right strong${shown.suppressed ? ' suppressed' : ''}`}>{shown.text}</td>
                <td>{row ? statusLabel(row[4]) : 'ไม่มีข้อมูล'}</td>
                <td className="muted-cell">{row ? DATA.sources[row[5]].sheet : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

