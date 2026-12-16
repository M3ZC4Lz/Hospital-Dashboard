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
  onSelect,
}: {
  wardCompare: WardCompareRow[];
  onSelect: (id: string) => void;
}) {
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
            onSelect={onSelect}
            formatValue={(v) => nf(v)}
            label="เปรียบเทียบจำนวนรับใหม่กับจำนวนจำหน่ายของแต่ละหอผู้ป่วย"
          />
        }
        table={
          <AltTable
            open
            caption="รับใหม่กับจำหน่ายรายหอผู้ป่วย"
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
  selectedPeriod,
  onSelect,
}: {
  periods: string[];
  series: ComponentProps<typeof StackedBarChart>['series'];
  selectedPeriod: string | null;
  onSelect: (period: string) => void;
}) {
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
            selected={selectedPeriod}
            onSelect={onSelect}
            formatValue={(v) => nf(v)}
            label="วันนอนรายเดือนแยกตามหอผู้ป่วย"
          />
        }
        table={
          <AltTable
            open
            caption="วันนอนรายเดือนแยกตามหอผู้ป่วย"
            columns={['เดือน', ...series.map((s) => s.label)]}
            highlight={selectedPeriod ?? undefined}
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
  onSelect,
}: {
  rows: { id: string; label: string }[];
  periods: string[];
  valueFor: (rowId: string, period: string) => number | null;
  onSelect: (rowId: string, period: string) => void;
}) {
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
}: {
  last: string;
  items: ComponentProps<typeof GaugeChart>['items'];
}) {
  return (
    <section className="panel w5">
      <PanelHead th="มาตรวัดอัตราสำคัญ" right={<span className="panel-chip">{periodLabel(last)}</span>} />
      <ChartTableSwitch
        label="อัตราสำคัญของโรงพยาบาล"
        chart={<GaugeChart label="อัตราสำคัญของโรงพยาบาล" items={items} />}
        table={
          <AltTable
            open
            caption={`อัตราสำคัญ · ${periodLabel(last)}`}
            columns={['ตัวชี้วัด', 'ค่า', 'หมายเหตุ']}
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
