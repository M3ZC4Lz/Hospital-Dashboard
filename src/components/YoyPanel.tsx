import { Icon } from './Icons';
import { DumbbellChart } from './Charts';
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
        th="เปรียบเทียบปี 2568 กับ 2569 รายเดือน"
        right={<span className="panel-chip">{metricShort} · {unitShort}</span>}
      />
      {available ? (
        <>
          <DumbbellChart
            rows={periods.map((p, i) => ({
              id: p,
              label: periodShort(p),
              current: current[i],
              previous: previous[i],
            }))}
            currentLabel={`พ.ศ. ${Number(periods[0].slice(0, 4)) + 543}`}
            previousLabel={`พ.ศ. ${Number(prevFirst.slice(0, 4)) + 543}`}
            selected={selectedPeriod}
            onSelect={onSelect}
            formatValue={(v) => nf(v)}
            label={`เปรียบเทียบ ${metricName} ระหว่างปีปัจจุบันกับปีก่อน`}
          />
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
