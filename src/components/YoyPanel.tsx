import { Icon } from './Icons';
import { GroupedBarChart } from './Charts';
import { PanelHead } from './PanelHead';
import { nf, periodShort } from '../lib/model';

interface Props {
  periods: string[];
  current: (number | null)[];
  previous: (number | null)[];
  prevFirst: string;
  available: boolean;
  metricShort: string;
  unitShort: string;
  metricName: string;
  selectedPeriod: string | null;
  onSelect: (period: string) => void;
}

export function YoyPanel({
  periods,
  current,
  previous,
  prevFirst,
  available,
  metricShort,
  unitShort,
  metricName,
  selectedPeriod,
  onSelect,
}: Props) {
  return (
    <section className="panel w5">
      <PanelHead
        num={8}
        en="YEAR-OVER-YEAR COMPARISON"
        th="เปรียบเทียบปี 2568 กับ 2569 รายเดือน"
        right={<span className="panel-chip">{metricShort} · {unitShort}</span>}
      />
      {available ? (
        <>
          <GroupedBarChart
            categories={periods}
            categoryLabel={periodShort}
            series={[
              { label: `พ.ศ. ${Number(periods[0].slice(0, 4)) + 543}`, color: '#0f766e', points: current },
              { label: `พ.ศ. ${Number(prevFirst.slice(0, 4)) + 543}`, color: '#cbd5e1', points: previous },
            ]}
            selected={selectedPeriod}
            onSelect={onSelect}
            formatValue={(v) => nf(v)}
            label={`เปรียบเทียบ ${metricName} ระหว่างปีปัจจุบันกับปีก่อน`}
          />
          <p className="caption">แท่งคู่แนวตั้ง · ใช้ตัวชี้วัดและหน่วยงานตามตัวกรองด้านบน · คลิกเดือนเพื่อเปิดตารางข้อมูล</p>
        </>
      ) : (
        <div className="empty-panel">
          <Icon name="chart" size={24} />
          <strong>ไม่มีข้อมูลปีก่อนสำหรับตัวชี้วัดนี้</strong>
          <span>เลือกตัวชี้วัดหรือหน่วยงานอื่นเพื่อดูการเปรียบเทียบ</span>
        </div>
      )}
    </section>
  );
}
