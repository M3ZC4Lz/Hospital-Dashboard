import { PanelHead } from './PanelHead';
import { display, periodLabel, statusLabel } from '../lib/model';
import type { Metric, Status } from '../lib/model';

export interface DataTableRow {
  key: string;
  period: string;
  unitId: string;
  value: number | null;
  status: Status;
  source: string;
}

interface Props {
  metric: Metric;
  rows: DataTableRow[];
  from: string;
  to: string;
  scopeLabel: string;
  selectedPeriod: string | null;
  threshold: number;
  effectiveUnitShort: (id: string) => string;
  onSelectRow: (unitId: string, period: string) => void;
}

export function DataTablePanel({
  metric,
  rows,
  from,
  to,
  scopeLabel,
  selectedPeriod,
  threshold,
  effectiveUnitShort,
  onSelectRow,
}: Props) {
  return (
    <section className="panel w12">
      <PanelHead
        num={17}
        en="SUPPORTING DATA TABLE"
        th="ตารางข้อมูลที่รองรับกราฟ"
        right={<span className="panel-chip">{rows.length} แถว</span>}
      />
      <p className="caption">
        {metric.name} · {scopeLabel} ·{' '}
        {periodLabel(from)}–{periodLabel(to)} · ค่าที่ขัดแย้งมีสถานะ “รอผู้รับผิดชอบยืนยัน”
      </p>
      <div className="table-scroll flush">
        <table className="data">
          <thead>
            <tr>
              <th>ช่วงเวลา</th>
              <th>หน่วยงาน</th>
              <th>ตัวชี้วัด</th>
              <th className="right">ค่า</th>
              <th>หน่วย</th>
              <th>สถานะ</th>
              <th>แหล่งข้อมูล</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const shown = display(metric, r.value, r.status, threshold);
              return (
                <tr
                  key={r.key}
                  className={selectedPeriod === r.period ? 'highlight' : undefined}
                  onClick={() => onSelectRow(r.unitId, r.period)}
                >
                  <td>{periodLabel(r.period)}</td>
                  <td>{effectiveUnitShort(r.unitId)}</td>
                  <td className="muted-cell">{metric.name}</td>
                  <td className={`right strong${shown.suppressed ? ' suppressed' : ''}`}>{shown.text}</td>
                  <td>{metric.unit}</td>
                  <td><span className={`status s-${r.status}`}>{statusLabel(r.status)}</span></td>
                  <td className="muted-cell">{r.source}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
