import type { ComponentProps } from 'react';
import { GaugeChart, GroupedBarChart, Heatmap, StackedBarChart } from './Charts';
import { PanelHead } from './PanelHead';
import { nf, periodLabel, periodShort } from '../lib/model';

export interface WardCompareRow {
  id: string;
  label: string;
  metric: string;
  admit: number;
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
      <PanelHead num={9} en="ADMISSION VS DISCHARGE" th="เปรียบเทียบรับใหม่กับจำหน่ายรายหอผู้ป่วย" right={<span className="panel-chip">รวมช่วงที่เลือก</span>} />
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
      <p className="caption">แท่งคู่แนวตั้ง · คลิกแท่งเพื่อเปิดตารางข้อมูลของหอผู้ป่วย · จำนวนรับใหม่และจำหน่ายนิยามต่างกัน จึงใช้เปรียบเทียบแนวโน้ม ไม่ใช่ยอดคงเหลือ</p>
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
      <PanelHead num={10} en="BED DAYS COMPOSITION" th="องค์ประกอบวันนอนรายเดือน" right={<span className="panel-chip">ปี 2569</span>} />
      <StackedBarChart
        categories={periods}
        categoryLabel={periodShort}
        series={series}
        selected={selectedPeriod}
        onSelect={onSelect}
        formatValue={(v) => nf(v)}
        label="วันนอนรายเดือนแยกตามหอผู้ป่วย"
      />
      <p className="caption">แท่งซ้อนแนวตั้ง · แต่ละสีคือวันนอนของหอผู้ป่วย · คลิกเดือนเพื่อเปิดตารางวันนอน W.5</p>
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
      <PanelHead num={11} en="BED DAYS HEATMAP" th="ความหนาแน่นวันนอนรายหอและเดือน" right={<span className="panel-chip">เข้ม = ค่าสูง</span>} />
      <Heatmap
        rows={rows}
        columns={periods.map((p) => ({ id: p, label: periodShort(p) }))}
        valueFor={valueFor}
        onSelect={onSelect}
        formatValue={(v) => nf(v)}
        label="ความหนาแน่นวันนอนรายหอผู้ป่วยและเดือน"
      />
      <p className="caption">คลิกช่องเพื่อเปิดตารางข้อมูลของหอและเดือนนั้น · ช่อง “—” คือไม่มีข้อมูล ไม่ใช่ศูนย์</p>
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
      <PanelHead num={12} en="KEY RATE GAUGES" th="มาตรวัดอัตราสำคัญ" right={<span className="panel-chip">{periodLabel(last)}</span>} />
      <GaugeChart label="อัตราสำคัญของโรงพยาบาล" items={items} />
      <p className="caption">คำนวณจากตัวตั้ง ÷ ตัวหารของช่วงที่เลือก · คลิกมาตรวัดเพื่อเปิดตารางข้อมูล</p>
    </section>
  );
}
