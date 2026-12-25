import type { ComponentProps } from 'react';
import { AltTable, ChartTableSwitch, GaugeChart, GroupedBarChart, Heatmap, StackedBarChart } from './Charts';
import { PanelHead } from './PanelHead';
import { nf, periodLabel, periodShort, yearLabel } from '../lib/model';

export interface WardCompareRow {
  id: string;
  label: string;
  metric: string;
  admit: number | null;
  discharge: number | null;
}

export function AdmissionPanel({
  wardCompare,
  selected,
  onSelectBar,
}: {
  wardCompare: WardCompareRow[];
  selected?: { category: string; seriesIndex?: number } | string | null;
  onSelectBar: (id: string, seriesIndex: number) => void;
}) {
  if (!wardCompare.some((w) => w.admit !== null || w.discharge !== null)) return null;
  return (
    <section className="panel w7">
      <PanelHead th="เปรียบเทียบรับใหม่กับจำหน่ายรายหอผู้ป่วย" right={<span className="panel-chip">รวมช่วงที่เลือก</span>} />
      <ChartTableSwitch
        label="เปรียบเทียบจำนวนรับใหม่กับจำนวนจำหน่ายของแต่ละหอผู้ป่วย"
        chart={
          <GroupedBarChart
            categories={wardCompare.map((w) => w.id)}
            categoryLabel={(id) => wardCompare.find((w) => w.id === id)?.label ?? id}
            series={[
              { label: 'รับใหม่ / ผู้ป่วย', color: '#0f766e', points: wardCompare.map((w) => w.admit) },
              { label: 'จำหน่าย', color: '#2c9a5a', points: wardCompare.map((w) => w.discharge) },
            ]}
            selected={selected}
            onSelectBar={onSelectBar}
            formatValue={(v) => nf(v)}
            label="เปรียบเทียบจำนวนรับใหม่กับจำนวนจำหน่ายของแต่ละหอผู้ป่วย"
          />
        }
        table={
          <AltTable
            open
            caption="รับใหม่กับจำหน่ายรายหอผู้ป่วย"
            onSelectRow={(id) => onSelectBar(id, 0)}
            columns={['หอผู้ป่วย', 'รับใหม่ / ผู้ป่วย', 'จำหน่าย']}
            rows={wardCompare.map((w) => ({
              key: w.id,
              cells: [w.label, w.admit === null ? '—' : nf(w.admit), w.discharge === null ? '—' : nf(w.discharge)],
            }))}
          />
        }
      />
      <p className="caption">รับใหม่กับจำหน่ายนิยามต่างกัน ใช้เทียบแนวโน้ม ไม่ใช่ยอดคงเหลือ</p>
    </section>
  );
}

export function BedCompositionPanel({
  periods,
  series,
  selected,
  onSelectSegment,
  onSelect,
}: {
  periods: string[];
  series: ComponentProps<typeof StackedBarChart>['series'];
  selected?: { category: string; seriesIndex?: number } | string | null;
  onSelectSegment: (period: string, seriesIndex: number) => void;
  onSelect: (period: string) => void;
}) {
  if (!series.some((s) => s.points.some((p) => p !== null && p !== undefined))) return null;
  return (
    <section className="panel w5">
      <PanelHead th="องค์ประกอบวันนอนรายเดือน" right={<span className="panel-chip">{periods.length ? yearLabel(periods[periods.length - 1]) : '—'}</span>} />
      <ChartTableSwitch
        label="วันนอนรายเดือนแยกตามหอผู้ป่วย"
        chart={
          <StackedBarChart
            categories={periods}
            categoryLabel={periodShort}
            series={series}
            selected={selected}
            onSelect={onSelect}
            onSelectSegment={onSelectSegment}
            formatValue={(v) => nf(v)}
            label="วันนอนรายเดือนแยกตามหอผู้ป่วย"
          />
        }
        table={
          <AltTable
            open
            caption="วันนอนรายเดือนแยกตามหอผู้ป่วย"
            columns={['เดือน', ...series.map((s) => s.label)]}
            highlight={typeof selected === 'string' ? selected : selected?.category}
            onSelectRow={onSelect}
            rows={periods.map((p, i) => ({
              key: p,
              cells: [periodShort(p), ...series.map((s) => (s.points[i] === null || s.points[i] === undefined ? '—' : nf(s.points[i]!)))],
            }))}
          />
        }
      />
    </section>
  );
}

export function HeatmapPanel({
  rows,
  periods,
  valueFor,
  selected,
  onSelect,
}: {
  rows: { id: string; label: string }[];
  periods: string[];
  valueFor: (rowId: string, period: string) => number | null;
  selected?: { rowId: string; colId: string } | null;
  onSelect: (rowId: string, period: string) => void;
}) {
  if (!rows.some((r) => periods.some((p) => valueFor(r.id, p) !== null))) return null;
  return (
    <section className="panel w7">
      <PanelHead th="ความหนาแน่นวันนอนรายหอและเดือน" right={<span className="panel-chip">เข้ม = ค่าสูง</span>} />
      <ChartTableSwitch
        label="ความหนาแน่นวันนอนรายหอผู้ป่วยและเดือน"
        chart={
          <Heatmap
            rows={rows}
            columns={periods.map((p) => ({ id: p, label: periodShort(p) }))}
            valueFor={valueFor}
            selected={selected}
            onSelect={onSelect}
            formatValue={(v) => nf(v)}
            label="ความหนาแน่นวันนอนรายหอผู้ป่วยและเดือน"
          />
        }
        table={
          <AltTable
            open
            caption="ความหนาแน่นวันนอนรายหอผู้ป่วยและเดือน"
            columns={['หอผู้ป่วย', ...periods.map(periodShort)]}
            highlight={selected?.rowId}
            onSelectRow={(rowId) => onSelect(rowId, periods[periods.length - 1])}
            rows={rows.map((r) => ({
              key: r.id,
              cells: [r.label, ...periods.map((p) => {
                const v = valueFor(r.id, p);
                return v === null ? '—' : nf(v);
              })],
            }))}
          />
        }
      />
      <p className="caption">— = ไม่มีข้อมูล ไม่ใช่ศูนย์</p>
    </section>
  );
}

export function GaugePanel({
  last,
  items,
  selectedId,
}: {
  last: string;
  items: ComponentProps<typeof GaugeChart>['items'];
  selectedId?: string | null;
}) {
  if (!items.some((it) => it.value !== null)) return null;
  return (
    <section className="panel w5">
      <PanelHead th="มาตรวัดอัตราสำคัญ" right={<span className="panel-chip">{periodLabel(last)}</span>} />
      <ChartTableSwitch
        label="อัตราสำคัญของโรงพยาบาล"
        chart={<GaugeChart label="อัตราสำคัญของโรงพยาบาล" items={items} selectedId={selectedId} />}
        table={
          <AltTable
            open
            caption={`อัตราสำคัญ · ${periodLabel(last)}`}
            columns={['ตัวชี้วัด', 'ค่า', 'หมายเหตุ']}
            highlight={selectedId ?? undefined}
            onSelectRow={(id) => items.find((it) => it.id === id)?.onClick?.()}
            rows={items.map((it) => ({
              key: it.id,
              cells: [it.label, it.value === null ? '—' : `${nf(it.value, 1)}%`, it.note ?? ''],
            }))}
          />
        }
      />
    </section>
  );
}
