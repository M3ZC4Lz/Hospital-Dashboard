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

function parsePointKey(key: string | null | undefined): { si: number; period: string } | null {
  if (!key) return null;
  if (key.includes(':')) {
    const idx = key.indexOf(':');
    return { si: Number(key.slice(0, idx)), period: key.slice(idx + 1) };
  }
  return { si: 0, period: key };
}

export function WidgetBody({
  widget,
  metric,
  threshold,
  role,
  selectedKey,
  onOpen,
}: {
  widget: Widget;
  metric: Metric;
  threshold: number;
  role: RoleId;
  selectedKey?: string | null;
  onOpen: (t: SourceTarget, focusKey?: string) => void;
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
      <button
        type="button"
        className={`widget-kpi${selectedKey === 'kpi' ? ' selected' : ''}`}
        aria-pressed={selectedKey === 'kpi'}
        onClick={() => onOpen({ unitId: widget.unitId, metricId: metric.id, period: widget.to }, 'kpi')}
      >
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
    const point = parsePointKey(selectedKey);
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
            selected={point ? { period: point.period, seriesIndex: point.si } : null}
            onSelectPoint={(p, si) => {
              const period = si === 1 ? shiftPeriod(p, -12) : p;
              onOpen({ unitId: widget.unitId, metricId: metric.id, period }, `${si}:${p}`);
            }}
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
      .flatMap((id) => {
        const value = valueOf(id, metric.id, widget.to);
        if (value === null) return [];
        const u = DATA.units.find((x) => x.id === id)!;
        return [{ id, label: u.short, value }];
      });
    return (
      <>
        <p className="mini-period">{periodLabel(widget.to)} · {metric.name}</p>
        <div className="widget-bars">
          <BarChart
            items={items}
            selected={selectedKey}
            onSelect={(id) => onOpen({ unitId: id, metricId: metric.id, period: widget.to }, id)}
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
    const point = parsePointKey(selectedKey);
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
            selected={point ? { category: point.period, seriesIndex: point.si } : null}
            onSelectBar={(p, si) => {
              const period = si === 1 ? shiftPeriod(p, -12) : p;
              onOpen({ unitId: widget.unitId, metricId: metric.id, period }, `${si}:${p}`);
            }}
            formatValue={(v) => nf(v)}
            label={`เปรียบเทียบ ${metric.name} กับปีก่อน`}
          />
        </div>
        <p className="caption">คลิกแท่งเพื่อเปิดตารางของเดือนและปีนั้น</p>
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
    const point = parsePointKey(selectedKey);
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
            selected={point ? { category: point.period, seriesIndex: point.si } : null}
            onSelectSegment={(p, si) => {
              const def = defs[si];
              if (!def) return;
              onOpen({ unitId: def.unit, metricId: def.metric, period: p }, `${si}:${p}`);
            }}
            formatValue={(v) => nf(v)}
            label="วันนอนรายเดือนแยกตามหอผู้ป่วย"
          />
        </div>
        <p className="caption">คลิกส่วนสีเพื่อเปิดตารางของหอผู้ป่วยและเดือนนั้น</p>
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
    const selected =
      selectedKey && selectedKey.includes('|')
        ? { rowId: selectedKey.split('|')[0], colId: selectedKey.slice(selectedKey.indexOf('|') + 1) }
        : null;
    return (
      <>
        <Heatmap
          rows={rows.map((r) => ({ id: r.id, label: r.label }))}
          columns={periods.map((p) => ({ id: p, label: periodShort(p) }))}
          valueFor={(rowId, period) => {
            const row = rows.find((r) => r.id === rowId);
            return row ? cell(row.id, row.metric, period)?.[3] ?? null : null;
          }}
          selected={selected}
          onSelect={(rowId, period) => {
            const row = rows.find((r) => r.id === rowId);
            if (row) onOpen({ unitId: row.id, metricId: row.metric, period }, `${rowId}|${period}`);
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
    const wardValues = ['W5', 'W6', 'NS', 'W4']
      .map((u) => num(u, 'ward_bed_days'))
      .filter((v): v is number => v !== null);
    const ward = wardValues.length ? wardValues.reduce((a, b) => a + b, 0) : null;
    const bedTotal = icu === null ? ward : ward === null ? icu : icu + ward;
    return (
      <>
        <GaugeChart
          label="อัตราสำคัญของโรงพยาบาล"
          selectedId={selectedKey}
          items={[
            {
              id: 'er',
              label: 'ER admit rate',
              value: er && erAdmit !== null ? (erAdmit / er) * 100 : null,
              note: `${periodLabel(p)} · รับไว้รักษา ÷ ผู้ป่วย ER`,
              color: GRAY_SERIES[0],
              onClick: () => onOpen({ unitId: 'ER', metricId: 'er_admit_specialty', period: p }, 'er'),
            },
            {
              id: 'opd1',
              label: 'OPD 1 admit rate',
              value: opd1 && opd1Admit !== null ? (opd1Admit / opd1) * 100 : null,
              note: `${periodLabel(p)} · Admit ÷ ผู้ป่วย OPD 1`,
              color: widget.accent ?? GRAY_SERIES[1],
              onClick: () => onOpen({ unitId: 'OPD1', metricId: 'opd1_admit_specialty', period: p }, 'opd1'),
            },
            {
              id: 'icu',
              label: 'สัดส่วนวันนอน ICU',
              value: icu !== null && bedTotal ? (icu / bedTotal) * 100 : null,
              note: `${periodLabel(p)} · ICU ÷ วันนอนรวม`,
              color: widget.accent ?? GRAY_SERIES[3],
              onClick: () => onOpen({ unitId: 'ICU', metricId: 'icu_bed_days', period: p }, 'icu'),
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
    const point = parsePointKey(selectedKey);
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
            selected={point ? { period: point.period, seriesIndex: 0 } : null}
            onSelectPoint={(p) => onOpen({ unitId: widget.unitId, metricId: metric.id, period: p }, `0:${p}`)}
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
    const point = parsePointKey(selectedKey);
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
            selected={point ? { period: point.period, seriesIndex: point.si } : null}
            onSelectPoint={(p, si) => {
              const entry = entries[si];
              if (!entry) return;
              onOpen({ unitId: entry.unitId, metricId: entry.metricId, period: p }, `${si}:${p}`);
            }}
            formatValue={(v) => nf(v)}
            label={byMetric ? `หลายตัวชี้วัด · ${unit.short}` : `${metric.name} หลายหน่วยงาน`}
          />
        </div>
        <p className="caption">คลิกจุดของเส้นเพื่อเปิดตารางของหน่วยงานหรือตัวชี้วัดนั้น</p>
      </>
    );
  }

  if (widget.kind === 'donut') {
    const p = widget.to;
    const uids = widget.unitIds?.length ? widget.unitIds : [widget.unitId];
    const items = uids
      .map((uid, i) => {
        const value = valueOf(uid, metric.id, p);
        if (value === null || value <= 0) return null;
        return {
          id: uid,
          label: DATA.units.find((u) => u.id === uid)?.short ?? uid,
          value,
          color: widget.accent && i === 0 ? widget.accent : GRAY_SERIES[i % GRAY_SERIES.length],
        };
      })
      .filter((d): d is NonNullable<typeof d> => d !== null);
    return (
      <>
        <p className="mini-period">{periodLabel(p)} · {metric.name}</p>
        <div className="widget-chart">
          <DonutChart
            items={items}
            selected={selectedKey}
            label={`สัดส่วน ${metric.name} ตามหน่วยงาน`}
            onSelect={(uid) => onOpen({ unitId: uid, metricId: metric.id, period: p }, uid)}
          />
        </div>
        <p className="caption">คลิกชิ้นหรือรายการเพื่อเปิดตาราง</p>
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
          (metricId, unitId, unitIds, defId) =>
            onOpen({ unitId, metricId, period: widget.to, periods, unitIds }, defId),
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
            <RateList rows={b.rows} compact selectedId={selectedKey} />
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
        onClick: () => onOpen({ unitId: uid, metricId: metric.id, period: p }, uid),
      };
    });
    return (
      <>
        <div className="widget-chart">
          <GaugeChart label={`${metric.name} ÷ ${denom.name}`} items={items} selectedId={selectedKey} />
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
            const open = () => onOpen({ unitId: widget.unitId, metricId: metric.id, period: p }, p);
            return (
              <tr
                key={p}
                className={`row-click${selectedKey === p ? ' selected' : ''}`}
                tabIndex={0}
                aria-label={`เปิดข้อมูลอ้างอิง ${periodLabel(p)}`}
                onClick={open}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    open();
                  }
                }}
              >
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
