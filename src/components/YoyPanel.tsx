import { Icon } from './Icons';
import { AltTable, ChartTableSwitch, DumbbellChart } from './Charts';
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
  selectedPoint?: { id: string; kind?: 'current' | 'previous' } | string | null;
  onSelect: (period: string) => void;
  onSelectPoint?: (period: string, kind: 'current' | 'previous') => void;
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
  selectedPoint,
  onSelect,
  onSelectPoint,
}: Props) {
  const currentYearLabel = `พ.ศ. ${Number(periods[0].slice(0, 4)) + 543}`;
  const previousYearLabel = `พ.ศ. ${Number(prevFirst.slice(0, 4)) + 543}`;
  return (
    <section className="panel w5">
      <PanelHead
        th="เปรียบเทียบปี 2568 กับ 2569 รายเดือน"
        right={<span className="panel-chip">{metricShort} · {unitShort}</span>}
      />
      {available ? (
        <ChartTableSwitch
          label={`เปรียบเทียบ ${metricName} ระหว่างปีปัจจุบันกับปีก่อน`}
          chart={
            <DumbbellChart
              rows={periods.map((p, i) => ({
                id: p,
                label: periodShort(p),
                current: current[i],
                previous: previous[i],
              }))}
              currentLabel={currentYearLabel}
              previousLabel={previousYearLabel}
              selected={selectedPoint ?? selectedPeriod}
              onSelect={onSelect}
              onSelectPoint={onSelectPoint}
              formatValue={(v) => nf(v)}
              label={`เปรียบเทียบ ${metricName} ระหว่างปีปัจจุบันกับปีก่อน`}
            />
          }
          table={
            <AltTable
              open
              caption={`${metricName} · ${unitShort}`}
              columns={['เดือน', previousYearLabel, currentYearLabel]}
              highlight={selectedPeriod ?? undefined}
              onSelectRow={onSelect}
              rows={periods.map((p, i) => ({
                key: p,
                cells: [
                  periodShort(p),
                  previous[i] === null ? '—' : nf(previous[i]!),
                  current[i] === null ? '—' : nf(current[i]!),
                ],
              }))}
            />
          }
        />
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
