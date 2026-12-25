import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { nf, periodLabel } from '../lib/model';
import { PanelHead } from './PanelHead';

interface Props {
  period: string;
  erLast: number | null;
  erAdmitLast: number | null;
  erRateLast: number | null;
  errAdmissions: { id: string; label: string; value: number }[];
  selectedMetric?: string | null;
  onOpen: (metricId: string) => void;
}

const keyOpen = (open: () => void) => (e: ReactKeyboardEvent) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    open();
  }
};

export function ErPanel({ period, erLast, erAdmitLast, erRateLast, errAdmissions, selectedMetric, onOpen }: Props) {
  if (erLast === null && erAdmitLast === null && !errAdmissions.length) return null;
  const openService = () => onOpen('service_person');
  const openAdmit = () => onOpen('er_admit_specialty');
  return (
    <section className="panel w3">
      <PanelHead th="ห้องฉุกเฉิน" />
      <div className="mini-stats one">
        <div className={`stat-click${selectedMetric === 'service_person' ? ' selected' : ''}`} role="button" tabIndex={0} aria-pressed={selectedMetric === 'service_person'} title="เปิดตารางข้อมูล" onClick={openService} onKeyDown={keyOpen(openService)}>
          <span>ผู้ป่วย ER · {periodLabel(period)}</span><b>{erLast === null ? '—' : nf(erLast)}</b><em>คน</em>
        </div>
        <div className={`stat-click${selectedMetric === 'er_admit_specialty' ? ' selected' : ''}`} role="button" tabIndex={0} aria-pressed={selectedMetric === 'er_admit_specialty'} title="เปิดตารางข้อมูล" onClick={openAdmit} onKeyDown={keyOpen(openAdmit)}>
          <span>รับไว้รักษา</span><b>{erAdmitLast === null ? '—' : nf(erAdmitLast)}</b><em>คน · {erRateLast === null ? '—' : nf(erRateLast, 1)}%</em>
        </div>
      </div>
      <div className="subhead">รายการย่อยตามสาขาแพทย์ · {periodLabel(period)}</div>
      <div className="mini-list">
        {errAdmissions.map((d) => (
          <button type="button" key={d.id} className={`mini-row${selectedMetric === `er_${d.id}` ? ' selected' : ''}`} aria-pressed={selectedMetric === `er_${d.id}`} title="เปิดตารางข้อมูล" onClick={() => onOpen(`er_${d.id}`)}>
            <span>{d.label}</span><b>{nf(d.value)}</b>
          </button>
        ))}
      </div>
      <p className="caption">รายการย่อยซ้อนทับกัน · ห้ามบวกเป็นยอดเดียว</p>
    </section>
  );
}
