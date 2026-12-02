import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { nf, periodLabel } from '../lib/model';
import { PanelHead } from './PanelHead';

interface Props {
  period: string;
  erLast: number | null;
  erAdmitLast: number | null;
  erRateLast: number | null;
  errAdmissions: { id: string; label: string; value: number }[];
  erSubTotal: number;
  onOpen: (metricId: string) => void;
}

const keyOpen = (open: () => void) => (e: ReactKeyboardEvent) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    open();
  }
};

export function ErPanel({ period, erLast, erAdmitLast, erRateLast, errAdmissions, erSubTotal, onOpen }: Props) {
  const openService = () => onOpen('service_person');
  const openAdmit = () => onOpen('er_admit_specialty');
  return (
    <section className="panel w3">
      <PanelHead num={6} en="EMERGENCY DEPARTMENT" th="ห้องฉุกเฉิน" />
      <div className="mini-stats one">
        <div className="stat-click" role="button" tabIndex={0} title="เปิดตารางข้อมูล" onClick={openService} onKeyDown={keyOpen(openService)}>
          <span>ผู้ป่วย ER · {periodLabel(period)}</span><b>{nf(erLast)}</b><em>คน</em>
        </div>
        <div className="stat-click" role="button" tabIndex={0} title="เปิดตารางข้อมูล" onClick={openAdmit} onKeyDown={keyOpen(openAdmit)}>
          <span>รับไว้รักษา</span><b>{nf(erAdmitLast)}</b><em>คน · {erRateLast === null ? '—' : nf(erRateLast, 1)}%</em>
        </div>
      </div>
      <div className="subhead">รายการย่อยตามสาขาแพทย์ · {periodLabel(period)}</div>
      <div className="mini-list">
        {errAdmissions.map((d) => (
          <button type="button" key={d.id} className="mini-row" title="เปิดตารางข้อมูล" onClick={() => onOpen(`er_${d.id}`)}>
            <span>{d.label}</span><b>{nf(d.value)}</b>
          </button>
        ))}
      </div>
      <p className="caption">
        รายการย่อยซ้อนทับกัน ({periodLabel(period)} รวม {nf(erSubTotal)} {erSubTotal > (erLast ?? 0) ? '>' : '≤'} ผู้ป่วย ER {nf(erLast)})
        จึงไม่ควรบวกเป็นยอดเดียว และไม่ใช่จำนวนรับไว้รักษา
      </p>
    </section>
  );
}
